import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { fakeBin, run, runAsync, tempDir, writeConfig } from "./helpers.ts";

const root = join(import.meta.dirname, "..");
const hook = join(root, "hooks", "session-start.sh");
const rules = readFileSync(join(root, "rules.md"), "utf8");
const firstHeading = rules.split("\n").find((line) => line.startsWith("# "))!;

const ownerLine = "The owner is Ada (GitHub `ada`). The bot account is `ada-bot`.";

// Runs a command in a shell that loaded what the hook wrote, as Claude Code does.
function inSession(dir: string, command: string, env: Record<string, string> = {}) {
  return run("bash", ["-c", `source "${join(dir, "env")}"\n${command}`], { env });
}

const botToken = (dir: string) => readFileSync(join(dir, "gh", "hosts.yml"), "utf8").match(/oauth_token: (.*)/)![1];

type Setup = {
  config?: Record<string, string> | null;
  tokenFile?: string | null;
  envFile?: boolean;
  onlyConfig?: Record<string, string>;
  path?: string;
};

function runHook(setup: Setup = {}) {
  const dir = tempDir();
  const tokenPath = join(dir, "token");
  if (setup.tokenFile !== null) writeFileSync(tokenPath, (setup.tokenFile ?? "t0k") + "\n");
  const configPath =
    setup.config === null
      ? join(dir, "no-such-config")
      : setup.onlyConfig
      ? writeConfig(dir, setup.onlyConfig)
      : writeConfig(dir, {
          OWNER_NAME: "Ada",
          OWNER_LOGIN: "ada",
          BOT_LOGIN: "ada-bot",
          AUTHOR_NAME: "Claude (for Ada)",
          AUTHOR_EMAIL: "ada+claude@example.com",
          BOT_TOKEN_FILE: tokenPath,
          ...setup.config,
        });
  const envFile = join(dir, "env");
  const env: Record<string, string> = { CLAUDE_STACK_CONFIG: configPath };
  if (setup.envFile === false) env.CLAUDE_ENV_FILE = "";
  else env.CLAUDE_ENV_FILE = envFile;
  if (setup.path !== undefined) env.PATH = setup.path;
  const result = run(hook, [], {
    input: JSON.stringify({ source: "startup", cwd: dir }),
    env,
    cwd: dir,
  });
  let json: any = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {}
  const context: string = json ? json.hookSpecificOutput.additionalContext : result.stdout;
  const systemMessage: string = json?.systemMessage ?? "";
  const envText = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  return { result, context, systemMessage, envText, dir, tokenPath };
}

test("loads the rules", () => {
  const { result, context } = runHook();
  assert.equal(result.code, 0);
  assert.ok(context.includes(firstHeading));
});

test("names owner and bot first", () => {
  const { context } = runHook();
  assert.ok(context.startsWith(ownerLine), context.slice(0, 200));
});

test("stays under the cap", () => {
  const { context } = runHook();
  assert.ok(context.length < 10000, `length ${context.length}`);
});

test("sets the author", () => {
  const { envText, dir } = runHook();
  assert.equal(inSession(dir, "git config commit.gpgsign").stdout, "false\n");
  assert.match(envText, /^export GIT_AUTHOR_NAME=/m);
  assert.match(envText, /^export GIT_AUTHOR_EMAIL=/m);
  assert.match(envText, /^export GIT_COMMITTER_NAME=/m);
  assert.match(envText, /^export GIT_COMMITTER_EMAIL=/m);
});

test("quotes the author values for the shell", () => {
  const { dir } = runHook({ config: { AUTHOR_NAME: "Ada's \"Claude\" $HOME" } });
  const check = run("bash", ["-c", `source "${join(dir, "env")}"; printf '%s|%s' "$GIT_AUTHOR_NAME" "$GIT_AUTHOR_EMAIL"`]);
  assert.equal(check.stdout, "Ada's \"Claude\" $HOME|ada+claude@example.com");
});

test("partial config", () => {
  const { result, context, systemMessage } = runHook({
    onlyConfig: { OWNER_NAME: "Ada", AUTHOR_NAME: "A", AUTHOR_EMAIL: "a@example.com" },
  });
  assert.equal(result.code, 0);
  assert.ok(context.includes(firstHeading));
  assert.ok(!context.includes("The owner is"));
  const warnings = context.split("\n").filter((line) => line.startsWith("⚠️"));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("OWNER_LOGIN") && warnings[0].includes("BOT_LOGIN"));
  assert.ok(systemMessage.includes("OWNER_LOGIN"));
});

test("no jq", () => {
  const bin = tempDir();
  symlinkSync(execFileSync("which", ["dirname"], { encoding: "utf8" }).trim(), join(bin, "dirname"));
  const { result, context } = runHook({ path: bin });
  assert.equal(result.code, 0);
  assert.ok(context.startsWith("⚠️"));
  assert.ok(context.includes("jq"));
});

test("token file with only whitespace", () => {
  const { context, dir } = runHook({ tokenFile: " \n\n" });
  assert.ok(context.split("\n").some((line) => line.startsWith("⚠️")));
  assert.equal(botToken(dir), "missing");
});

test("the token is not in the session's variables, and only the owner can read its file", () => {
  const { envText, dir } = runHook();
  assert.equal(botToken(dir), "t0k");
  assert.doesNotMatch(envText, /t0k/);
  assert.equal(statSync(join(dir, "gh", "hosts.yml")).mode & 0o077, 0);
  assert.deepEqual(readdirSync(join(dir, "gh")), ["hosts.yml"]);
});

test("no config at all", () => {
  const { result, context } = runHook({ config: null });
  assert.equal(result.code, 0);
  assert.ok(context.includes(firstHeading));
  assert.ok(!context.includes("The owner is"));
  const warnings = context.split("\n").filter((line) => line.startsWith("⚠️"));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("setup-machine"));
});

test("token file missing", () => {
  const { result, context, dir, tokenPath } = runHook({ tokenFile: null });
  assert.equal(result.code, 0);
  const warning = context.split("\n").find((line) => line.startsWith("⚠️"));
  assert.ok(warning?.includes(tokenPath), context.slice(0, 300));
  assert.ok(context.includes(firstHeading));
  assert.equal(botToken(dir), "missing");
});

test("no CLAUDE_ENV_FILE", () => {
  const { result, context, systemMessage } = runHook({ envFile: false });
  assert.equal(result.code, 0);
  assert.ok(context.includes(firstHeading));
  assert.match(systemMessage, /CLAUDE_ENV_FILE.*gh and git run as you.*author/);
});

test("gh in the session chooses the account by repo", () => {
  const { dir } = runHook();
  const bin = tempDir();
  fakeBin(bin, "gh", 'echo "${GH_CONFIG_DIR:-owner}"');
  const env = { PATH: `${bin}:${process.env.PATH}`, CLAUDE_STACK_CONFIG: join(dir, "config"), GH_CONFIG_DIR: "" };
  assert.equal(inSession(dir, `gh issue list -R ada/one; gh issue list -R grace/two`, env).stdout, `${join(dir, "gh")}\nowner\n`);
  // Inherited from a session that was the bot
  assert.equal(inSession(dir, "gh issue list -R grace/two", { ...env, GH_CONFIG_DIR: join(dir, "gh") }).stdout, "owner\n");
});

test("gh fails, and never runs as the owner, when the plugin's folder is gone", () => {
  const { dir, envText } = runHook();
  const gone = envText.replaceAll(join(root, "lib", "bin"), "/no/such/folder");
  writeFileSync(join(dir, "env"), gone);
  const bin = tempDir();
  fakeBin(bin, "gh", "echo owner");
  const r = inSession(dir, "gh issue list", { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /⚠️/);
});

test("git signs in as the bot in the owner's repos and as the owner elsewhere", async () => {
  const { dir, envText } = runHook();
  const seen: string[] = [];
  const server = createServer((req, res) => {
    const auth = req.headers.authorization;
    if (auth) seen.push(`${req.url!.split("/info")[0]} ${Buffer.from(auth.split(" ")[1], "base64")}`);
    res.writeHead(auth ? 403 : 401, { "WWW-Authenticate": 'Basic realm="x"' }).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    // The same settings, pointed at a local server in place of GitHub.
    writeFileSync(join(dir, "env"), envText.replaceAll("https://github.com", host));
    writeFileSync(join(dir, "gitconfig"), `[credential "${host}"]\n\thelper = "!echo username=owner; echo password=o; :"\n`);
    const bin = tempDir();
    fakeBin(bin, "gh", `case "$1" in api) echo true ;; *) cat > /dev/null; echo "username=\${GH_CONFIG_DIR:-owner}"; echo password=b ;; esac`);
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      CLAUDE_STACK_CONFIG: join(dir, "config"),
      GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      GH_CONFIG_DIR: "",
    };
    const repo = join(dir, "repo");
    run("git", ["init", "-q", repo]);
    run("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo });
    for (const path of ["ada/one.git", "ada/one", "grace/two.git", "adalovelace/three.git"]) {
      await runAsync("bash", ["-c", `source "${join(dir, "env")}"; git -C "${repo}" push ${host}/${path} HEAD:refs/heads/x`], env);
    }
  } finally {
    server.close();
  }
  const bot = `${join(dir, "gh")}:b`;
  assert.deepEqual([...new Set(seen)], [`/ada/one.git ${bot}`, `/ada/one ${bot}`, "/grace/two.git owner:o", "/adalovelace/three.git owner:o"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fakeBin, run, tempDir, writeConfig } from "./helpers.ts";

const root = join(import.meta.dirname, "..");
const hook = join(root, "hooks", "session-start.sh");
const rules = readFileSync(join(root, "rules.md"), "utf8");
const firstHeading = rules.split("\n").find((line) => line.startsWith("# "))!;

const ownerLine = "The owner is Ada (GitHub `ada`). The bot account is `ada-bot`.";

function gitRepo(dir: string, marked: boolean): string {
  mkdirSync(dir, { recursive: true });
  run("git", ["init", "-q"], { cwd: dir });
  run("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: dir });
  if (marked) run("git", ["config", "claude.bot", "true"], { cwd: dir });
  return dir;
}

type Setup = {
  cwd?: string;
  config?: Record<string, string> | null;
  tokenFile?: string | null;
  envFile?: boolean;
  onlyConfig?: Record<string, string>;
  path?: string;
};

function runHook(setup: Setup = {}) {
  const dir = tempDir();
  const cwd = setup.cwd ?? dir;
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
    input: JSON.stringify({ source: "startup", cwd }),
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
  const { envText } = runHook();
  assert.match(envText, /^export GIT_AUTHOR_NAME=/m);
  assert.match(envText, /^export GIT_AUTHOR_EMAIL=/m);
  assert.match(envText, /^export GIT_COMMITTER_NAME=/m);
  assert.match(envText, /^export GIT_COMMITTER_EMAIL=/m);
  assert.match(envText, /^export GIT_CONFIG_COUNT=1$/m);
  assert.match(envText, /^export GIT_CONFIG_KEY_0=commit\.gpgsign$/m);
  assert.match(envText, /^export GIT_CONFIG_VALUE_0=false$/m);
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
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const { context, envText } = runHook({ cwd: repo, tokenFile: " \n\n" });
  assert.ok(context.split("\n").some((line) => line.startsWith("⚠️")));
  assert.doesNotMatch(envText, /^export GH_TOKEN/m);
});

test("marked repo, no CLAUDE_ENV_FILE", () => {
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const { result, context, systemMessage } = runHook({ cwd: repo, envFile: false });
  assert.equal(result.code, 0);
  assert.ok(context.includes(firstHeading));
  assert.ok(context.split("\n").some((line) => line.startsWith("⚠️") && line.includes("CLAUDE_ENV_FILE")));
  assert.ok(systemMessage.includes("CLAUDE_ENV_FILE"));
});

test("token in a marked repo", () => {
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const sub = join(repo, "a", "b");
  mkdirSync(sub, { recursive: true });
  const { envText } = runHook({ cwd: sub });
  assert.match(envText, /^export GH_TOKEN=t0k$/m);
});

test("token in a worktree of a marked repo", () => {
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const tree = join(tempDir(), "tree");
  run("git", ["worktree", "add", "-q", tree, "-b", "side"], { cwd: repo });
  const { envText } = runHook({ cwd: tree });
  assert.match(envText, /^export GH_TOKEN=t0k$/m);
});

// Runs `script` as a session that loaded envText would, on a machine where the owner is logged in:
// stand-ins for the owner's git helper, SSH key and GITHUB_TOKEN.
function inSession(envText: string, script: string): string {
  const dir = tempDir();
  writeFileSync(join(dir, "env"), envText);
  writeFileSync(
    join(dir, "gitconfig"),
    `[credential]
\thelper = "!f() { echo username=ada; echo password=owner; }; f"
[url "git@github.com:"]
\tpushInsteadOf = https://github.com/
`,
  );
  fakeBin(dir, "ssh", "exit 1");
  const env = {
    GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GH_TOKEN: "",
    GITHUB_TOKEN: "owner",
    PATH: `${dir}:${process.env.PATH}`,
  };
  const { stdout } = run("bash", ["-c", `. "${dir}/env"; ${script}`], { cwd: dir, env });
  return stdout + (existsSync(join(dir, "ssh.log")) ? "used ssh" : "");
}

const login = (host: string) => `printf 'protocol=https\\nhost=${host}\\n\\n' | git credential fill`;

for (const host of ["github.com", "gist.github.com"]) {
  test(`marked repo: git logs in to ${host} as the bot, or not at all`, () => {
    const repo = gitRepo(join(tempDir(), "repo"), true);
    const { envText } = runHook({ cwd: repo });
    assert.match(inSession(envText, login(host)), /^password=t0k$/m);
    assert.doesNotMatch(inSession(envText, `unset GH_TOKEN; ${login(host)}`), /password/);
    const noToken = runHook({ cwd: repo, tokenFile: null }).envText;
    assert.doesNotMatch(inSession(noToken, login(host)), /password/);
  });
}

test("marked repo: git never uses SSH, and reads SSH addresses as HTTPS", () => {
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const { envText } = runHook({ cwd: repo });
  for (const url of ["git@github.com:ada/x.git", "ssh://git@github.com/ada/x.git"]) {
    assert.equal(inSession(envText, `git ls-remote --get-url ${url}`).trim(), "https://github.com/ada/x.git");
  }
  const push = "git init -q r; cd r; git -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m x; git push https://github.com/ada/x.git HEAD:x";
  assert.equal(inSession(envText, push), "");
  assert.equal(inSession("", push), "used ssh");
});

test("marked repo: gh has no login but the bot's token", () => {
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const { envText, dir } = runHook({ cwd: repo });
  assert.deepEqual(readdirSync(join(dir, "gh")), []);
  const seen = inSession(envText, 'unset GH_TOKEN; echo "$GH_CONFIG_DIR|$GITHUB_TOKEN"').trim();
  assert.equal(seen, `${join(dir, "gh")}|`);
});

test("unmarked repo: the owner's logins are left alone", () => {
  const { envText } = runHook({ cwd: gitRepo(join(tempDir(), "repo"), false) });
  assert.match(inSession(envText, login("github.com")), /^password=owner$/m);
  assert.equal(inSession(envText, 'echo "$GH_CONFIG_DIR|$GITHUB_TOKEN|$GIT_SSH_COMMAND"').trim(), "|owner|");
});

test("no token outside a marked repo", () => {
  const unmarked = gitRepo(join(tempDir(), "repo"), false);
  assert.doesNotMatch(runHook({ cwd: unmarked }).envText, /GH_TOKEN/);
  assert.doesNotMatch(runHook({ cwd: tempDir() }).envText, /GH_TOKEN/);
});

test("marked repo, token file missing", () => {
  const repo = gitRepo(join(tempDir(), "repo"), true);
  const { result, context, envText, tokenPath } = runHook({ cwd: repo, tokenFile: null });
  assert.equal(result.code, 0);
  const warning = context.split("\n").find((line) => line.startsWith("⚠️"));
  assert.ok(warning, context.slice(0, 300));
  assert.ok(warning.includes(tokenPath));
  assert.ok(context.includes(firstHeading));
  assert.doesNotMatch(envText, /^export GH_TOKEN/m);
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

test("no CLAUDE_ENV_FILE", () => {
  const { result, context } = runHook({ envFile: false });
  assert.equal(result.code, 0);
  assert.ok(context.includes(firstHeading));
});

test("no CLAUDE_ENV_FILE, author configured, repo not marked: warns", () => {
  const unmarked = gitRepo(join(tempDir(), "repo"), false);
  const { context, systemMessage } = runHook({ cwd: unmarked, envFile: false });
  assert.ok(context.split("\n").some((line) => line.startsWith("⚠️") && line.includes("CLAUDE_ENV_FILE") && line.includes("author")));
  assert.ok(systemMessage.includes("CLAUDE_ENV_FILE"));
});

test("no CLAUDE_ENV_FILE and no author configured: nothing to warn about", () => {
  const { context } = runHook({
    envFile: false,
    onlyConfig: { OWNER_NAME: "Ada", OWNER_LOGIN: "ada", BOT_LOGIN: "ada-bot" },
  });
  assert.ok(!context.includes("CLAUDE_ENV_FILE"));
});

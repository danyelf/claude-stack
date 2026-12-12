import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { run, tempDir, writeConfig } from "./helpers.ts";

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
};

function runHook(setup: Setup = {}) {
  const dir = tempDir();
  const cwd = setup.cwd ?? dir;
  const tokenPath = join(dir, "token");
  if (setup.tokenFile !== null) writeFileSync(tokenPath, (setup.tokenFile ?? "t0k") + "\n");
  const configPath =
    setup.config === null
      ? join(dir, "no-such-config")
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
  const result = run(hook, [], {
    input: JSON.stringify({ source: "startup", cwd }),
    env,
    cwd: dir,
  });
  const context: string = result.stdout
    ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext
    : "";
  const envText = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  return { result, context, envText, dir, tokenPath };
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
  const { dir, envText } = runHook();
  const check = run("bash", ["-c", `source "${join(dir, "env")}"; printf '%s|%s' "$GIT_AUTHOR_NAME" "$GIT_AUTHOR_EMAIL"`]);
  assert.equal(check.stdout, "Claude (for Ada)|ada+claude@example.com");
  assert.ok(envText.length > 0);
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
  assert.doesNotMatch(envText, /GH_TOKEN/);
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

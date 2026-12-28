import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, tempDir, writeConfig } from "../helpers.ts";
import { root } from "./support.ts";

// A throwaway plugin folder holding the real run.sh and config reader, plus test hooks.
function plugin(hooks: Record<string, string>) {
  const dir = tempDir();
  mkdirSync(join(dir, "hooks"));
  mkdirSync(join(dir, "lib"));
  copyFileSync(join(root, "hooks", "run.sh"), join(dir, "hooks", "run.sh"));
  copyFileSync(join(root, "lib", "common.sh"), join(dir, "lib", "common.sh"));
  for (const [name, body] of Object.entries(hooks)) {
    const path = join(dir, "hooks", `${name}.sh`);
    writeFileSync(path, `#!/bin/bash\n${body}\n`);
    chmodSync(path, 0o755);
  }
  return dir;
}

function runStack(dir: string, name: string, config: Record<string, string> = {}, env: Record<string, string> = {}) {
  const cfgDir = tempDir();
  const cfg = writeConfig(cfgDir, config);
  return run("/bin/bash", [join(dir, "hooks", "run.sh"), name], {
    input: '{"tool_input":{"command":"ls"}}',
    env: { CLAUDE_STACK_CONFIG: cfg, ...env },
  });
}

test("passes input, output and a clean exit through", () => {
  const dir = plugin({ ok: 'cat; echo out; echo err >&2' });
  const r = runStack(dir, "ok");
  assert.equal(r.code, 0);
  assert.match(r.stdout, /"command":"ls"/);
  assert.match(r.stdout, /out/);
  assert.match(r.stderr, /err/);
});

test("disabled hook does nothing", () => {
  const dir = plugin({ noisy: "echo ran; exit 2" });
  const r = runStack(dir, "noisy", { DISABLED_HOOKS: "other noisy" });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, "");
});

test("block still blocks", () => {
  const dir = plugin({ blocker: "echo BLOCKED >&2; exit 2" });
  const r = runStack(dir, "blocker");
  assert.equal(r.code, 2);
  assert.match(r.stderr, /BLOCKED/);
});

// The warning arrives as {"systemMessage": "⚠️ …"} on stdout.
function warning(r: { stdout: string }): string {
  return JSON.parse(r.stdout).systemMessage;
}

test("crash passes with a warning", () => {
  const dir = plugin({ crasher: "exit 3" });
  const r = runStack(dir, "crasher");
  assert.equal(r.code, 0);
  assert.match(warning(r), /^⚠️.*crasher.*3/);
});

test("missing jq passes with a warning, still valid JSON", () => {
  const dir = plugin({ blocker: "exit 2" });
  const empty = tempDir();
  const r = runStack(dir, "blocker", {}, { PATH: empty });
  assert.equal(r.code, 0);
  assert.match(warning(r), /^⚠️.*jq/);
});

test("a hook name with quotes and backslashes still gives valid JSON without jq", () => {
  const dir = plugin({});
  const empty = tempDir();
  const r = runStack(dir, 'we"ird\\name', {}, { PATH: empty });
  assert.equal(r.code, 0);
  assert.ok(warning(r).includes('we"ird\\name'));
});

test("missing perl passes with a warning for a hook that needs it", () => {
  const dir = plugin({ "enforce-venv": "exit 2" });
  const bin = tempDir();
  const jq = run("/bin/sh", ["-c", "command -v jq"]).stdout.trim();
  symlinkSync(jq, join(bin, "jq"));
  const r = runStack(dir, "enforce-venv", {}, { PATH: bin });
  assert.equal(r.code, 0);
  assert.match(warning(r), /^⚠️.*perl/);
});

test("a hook that is not there passes with a warning", () => {
  const dir = plugin({});
  const r = runStack(dir, "nothing");
  assert.equal(r.code, 0);
  assert.match(warning(r), /^⚠️.*nothing/);
});

test("works with no config file at all", () => {
  const dir = plugin({ ok: "echo fine" });
  const r = run("/bin/bash", [join(dir, "hooks", "run.sh"), "ok"], {
    input: "{}",
    env: { CLAUDE_STACK_CONFIG: join(tempDir(), "absent") },
  });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /fine/);
});

test("hooks.json registers every guard hook with the event and matcher it had", () => {
  const cfg = JSON.parse(readHooksJson());
  const pre = cfg.hooks.PreToolUse;
  assert.equal(pre.length, 1);
  assert.equal(pre[0].matcher, "Bash");
  const cmds = (list: any[]) => list.flatMap((e) => e.hooks.map((h: any) => h.command));
  const wrap = (n: string) => `"\${CLAUDE_PLUGIN_ROOT}/hooks/run.sh" ${n}`;
  assert.deepEqual(cmds(pre), ["enforce-venv", "enforce-pkg-manager", "pre-commit-build-check", "enforce-worktree"].map(wrap));
  const post = cfg.hooks.PostToolUse;
  const byMatcher = Object.fromEntries(post.map((e: any) => [e.matcher, cmds([e])]));
  assert.deepEqual(byMatcher, { Bash: [wrap("nag-python-shape")], EnterWorktree: [wrap("worktree-install")] });
  const timeouts = (list: any[]) =>
    Object.fromEntries(list.flatMap((e) => e.hooks.map((h: any) => [h.command, h.timeout])));
  assert.equal(timeouts(pre)[wrap("pre-commit-build-check")], 120);
  assert.equal(timeouts(post)[wrap("worktree-install")], 120);
  assert.equal(cfg.hooks.SessionStart[0].hooks[0].command, '"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh"');
});

function readHooksJson(): string {
  return readFileSync(join(root, "hooks", "hooks.json"), "utf8");
}

test("hooks.json runs the start hook for every way a session can start", () => {
  const start = JSON.parse(readHooksJson()).hooks.SessionStart;
  assert.equal(start.length, 1);
  assert.deepEqual(start[0].matcher.split("|").sort(), ["clear", "compact", "fork", "resume", "startup"]);
});

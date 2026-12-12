import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeBin } from "../helpers.ts";
import { plainDir, runHook } from "./support.ts";

const hook = "worktree-install";

function enter(cwd: string) {
  return { hook_event_name: "PostToolUse", tool_name: "EnterWorktree", tool_input: {}, cwd };
}

function setup(lockfile: string | null, nodeModules: boolean) {
  const bin = plainDir();
  fakeBin(bin, "pnpm", "exit 0");
  fakeBin(bin, "npm", "exit 0");
  const wt = plainDir();
  writeFileSync(join(wt, "package.json"), "{}");
  if (lockfile) writeFileSync(join(wt, lockfile), "");
  if (nodeModules) mkdirSync(join(wt, "node_modules"));
  const env = { PATH: `${bin}:${process.env.PATH}` };
  return { bin, wt, env };
}

test("runs pnpm install in a worktree with package.json and no node_modules", () => {
  const { bin, wt, env } = setup("pnpm-lock.yaml", false);
  const r = runHook(hook, enter(wt), env);
  assert.equal(r.code, 0);
  assert.equal(readFileSync(join(bin, "pnpm.log"), "utf8").trim(), "install");
});

test("falls back to npm when there is no lockfile", () => {
  const { bin, wt, env } = setup(null, false);
  runHook(hook, enter(wt), env);
  assert.equal(readFileSync(join(bin, "npm.log"), "utf8").trim(), "install");
});

test("does nothing when node_modules exists", () => {
  const { bin, wt, env } = setup("pnpm-lock.yaml", true);
  runHook(hook, enter(wt), env);
  assert.equal(existsSync(join(bin, "pnpm.log")), false);
});

test("does nothing without a package.json", () => {
  const { bin, env } = setup("pnpm-lock.yaml", false);
  runHook(hook, enter(plainDir()), env);
  assert.equal(existsSync(join(bin, "pnpm.log")), false);
});

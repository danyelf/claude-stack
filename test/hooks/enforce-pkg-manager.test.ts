import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bashInput, plainDir, runHook } from "./support.ts";

const hook = "enforce-pkg-manager";

function pnpmProject(): string {
  const dir = plainDir();
  writeFileSync(join(dir, "pnpm-lock.yaml"), "");
  return dir;
}

test("blocks npm install next to pnpm-lock.yaml", () => {
  const r = runHook(hook, bashInput("npm install left-pad", pnpmProject()));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /uses pnpm/);
});

test("blocks npx and suggests pnpm dlx", () => {
  const r = runHook(hook, bashInput("npx tsc", pnpmProject()));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /pnpm dlx/);
});

test("allows pnpm install", () => {
  assert.equal(runHook(hook, bashInput("pnpm install", pnpmProject())).code, 0);
});

test("ignores npm install written inside a heredoc", () => {
  const command = "cat > README.txt <<'EOF'\nnpm install\nEOF";
  assert.equal(runHook(hook, bashInput(command, pnpmProject())).code, 0);
});

test("allows anything when there is no lockfile", () => {
  assert.equal(runHook(hook, bashInput("npm install", plainDir())).code, 0);
});

// Known limitation, kept on purpose: the hook judges by the session's working
// directory, not by where the command runs. A command aimed at another folder
// with `cd` is still judged by the session folder's lockfile.
test("judges by the session folder, not the folder the command runs in", () => {
  const session = pnpmProject();
  const other = plainDir();
  mkdirSync(join(other, "sub"));
  const r = runHook(hook, bashInput(`cd ${other} && npm install`, session));
  assert.equal(r.code, 2);
  const r2 = runHook(hook, bashInput("pnpm install", other));
  assert.equal(r2.code, 0);
  // A pnpm folder reached from a session with no lockfile is not checked at all.
  assert.equal(runHook(hook, bashInput(`cd ${session} && npm install`, other)).code, 0);
});

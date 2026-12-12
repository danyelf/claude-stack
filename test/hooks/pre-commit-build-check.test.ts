import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bashInput, gitRepo, runHook } from "./support.ts";

const hook = "pre-commit-build-check";

function repoWithCheck(exitCode: number): string {
  const repo = gitRepo();
  mkdirSync(join(repo, ".claude"));
  const check = join(repo, ".claude", "build-check");
  writeFileSync(check, `#!/bin/bash\necho "type error on line 3"\nexit ${exitCode}\n`);
  chmodSync(check, 0o755);
  return repo;
}

test("blocks git commit when .claude/build-check exits 1", () => {
  const r = runHook(hook, bashInput("git commit -m x", repoWithCheck(1)));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /BLOCKED/);
  assert.match(r.stderr, /type error on line 3/);
});

test("blocks git push too", () => {
  assert.equal(runHook(hook, bashInput("git push", repoWithCheck(1))).code, 2);
});

test("allows git commit when .claude/build-check exits 0", () => {
  assert.equal(runHook(hook, bashInput("git commit -m x", repoWithCheck(0))).code, 0);
});

test("ignores commands that are not commit or push", () => {
  assert.equal(runHook(hook, bashInput("git status", repoWithCheck(1))).code, 0);
});

test("allows when the project has no build check", () => {
  assert.equal(runHook(hook, bashInput("git commit -m x", gitRepo())).code, 0);
});

test("skips the check when the repository has its own git pre-commit hook", () => {
  const repo = repoWithCheck(1);
  const gitHook = join(repo, ".git", "hooks", "pre-commit");
  writeFileSync(gitHook, "#!/bin/sh\nexit 0\n");
  chmodSync(gitHook, 0o755);
  assert.equal(runHook(hook, bashInput("git commit -m x", repo)).code, 0);
});

test("checks the repository named with git -C, not the session folder", () => {
  const failing = repoWithCheck(1);
  const elsewhere = gitRepo();
  assert.equal(runHook(hook, bashInput(`git -C ${failing} commit -m x`, elsewhere)).code, 2);
});

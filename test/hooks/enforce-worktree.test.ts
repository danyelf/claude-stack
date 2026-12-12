import { test } from "node:test";
import assert from "node:assert/strict";
import { addWorktree, bashInput, gitRepo, runHook } from "./support.ts";

const hook = "enforce-worktree";

test("blocks creating a branch in a primary checkout", () => {
  const repo = gitRepo();
  const r = runHook(hook, bashInput("git checkout -b x", repo));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /BLOCKED/);
  assert.match(r.stderr, /primary checkout/);
});

test("blocks switch -c in a primary checkout", () => {
  const repo = gitRepo();
  assert.equal(runHook(hook, bashInput("git switch -c x", repo)).code, 2);
});

test("allows creating a branch in a worktree", () => {
  const repo = gitRepo();
  const wt = addWorktree(repo, "feature");
  assert.equal(runHook(hook, bashInput("git checkout -b x", wt)).code, 0);
});

test("allows git -C a worktree from the primary checkout", () => {
  const repo = gitRepo();
  const wt = addWorktree(repo, "feature");
  assert.equal(runHook(hook, bashInput(`git -C ${wt} checkout -b x`, repo)).code, 0);
});

test("allows git checkout -b written inside a heredoc body", () => {
  const repo = gitRepo();
  const command = "cat > notes.txt <<'EOF'\ngit checkout -b x\nEOF";
  assert.equal(runHook(hook, bashInput(command, repo)).code, 0);
});

test("allows it with CLAUDE_ALLOW_PRIMARY_BRANCH=1", () => {
  const repo = gitRepo();
  const r = runHook(hook, bashInput("CLAUDE_ALLOW_PRIMARY_BRANCH=1 git checkout -b x", repo));
  assert.equal(r.code, 0);
});

test("allows ordinary commands and a directory that is not a repository", () => {
  const repo = gitRepo();
  assert.equal(runHook(hook, bashInput("git status", repo)).code, 0);
  assert.equal(runHook(hook, bashInput("git checkout -b x", "/nonexistent-dir")).code, 0);
});


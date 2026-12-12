import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeBin, run, tempDir } from "./helpers.ts";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "landed", "sweep-worktrees.sh");

// A repo on main whose origin is a local bare repo, plus a fake `gh` that
// reports no pull requests.
function setup() {
  const root = tempDir();
  const bin = join(root, "bin");
  run("mkdir", [bin]);
  fakeBin(bin, "gh", "echo ''");
  const origin = join(root, "origin.git");
  const repo = join(root, "repo");
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    GIT_AUTHOR_NAME: "Ada",
    GIT_AUTHOR_EMAIL: "ada@example.com",
    GIT_COMMITTER_NAME: "Ada",
    GIT_COMMITTER_EMAIL: "ada@example.com",
  };
  const git = (cwd: string, ...args: string[]) => {
    const r = run("git", args, { cwd, env });
    assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r;
  };
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  git(root, "init", "--quiet", "--initial-branch=main", repo);
  git(repo, "commit", "--quiet", "--allow-empty", "-m", "first");
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "--quiet", "-u", "origin", "main");
  const sweep = (...args: string[]) => run("bash", [script, ...args], { cwd: repo, env });
  return { root, repo, git, sweep };
}

test("removes a detached worktree on main", () => {
  const { root, repo, git, sweep } = setup();
  const wt = join(root, "wt");
  git(repo, "worktree", "add", "--quiet", "--detach", wt, "main");

  const dry = sweep();
  assert.match(dry.stdout, /^remove\s+.*wt .*on main/m);
  assert.ok(existsSync(wt));

  const applied = sweep("--apply");
  assert.match(applied.stdout, /^removed\s+/m);
  assert.doesNotMatch(applied.stdout + applied.stderr, /branch '0' not found/);
  assert.equal(applied.code, 0);
  assert.ok(!existsSync(wt));
  rmSync(root, { recursive: true, force: true });
});

test("keeps a locked detached worktree", () => {
  const { root, repo, git, sweep } = setup();
  const wt = join(root, "wt");
  git(repo, "worktree", "add", "--quiet", "--detach", wt, "main");
  git(repo, "worktree", "lock", wt);

  const result = sweep("--apply");
  assert.match(result.stdout, /^keep\s+.*locked/m);
  assert.ok(existsSync(wt));
  rmSync(root, { recursive: true, force: true });
});

test("keeps a worktree with uncommitted changes", () => {
  const { root, repo, git, sweep } = setup();
  const wt = join(root, "wt");
  git(repo, "worktree", "add", "--quiet", "--detach", wt, "main");
  writeFileSync(join(wt, "scratch.txt"), "work in progress\n");

  const result = sweep("--apply");
  assert.match(result.stdout, /^keep\s+.*uncommitted changes/m);
  assert.ok(existsSync(wt));
  rmSync(root, { recursive: true, force: true });
});

test("removes a merged branch worktree and its branch", () => {
  const { root, repo, git, sweep } = setup();
  const wt = join(root, "wt");
  git(repo, "worktree", "add", "--quiet", "-b", "feature", wt, "main");

  const result = sweep("--apply");
  assert.match(result.stdout, /^removed\s+.*feature.*on main/m);
  assert.ok(!existsSync(wt));
  const branches = git(repo, "branch", "--list", "feature");
  assert.equal(branches.stdout.trim(), "");
  rmSync(root, { recursive: true, force: true });
});

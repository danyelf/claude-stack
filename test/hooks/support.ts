import { join } from "node:path";
import { mkdirSync, realpathSync } from "node:fs";
import { run, tempDir } from "../helpers.ts";
import type { RunResult } from "../helpers.ts";

export const root = join(import.meta.dirname, "..", "..");

export function hookPath(name: string): string {
  return join(root, "hooks", `${name}.sh`);
}

// Runs a hook script directly, feeding it the JSON Claude Code would send.
export function runHook(
  name: string,
  input: Record<string, unknown>,
  env: Record<string, string> = {},
): RunResult {
  return run("/bin/bash", [hookPath(name)], { input: JSON.stringify(input), env });
}

export function bashInput(command: string, cwd: string): Record<string, unknown> {
  return { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd };
}

export function git(cwd: string, ...args: string[]): void {
  const r = run("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd });
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
}

// A real repository with one commit. The path is resolved so it matches what git prints.
export function gitRepo(): string {
  const dir = realpathSync(tempDir());
  git(dir, "init", "-q", "-b", "main");
  git(dir, "commit", "-q", "--allow-empty", "-m", "init");
  return dir;
}

export function addWorktree(repo: string, branch: string): string {
  const parent = realpathSync(tempDir());
  const path = join(parent, "wt");
  git(repo, "worktree", "add", "-q", path, "-b", branch);
  return path;
}

export function plainDir(): string {
  const dir = realpathSync(tempDir());
  mkdirSync(dir, { recursive: true });
  return dir;
}

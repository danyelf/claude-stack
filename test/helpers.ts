import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type RunOptions = {
  input?: string;
  env?: Record<string, string>;
  cwd?: string;
};

export type RunResult = { code: number; stdout: string; stderr: string };

export function run(cmd: string, args: string[], opts: RunOptions = {}): RunResult {
  const result = spawnSync(cmd, args, {
    input: opts.input,
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env },
    encoding: "utf8",
  });
  return {
    code: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

// For a command that talks to a server in this process, which spawnSync would freeze.
export function runAsync(cmd: string, args: string[], env: Record<string, string> = {}): Promise<number> {
  return new Promise((done, fail) => {
    spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore" }).on("error", fail).on("close", (code) => done(code ?? -1));
  });
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "claude-stack-test-"));
}

export function writeConfig(dir: string, values: Record<string, string>): string {
  const path = join(dir, "config");
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`);
  writeFileSync(path, lines.join("\n") + "\n");
  return path;
}

// Writes an executable called `name` into `dir`. Put `dir` on PATH to use it.
// Each call appends its arguments, one line per call, to `<dir>/<name>.log`
// before running `script` (the body of a bash script).
export function fakeBin(dir: string, name: string, script: string): void {
  const path = join(dir, name);
  const body = `#!/bin/bash\necho "$*" >> "${join(dir, name)}.log"\n${script}\n`;
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

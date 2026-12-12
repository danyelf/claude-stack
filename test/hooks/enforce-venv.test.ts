import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bashInput, plainDir, runHook } from "./support.ts";

const hook = "enforce-venv";

test("rewrites python to the project's .venv", () => {
  const dir = plainDir();
  mkdirSync(join(dir, ".venv"));
  const r = runHook(hook, bashInput("python x.py", dir));
  assert.equal(r.code, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "allow");
  assert.equal(out.hookSpecificOutput.updatedInput.command, ".venv/bin/python x.py");
});

test("rewrites pip too", () => {
  const dir = plainDir();
  mkdirSync(join(dir, ".venv"));
  const out = JSON.parse(runHook(hook, bashInput("pip install x", dir)).stdout);
  assert.equal(out.hookSpecificOutput.updatedInput.command, ".venv/bin/pip install x");
});

test("leaves the command alone when no environment exists", () => {
  const dir = plainDir();
  const r = runHook(hook, bashInput("python x.py", dir));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});

test("warns but changes nothing in a Python project with no environment", () => {
  const dir = plainDir();
  writeFileSync(join(dir, "requirements.txt"), "");
  const r = runHook(hook, bashInput("python x.py", dir));
  assert.equal(r.code, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.updatedInput, undefined);
  assert.match(out.systemMessage, /no venv was found/);
});

test("does not touch python written inside a heredoc", () => {
  const dir = plainDir();
  mkdirSync(join(dir, ".venv"));
  const command = "cat > a.sh <<'EOF'\npython x.py\nEOF";
  const r = runHook(hook, bashInput(command, dir));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});

test("never blocks", () => {
  const dir = plainDir();
  mkdirSync(join(dir, ".venv"));
  for (const c of ["python x.py", "pip install y", "python -m venv z", "ls"]) {
    assert.equal(runHook(hook, bashInput(c, dir)).code, 0);
  }
});

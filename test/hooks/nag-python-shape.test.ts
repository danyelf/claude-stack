import { test } from "node:test";
import assert from "node:assert/strict";
import { plainDir, runHook } from "./support.ts";

const hook = "nag-python-shape";

function after(command: string) {
  return { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, cwd: plainDir() };
}

test("advises after a python heredoc", () => {
  const r = runHook(hook, after("python - <<EOF\nprint(1)\nEOF"));
  assert.equal(r.code, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.match(out.hookSpecificOutput.additionalContext, /python heredoc/);
  assert.match(out.systemMessage, /heredoc caught/);
});

test("says nothing after python x.py", () => {
  const r = runHook(hook, after("python x.py"));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});

test("advises after a long python -c", () => {
  const r = runHook(hook, after("python -c 'a=1\nb=2\nc=3\nd=4\nprint(a)'"));
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /5 lines/);
});

test("says nothing after a short python -c", () => {
  assert.equal(runHook(hook, after("python -c 'print(1)'")).stdout, "");
});

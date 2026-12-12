import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");

test("the README's list of switchable hooks matches the hooks run through run.sh", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const section = readme.split(/^## /m).find((s) => s.startsWith("Switching a hook off"));
  assert.ok(section, "README has a 'Switching a hook off' section");
  const sentence = section.replace(/\s+/g, " ").match(/The hooks are (.*?)\. /);
  assert.ok(sentence, "the section has a 'The hooks are ...' sentence");
  const listed = [...sentence[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort();

  const config = JSON.parse(readFileSync(join(root, "hooks", "hooks.json"), "utf8"));
  const registered: string[] = [];
  for (const entries of Object.values<any[]>(config.hooks)) {
    for (const entry of entries) {
      for (const hook of entry.hooks) {
        const match = String(hook.command).match(/hooks\/run\.sh"? (\S+)/);
        if (match) registered.push(match[1]);
      }
    }
  }
  assert.deepEqual(listed, registered.sort());
});

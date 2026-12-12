import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./helpers.ts";

const root = join(import.meta.dirname, "..");
const lib = join(root, "lib", "common.sh");

// The environment variable wins over the config file, so CI can set it from a secret.
function forbiddenNames(): string[] {
  let raw = process.env.FORBIDDEN_NAMES;
  if (!raw) {
    raw = run("bash", ["-c", `source "${lib}"; stack_config FORBIDDEN_NAMES`]).stdout.trim();
  }
  return raw
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
}

// The publisher's own details: the only lines where a name may appear.
function isExempt(file: string, line: string): boolean {
  if (file === ".claude-plugin/marketplace.json") {
    return /^\s*"owner"\s*:/.test(line);
  }
  if (file === ".claude-plugin/plugin.json") {
    return /^\s*"(author|repository)"\s*:/.test(line);
  }
  if (file === "LICENSE") {
    return /^Copyright/.test(line);
  }
  return false;
}

const names = forbiddenNames();

test("no forbidden name in the repo", { skip: names.length === 0 && "FORBIDDEN_NAMES is not set" }, (t) => {
  const files = run("git", ["ls-files"], { cwd: root }).stdout.split("\n").filter(Boolean);
  const hits: string[] = [];
  for (const file of files) {
    if (!existsSync(join(root, file))) continue;
    const lines = readFileSync(join(root, file), "utf8").split("\n");
    lines.forEach((line, index) => {
      if (isExempt(file, line)) return;
      const lower = line.toLowerCase();
      for (const name of names) {
        if (lower.includes(name)) hits.push(`${file}:${index + 1} contains "${name}"`);
      }
    });
  }
  assert.deepEqual(hits, [], `forbidden names found:\n${hits.join("\n")}`);
});

test("names are only allowed in the publisher fields", () => {
  assert.equal(isExempt(".claude-plugin/plugin.json", '  "author": {"name": "x"},'), true);
  assert.equal(isExempt(".claude-plugin/plugin.json", '  "description": "x"'), false);
  assert.equal(isExempt("README.md", '  "author": "x"'), false);
  assert.equal(isExempt("LICENSE", "Copyright (c) 2026 x"), true);
  assert.equal(isExempt("LICENSE", "Permission is hereby granted"), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { run, tempDir, writeConfig } from "./helpers.ts";

const lib = join(import.meta.dirname, "..", "lib", "config.sh");

function stackConfig(key: string, configPath: string) {
  return run("bash", ["-c", `source "${lib}"; stack_config "$1"`, "bash", key], {
    env: { CLAUDE_STACK_CONFIG: configPath },
  });
}

test("reads a key", () => {
  const path = writeConfig(tempDir(), { OWNER_LOGIN: "ada", BOT_LOGIN: "ada-bot" });
  const result = stackConfig("OWNER_LOGIN", path);
  assert.equal(result.code, 0);
  assert.equal(result.stdout.trim(), "ada");
});

test("missing key prints nothing", () => {
  const path = writeConfig(tempDir(), { OWNER_LOGIN: "ada" });
  const result = stackConfig("BOT_LOGIN", path);
  assert.equal(result.code, 0);
  assert.equal(result.stdout, "");
});

test("missing file prints nothing", () => {
  const result = stackConfig("OWNER_LOGIN", join(tempDir(), "no-such-file"));
  assert.equal(result.code, 0);
  assert.equal(result.stdout, "");
});

test("expands ~", () => {
  const path = writeConfig(tempDir(), { BOT_TOKEN_FILE: "~/t" });
  const result = stackConfig("BOT_TOKEN_FILE", path);
  assert.equal(result.stdout.trim(), `${process.env.HOME}/t`);
});

test("ignores comments", () => {
  const dir = tempDir();
  const path = join(dir, "config");
  writeFileSync(path, "# OWNER_LOGIN=nobody\nOWNER_LOGIN=ada\n  # BOT_LOGIN=hidden\n");
  assert.equal(stackConfig("OWNER_LOGIN", path).stdout.trim(), "ada");
  assert.equal(stackConfig("BOT_LOGIN", path).stdout, "");
});

test("stack_config_path prints the path in use", () => {
  const path = writeConfig(tempDir(), { OWNER_LOGIN: "ada" });
  const result = run("bash", ["-c", `source "${lib}"; stack_config_path`], {
    env: { CLAUDE_STACK_CONFIG: path },
  });
  assert.equal(result.stdout.trim(), path);
});

test("stack_config_path defaults to the config folder in HOME", () => {
  const home = tempDir();
  const result = run("bash", ["-c", `source "${lib}"; stack_config_path`], {
    env: { CLAUDE_STACK_CONFIG: "", HOME: home },
  });
  assert.equal(result.stdout.trim(), `${home}/.config/claude-stack/config`);
});

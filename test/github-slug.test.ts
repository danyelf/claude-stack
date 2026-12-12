import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { run } from "./helpers.ts";

const lib = join(import.meta.dirname, "..", "lib", "common.sh");

function slug(url: string): string {
  return run("bash", ["-c", `. "${lib}"; github_slug "$1"`, "x", url]).stdout.trim();
}

test("github_slug reads every GitHub address form", () => {
  for (const url of [
    "https://github.com/ada/demo.git",
    "https://github.com/ada/demo",
    "https://github.com/ada/demo/",
    "https://ada@github.com/ada/demo.git",
    "https://ada:token@github.com/ada/demo.git",
    "http://github.com/ada/demo.git",
    "ssh://git@github.com/ada/demo.git",
    "ssh://git@github.com/ada/demo",
    "git@github.com:ada/demo.git",
    "git@github.com:ada/demo",
  ]) {
    assert.equal(slug(url), "ada/demo", url);
  }
});

test("github_slug gives nothing for other addresses", () => {
  for (const url of ["https://gitlab.com/ada/demo.git", "git@gitlab.com:ada/demo.git", "/some/local/path", "", "https://github.com/ada"]) {
    assert.equal(slug(url), "", url);
  }
});

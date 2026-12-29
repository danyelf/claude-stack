import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fakeBin, run, tempDir, writeConfig } from "./helpers.ts";

const root = join(import.meta.dirname, "..");
const wrapperDir = join(root, "lib", "bin");

// What GitHub tells the bot about a repo, and how the command itself ends.
type Setup = { access?: "write" | "read" | "none" | "offline"; invited?: string; exit?: number };

// A folder with a fake gh that prints which account it ran as. The bot's checks answer from `setup`.
function machine(setup: Setup = {}) {
  const dir = tempDir();
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const access = {
    write: "echo true",
    read: "echo false",
    none: 'echo \'{"message":"Not Found"}\'; echo "gh: Not Found (HTTP 404)" >&2; exit 1',
    offline: 'echo "error connecting to api.github.com" >&2; exit 1',
  }[setup.access ?? "write"];
  fakeBin(
    bin,
    "gh",
    `case "$*" in
  "api repos/"*"--jq .permissions.push") ${access} ;;
  "api user/repository_invitations"*) echo "${setup.invited ?? ""}" ;;
  *)
    if [ "\${GH_CONFIG_DIR:-}" = "${join(dir, "gh")}" ]; then echo "bot [\${GH_TOKEN:-}\${GITHUB_TOKEN:-}]"; else echo owner; fi
    [ "$1 $2" != "auth git-credential" ] || cat
    exit ${setup.exit ?? 0} ;;
esac`,
  );
  const env: Record<string, string> = {
    PATH: `${wrapperDir}:${bin}:${process.env.PATH}`,
    CLAUDE_STACK_CONFIG: writeConfig(dir, { OWNER_LOGIN: "ada", BOT_LOGIN: "ada-bot" }),
    GH_CONFIG_DIR: "",
    GH_REPO: "",
    GH_TOKEN: "owners",
    GITHUB_TOKEN: "owners",
  };
  const log = () => (existsSync(join(bin, "gh.log")) ? readFileSync(join(bin, "gh.log"), "utf8").trim().split("\n") : []);
  return { dir, bin, env, log };
}

function repo(remotes: Record<string, string>): string {
  const dir = tempDir();
  run("git", ["init", "-q"], { cwd: dir });
  for (const [name, url] of Object.entries(remotes)) run("git", ["remote", "add", name, url], { cwd: dir });
  return dir;
}

const m = machine();
const mine = repo({ origin: "https://github.com/ada/one.git" });
const theirs = repo({ origin: "https://github.com/grace/two.git" });
const account = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  run("gh", args, { cwd, env: { ...m.env, ...env } }).stdout.trim().split(" ")[0];

test("the folder's repo decides", () => {
  assert.equal(account(mine, ["issue", "list"]), "bot");
  assert.equal(account(theirs, ["issue", "list"]), "owner");
  assert.equal(account(tempDir(), ["issue", "list"]), "owner");
  assert.equal(account(repo({}), ["issue", "list"]), "owner");
  assert.equal(account(repo({ origin: "git@github.com:Ada/one.git" }), ["issue", "list"]), "bot");
  assert.equal(account(repo({ origin: "https://github.com/adalovelace/one" }), ["issue", "list"]), "owner");
  assert.equal(account(repo({ origin: "https://example.com/ada/one" }), ["issue", "list"]), "owner");
});

test("a subfolder and a worktree count as the repo", () => {
  const dir = repo({ origin: "https://github.com/ada/one.git" });
  const sub = join(dir, "a", "b");
  mkdirSync(sub, { recursive: true });
  assert.equal(account(sub, ["issue", "list"]), "bot");
  run("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: dir });
  const tree = join(tempDir(), "tree");
  run("git", ["worktree", "add", "-q", tree, "-b", "side"], { cwd: dir });
  assert.equal(account(tree, ["issue", "list"]), "bot");
});

test("moving between repos changes the account, in one command or through another program", () => {
  const r = run("bash", ["-c", `gh issue list; cd "${theirs}" && gh issue list; cd "${mine}"; echo 1 | xargs gh issue view`], {
    cwd: mine,
    env: m.env,
  });
  assert.deepEqual(r.stdout.trim().split("\n").map((l) => l.split(" ")[0]), ["bot", "owner", "bot"]);
});

test("in a fork, the repo gh works on decides", () => {
  const fork = repo({ origin: "https://github.com/ada/two.git", upstream: "https://github.com/grace/two.git" });
  assert.equal(account(fork, ["pr", "list"]), "owner");
  run("git", ["config", "remote.origin.gh-resolved", "base"], { cwd: fork });
  assert.equal(account(fork, ["pr", "list"]), "bot");
});

test("a repo named in the command beats the folder", () => {
  const cases: [string[], Record<string, string>?][] = [
    [["issue", "list", "-R", "NAME"]],
    [["issue", "list", "-RNAME"]],
    [["issue", "list", "--repo", "NAME"]],
    [["issue", "list", "--repo=NAME"]],
    [["issue", "list", "-R", "github.com/NAME"]],
    [["issue", "list", "-R", "https://github.com/NAME"]],
    [["issue", "list"], { GH_REPO: "NAME" }],
    [["pr", "view", "https://github.com/NAME/pull/3"]],
    [["pr", "review", "-c", "-R", "NAME", "-b", "ok"]],
    [["api", "repos/NAME/issues"]],
    [["api", "-X", "POST", "/repos/NAME/issues", "-f", "title=x"]],
    [["api", "https://api.github.com/repos/NAME"]],
    [["repo", "view", "NAME"]],
    [["repo", "clone", "git@github.com:NAME.git"]],
  ];
  for (const [args, env] of cases) {
    const fill = (name: string) => args.map((a) => a.replace("NAME", name));
    const envFor = (name: string) => (env ? { GH_REPO: name } : {});
    assert.equal(account(theirs, fill("ada/one"), envFor("ada/one")), "bot", args.join(" "));
    assert.equal(account(mine, fill("grace/two"), envFor("grace/two")), "owner", args.join(" "));
  }
});

test("a repo mentioned in a post doesn't decide", () => {
  assert.equal(account(mine, ["issue", "comment", "1", "--body", "https://github.com/grace/two/issues/3"]), "bot");
  assert.equal(account(mine, ["issue", "comment", "1", "-b", "-R grace/two is how"]), "bot");
  assert.equal(account(mine, ["issue", "comment", "1", "-b", "https://github.com/grace/two has it"]), "bot");
});

test("commands that name no repo go by the folder", () => {
  assert.equal(account(mine, ["api", "user"]), "bot");
  assert.equal(account(theirs, ["api", "user"]), "owner");
  assert.equal(account(mine, ["api", "repos/{owner}/{repo}/issues"]), "bot");
  assert.equal(account(tempDir(), ["repo", "create", "ada/new"]), "owner");
});

test("the bot never runs with a token from the environment", () => {
  assert.equal(run("gh", ["issue", "list"], { cwd: mine, env: m.env }).stdout.trim(), "bot []");
});

test("with no config, gh is left alone", () => {
  assert.equal(account(mine, ["issue", "list"], { CLAUDE_STACK_CONFIG: "/no/such/config" }), "owner");
});

test("no real gh on PATH", () => {
  const r = run(join(wrapperDir, "gh"), ["issue", "list"], { cwd: mine, env: { ...m.env, PATH: `${wrapperDir}:/usr/bin:/bin` } });
  // Linux images may have gh in /usr/bin, which is then a real one.
  if (!existsSync("/usr/bin/gh")) assert.equal(r.code, 127);
});

// What a failed command in one of the owner's repos prints, besides its own output.
function failed(setup: Setup, args = ["issue", "create"], cwd = mine) {
  const box = machine({ exit: 4, ...setup });
  return { ...run("gh", args, { cwd, env: box.env }), log: box.log() };
}

test("a failure where the bot can't write says how to add it", () => {
  const r = failed({ access: "read" });
  assert.equal(r.code, 4);
  assert.match(r.stderr, /⚠️ ada-bot can't write to ada\/one\..*https:\/\/github\.com\/ada\/one\/settings\/access/);
});

test("a repo the bot can't see may be private or misspelled", () => {
  assert.match(failed({ access: "none" }).stderr, /⚠️ ada-bot can't see ada\/one: .*no such repo.*settings\/access/);
});

test("a waiting invitation only needs accepting", () => {
  const { stderr } = failed({ access: "none", invited: "Ada/one" });
  assert.match(stderr, /invitation.*https:\/\/github\.com\/ada\/one\/invitations/);
  assert.doesNotMatch(stderr, /settings\/access/);
  assert.match(failed({ access: "none", invited: "ada/other" }).stderr, /settings\/access/);
});

test("no reminder when access isn't the problem, or the account is the owner's", () => {
  assert.equal(failed({ access: "write" }).stderr, "");
  assert.equal(failed({ access: "offline" }).stderr, "");
  assert.equal(failed({ access: "read" }, ["issue", "create"], theirs).stderr, "");
});

test("a command that works makes no extra request", () => {
  const box = machine({ access: "read" });
  const r = run("gh", ["issue", "list"], { cwd: mine, env: box.env });
  assert.equal(r.stderr, "");
  assert.deepEqual(box.log(), ["issue list"]);
});

test("git's sign-in goes by the address git asks about, not the folder", () => {
  const ask = (path: string, setup: Setup = {}) =>
    run("gh", ["auth", "git-credential", "get"], {
      cwd: theirs,
      env: machine(setup).env,
      input: `protocol=https\nhost=github.com\n${path}\n`,
    });
  const r = ask("path=ada/one.git\n");
  assert.match(r.stdout, /^bot \[\]\nprotocol=https\nhost=github\.com\npath=ada\/one\.git\n/);
  assert.equal(r.stderr, "");
  assert.match(ask("path=ada/one.git\n", { access: "read" }).stderr, /⚠️ ada-bot can't write to ada\/one\./);
  assert.match(ask("").stdout, /^owner\nprotocol=https/);
});

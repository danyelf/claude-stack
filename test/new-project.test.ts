import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fakeBin, run, tempDir, writeConfig } from "./helpers.ts";

const root = join(import.meta.dirname, "..");
const script = join(root, "scripts", "new-project");

const allLabels = ["bug", "enhancement", "task", "chore", "documentation", "P0", "P1", "P2", "P3", "P4", "in-progress"];

type Setup = {
  labels?: string[];
  rulesets?: string[];
  rulesetsForbidden?: boolean;
  forbiddenMessage?: string;
  rulesetDetail?: string;
  protection?: string;
  invitations?: string;
  autoMerge?: boolean;
  files?: Record<string, string>;
};

function setup(opts: Setup = {}) {
  const dir = tempDir();
  const home = join(dir, "home");
  const bin = join(dir, "bin");
  const repo = join(dir, "repo");
  const state = join(dir, "state");
  for (const d of [home, bin, repo, state]) mkdirSync(d, { recursive: true });

  run("git", ["init", "-q"], { cwd: repo, env: { HOME: home } });
  run("git", ["remote", "add", "origin", "https://github.com/ada/demo.git"], { cwd: repo, env: { HOME: home } });
  for (const [path, text] of Object.entries(opts.files ?? {})) {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), text);
  }

  writeFileSync(join(state, "labels"), (opts.labels ?? []).map((l) => l + "\n").join(""));
  writeFileSync(join(state, "rulesets"), (opts.rulesets ?? []).map((l) => l + "\n").join(""));
  writeFileSync(join(state, "automerge"), opts.autoMerge ? "true\n" : "false\n");
  writeFileSync(join(state, "collaborators"), "");
  if (opts.rulesetsForbidden) {
    writeFileSync(join(state, "forbidden"), opts.forbiddenMessage ?? "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)\n");
  }
  if (opts.rulesetDetail) writeFileSync(join(state, "ruleset-detail"), opts.rulesetDetail);
  if (opts.protection) writeFileSync(join(state, "protection"), opts.protection);
  writeFileSync(join(state, "invitations"), opts.invitations ?? "");

  // Answers from the files in `state`, and records what was changed there, so a second
  // run sees what the first one did.
  fakeBin(
    bin,
    "gh",
    `S="${state}"
case "$*" in
  "api repos/ada/demo/collaborators/ada-bot") grep -qx ada-bot "$S/collaborators" ;;
  "api repos/ada/demo/invitations"*) printf '%s' "$(cat "$S/invitations")" ;;
  "api -X PUT repos/ada/demo/collaborators/ada-bot"*) echo ada-bot >> "$S/collaborators" ;;
  "api repos/ada/demo/branches/main/protection")
    [ -e "$S/protection" ] && cat "$S/protection" || { echo "gh: Branch not protected (HTTP 404)" >&2; exit 1; } ;;
  "api repos/ada/demo/rulesets/"*)
    if [ -e "$S/ruleset-detail" ]; then cat "$S/ruleset-detail"; else echo '{"conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"]}},"rules":[{"type":"pull_request","parameters":{"require_code_owner_review":true}}]}'; fi ;;
  "api repos/ada/demo/rulesets"*)
    if [ -e "$S/forbidden" ]; then cat "$S/forbidden" >&2; exit 1; fi
    awk '{printf "%s\\t%s\\n", NR, $0}' "$S/rulesets" ;;
  "api -X POST repos/ada/demo/rulesets"*)
    if [ -e "$S/forbidden" ]; then cat "$S/forbidden" >&2; exit 1; fi
    cat > "$S/ruleset-body.json"
    jq -r .name "$S/ruleset-body.json" >> "$S/rulesets" ;;
  "label list"*) cat "$S/labels" ;;
  "label create "*) echo "$3" >> "$S/labels" ;;
  "repo view --json defaultBranchRef"*) echo main ;;
  "repo view"*) cat "$S/automerge" ;;
  "repo edit --enable-auto-merge") echo true > "$S/automerge" ;;
  *) echo "fake gh: unexpected call: $*" >&2; exit 1 ;;
esac`,
  );

  const config = writeConfig(dir, { OWNER_LOGIN: "ada", BOT_LOGIN: "ada-bot" });
  const env = {
    HOME: home,
    PATH: `${bin}:${process.env.PATH}`,
    CLAUDE_STACK_CONFIG: config,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const go = () => run(script, [], { cwd: repo, env });
  const calls = () => (existsSync(join(bin, "gh.log")) ? readFileSync(join(bin, "gh.log"), "utf8").split("\n").filter(Boolean) : []);
  const git = (...args: string[]) => run("git", args, { cwd: repo, env }).stdout.trim();
  return { dir, repo, state, go, calls, git };
}

test("marks the repo", () => {
  const t = setup();
  const r = t.go();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(t.git("config", "claude.bot"), "true");
});

test("invites the bot", () => {
  const t = setup();
  t.go();
  assert.ok(t.calls().includes("api -X PUT repos/ada/demo/collaborators/ada-bot -f permission=push"), t.calls().join("\n"));
});

test("creates missing labels only", () => {
  const t = setup({ labels: ["bug"] });
  t.go();
  const created = t.calls().filter((c) => c.startsWith("label create "));
  assert.equal(created.length, allLabels.length - 1);
  assert.ok(!created.some((c) => c.startsWith("label create bug ")));
  for (const name of allLabels.filter((l) => l !== "bug")) {
    assert.equal(created.filter((c) => c.startsWith(`label create ${name} `)).length, 1, name);
  }
});

test("requires code owner review", () => {
  const t = setup();
  t.go();
  const body = JSON.parse(readFileSync(join(t.state, "ruleset-body.json"), "utf8"));
  const rule = body.rules.find((r: { type: string }) => r.type === "pull_request");
  assert.equal(rule.parameters.require_code_owner_review, true);
  assert.equal(rule.parameters.required_approving_review_count, 1);
  assert.deepEqual(body.conditions.ref_name.include, ["~DEFAULT_BRANCH"]);
  assert.deepEqual(body.bypass_actors, [{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "pull_request" }]);
});

test("leaves an existing ruleset alone", () => {
  const t = setup({ rulesets: ["Owner approval"] });
  const r = t.go();
  assert.ok(!t.calls().some((c) => c.startsWith("api -X POST")));
  assert.match(r.stdout, /already present/);
});

test("no branch rules on this plan", () => {
  const t = setup({ rulesetsForbidden: true });
  const r = t.go();
  assert.match(r.stdout, /⚠️ Branch rules need a paid plan for private repos/);
  assert.equal(t.git("config", "claude.bot"), "true");
  assert.ok(t.calls().includes("repo edit --enable-auto-merge"));
  assert.ok(t.calls().some((c) => c.startsWith("label create ")));
  assert.ok(existsSync(join(t.repo, "AGENTS.md")));
});

test("turns on auto-merge", () => {
  const t = setup();
  t.go();
  assert.ok(t.calls().includes("repo edit --enable-auto-merge"));
});

test("writes missing files only", () => {
  const t = setup({ files: { "AGENTS.md": "mine\n" } });
  t.go();
  assert.equal(readFileSync(join(t.repo, "AGENTS.md"), "utf8"), "mine\n");
  for (const f of [
    "CLAUDE.md",
    "REVIEW.md",
    "CODEOWNERS",
    ".claude/settings.json",
    ".githooks/pre-commit",
    ".github/workflows/review-freshness.yml",
    ".github/workflows/auto-merge.yml",
    "scripts/review-freshness.sh",
  ]) {
    assert.ok(existsSync(join(t.repo, f)), f);
  }
  assert.equal(readFileSync(join(t.repo, "CODEOWNERS"), "utf8"), "* @ada\n");
  assert.ok(statSync(join(t.repo, ".githooks/pre-commit")).mode & 0o100, "pre-commit is executable");
  assert.ok(statSync(join(t.repo, "scripts/review-freshness.sh")).mode & 0o100, "script is executable");
});

test("reports each file as written or already present", () => {
  const t = setup({ files: { "AGENTS.md": "mine\n" } });
  const r = t.go();
  assert.match(r.stdout, /File: AGENTS\.md already present/);
  assert.match(r.stdout, /File: wrote REVIEW\.md/);
});

test("points git at the hooks", () => {
  const t = setup();
  t.go();
  assert.equal(t.git("config", "core.hooksPath"), ".githooks");
});

test("keeps an existing core.hooksPath and says so", () => {
  const t = setup();
  t.git("config", "core.hooksPath", "my-hooks");
  const r = t.go();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(t.git("config", "core.hooksPath"), "my-hooks");
  assert.match(r.stdout, /^⚠️.*already has its own git hooks/m);
  assert.ok(existsSync(join(t.repo, ".githooks/pre-commit")));
});

test("keeps a real hook in .git/hooks and says so", () => {
  const t = setup();
  const hook = join(t.repo, ".git", "hooks", "pre-commit");
  mkdirSync(join(t.repo, ".git", "hooks"), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\nexit 0\n");
  const r = t.go();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(t.git("config", "core.hooksPath"), "");
  assert.match(r.stdout, /^⚠️.*already has its own git hooks/m);
  assert.equal(readFileSync(hook, "utf8"), "#!/bin/sh\nexit 0\n");
  assert.ok(existsSync(join(t.repo, ".githooks/pre-commit")));
});

test("second run changes nothing", () => {
  const t = setup();
  t.go();
  const filesAfterFirst = run("find", [t.repo, "-type", "f", "-not", "-path", "*/.git/*", "-exec", "cksum", "{}", "+"]).stdout;
  const firstCalls = t.calls().length;
  const r = t.go();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const filesAfterSecond = run("find", [t.repo, "-type", "f", "-not", "-path", "*/.git/*", "-exec", "cksum", "{}", "+"]).stdout;
  assert.equal(filesAfterSecond, filesAfterFirst);
  const second = t.calls().slice(firstCalls);
  assert.ok(second.length > 0);
  for (const call of second) {
    assert.ok(
      !/^api -X /.test(call) && !call.startsWith("label create") && !call.startsWith("repo edit"),
      `second run made a change: ${call}`,
    );
  }
  assert.doesNotMatch(r.stdout, /wrote|created|turned on|invited|set claude/i);
});

test("prints the manual steps, ending with Cloudflare", () => {
  const t = setup();
  const r = t.go();
  const last = r.stdout.trim().split("\n").pop() ?? "";
  assert.match(last, /Cloudflare/);
});

test("stops with a warning when origin is not on GitHub", () => {
  const t = setup();
  run("git", ["remote", "set-url", "origin", "https://example.com/ada/demo.git"], { cwd: t.repo, env: { HOME: join(t.dir, "home") } });
  const r = t.go();
  assert.notEqual(r.code, 0);
  assert.match(r.stdout, /^⚠️/m);
});

test("the pre-commit hook runs the scripts that exist and refuses on failure", () => {
  const t = setup();
  t.go();
  const hook = join(t.repo, ".githooks", "pre-commit");
  const env = { HOME: join(t.dir, "home") };

  let r = run(hook, [], { cwd: t.repo, env });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /no package\.json/);

  writeFileSync(join(t.repo, "package.json"), JSON.stringify({ scripts: { test: "exit 1" } }));
  const bin = join(t.dir, "bin");
  fakeBin(bin, "npm", 'case "$2" in test) exit 1 ;; esac');
  const pathEnv = { ...env, PATH: `${bin}:${process.env.PATH}` };
  r = run(hook, [], { cwd: t.repo, env: pathEnv });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /npm run test/);
  assert.match(r.stdout, /--no-verify/);

  writeFileSync(join(t.repo, "pnpm-lock.yaml"), "");
  fakeBin(bin, "pnpm", "exit 0");
  writeFileSync(join(t.repo, "package.json"), JSON.stringify({ scripts: { format: "x", test: "x" } }));
  r = run(hook, [], { cwd: t.repo, env: pathEnv });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /passed: format test/);
  assert.doesNotMatch(r.stdout, /typecheck/);
});

test("a differently named ruleset that requires a pull request counts as branch rules", () => {
  const t = setup({ rulesets: ["Protect main"] });
  const r = t.go();
  assert.ok(!t.calls().some((c) => c.startsWith("api -X POST")));
  assert.match(r.stdout, /Branch rules already present \(Protect main\)/);
  assert.doesNotMatch(r.stdout, /⚠️/);
});

test("an existing rule without code owner review is reported, not changed", () => {
  const detail = '{"conditions":{"ref_name":{"include":["refs/heads/main"]}},"rules":[{"type":"pull_request","parameters":{"require_code_owner_review":false}}]}';
  const t = setup({ rulesets: ["Protect main"], rulesetDetail: detail });
  const r = t.go();
  assert.ok(!t.calls().some((c) => c.startsWith("api -X POST")));
  assert.match(r.stdout, /⚠️ .*does not require a code owner/);
});

test("a ruleset for other branches does not count", () => {
  const detail = '{"conditions":{"ref_name":{"include":["refs/heads/release"]}},"rules":[{"type":"pull_request","parameters":{}}]}';
  const t = setup({ rulesets: ["Release rules"], rulesetDetail: detail });
  t.go();
  assert.ok(t.calls().some((c) => c.startsWith("api -X POST")));
});

test("classic branch protection counts as branch rules", () => {
  const t = setup({ protection: '{"required_pull_request_reviews":{"require_code_owner_reviews":true}}' });
  const r = t.go();
  assert.ok(!t.calls().some((c) => c.startsWith("api -X POST")));
  assert.match(r.stdout, /Branch rules already present \(branch protection\)/);
});

test("labels are compared without regard to case", () => {
  const t = setup({ labels: ["Bug"] });
  t.go();
  assert.ok(!t.calls().some((c) => c.startsWith("label create bug ")));
  assert.equal(t.calls().filter((c) => c.startsWith("label create ")).length, allLabels.length - 1);
});

test("a 403 that is not about the plan is a failure", () => {
  const t = setup({ rulesetsForbidden: true, forbiddenMessage: "gh: Resource not accessible by personal access token (HTTP 403)\n" });
  const r = t.go();
  assert.equal(r.code, 1);
  assert.match(r.stdout, /⚠️ Could not read the repo's branch rules/);
  assert.doesNotMatch(r.stdout, /paid plan/);
});

test("a pending invitation for the bot is not sent again", () => {
  const t = setup({ invitations: "ada-bot\n" });
  const r = t.go();
  assert.ok(!t.calls().some((c) => c.startsWith("api -X PUT")));
  assert.match(r.stdout, /invitation for ada-bot is already sent/);
});

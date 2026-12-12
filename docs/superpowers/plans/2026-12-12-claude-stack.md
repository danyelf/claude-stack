# claude-stack Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the claude-stack plugin as described in its design: rules loaded at every session
start, guard hooks, three skills, and the `setup-machine` and `new-project` scripts.

**Architecture:** One repo that is both a Claude Code plugin and its marketplace. Hooks and scripts
are bash, and read one config file through a shared reader. Tests are Node's built-in runner
(`node --test`, TypeScript run directly by Node 24). They drive each script with sample inputs, and
replace `gh`, `claude` and `git` remotes with fake commands on `PATH`.

**Tech Stack:** bash, perl (the existing heredoc parser), jq, git, gh, Node 24 for tests only. No
npm dependencies.

**Spec:** `docs/design.md`

## Global Constraints

- No personal name, account, email or project name anywhere in the repo. The only exceptions are
  `marketplace.json`'s `owner`, `plugin.json`'s `author` and `repository`, and the `LICENSE`
  copyright line.
- The text says "the owner" and "the bot account". Real values come only from the config, and are
  never written into the text as placeholders.
- Rules text loaded at session start stays under **10,000 characters**, including the line naming
  the owner and bot.
- `plugin.json` sets no `version`.
- Every script is safe to run again: a second run changes nothing and says so.
- Nothing fails quietly. Each step that can't finish prints one line starting with `⚠️`.
- A hook that fails on its own error lets the command through and prints a warning. It never
  blocks because of its own failure.
- No secret in the repo, the config or any test fixture.
- Instruction text mentions only what is in use: no notes about retired tools or folders.

## Review Focus

1. **A machine with no config yet, or only part of one.** The first session after installing the
   plugin, before setup has run: the rules still load, one `⚠️` line names what's missing, and no
   hook crashes. (Task 3, Task 4)
2. **A session that starts in a subfolder of a marked repo, outside any repo, or in a worktree.**
   The token is set exactly when the repo containing the start folder is marked. A worktree reads
   the mark of the repo it belongs to. (Task 3)
3. **A hook whose own tools are missing** (no `jq` or `perl` on `PATH`). The command goes through,
   with a warning. (Task 4)
4. **A `settings.json` that is absent, already holds some of the permissions, or has keys the kit
   doesn't know about.** The merge creates the file or adds only the missing entries, keeps every
   other key, and a second run leaves the file byte-for-byte the same. (Task 6)
5. **`new-project` on a repo that already has its own `AGENTS.md`, labels or branch rules.** It
   leaves them alone, creates no duplicate labels, and reports each item as already present.
   (Task 7)

## Config

Every task reads the same file, defined here once.

Path: `${CLAUDE_STACK_CONFIG:-$HOME/.config/claude-stack/config}`. One `KEY=value` per line; `#`
starts a comment. The keys:

| Key | Example | Used by |
|---|---|---|
| `OWNER_NAME` | `Ada` | session start line |
| `OWNER_LOGIN` | `ada` | session start line, CODEOWNERS, rulesets |
| `BOT_LOGIN` | `ada-bot` | session start line, collaborator invite |
| `AUTHOR_NAME` | `Claude (for Ada)` | session env |
| `AUTHOR_EMAIL` | `ada+claude@example.com` | session env |
| `BOT_TOKEN_FILE` | `~/.config/claude-github/token` | session env, setup check |
| `EXTRA_PLUGINS` | `board@ada-tools` | setup-machine (space-separated) |
| `EXTRA_COMMANDS` | `brew install jq` | setup-machine (one shell line each, `;;`-separated) |
| `DISABLED_HOOKS` | `enforce-venv nag-python-shape` | hook runner (space-separated) |
| `FORBIDDEN_NAMES` | `ada,ada-bot,adas-project` | name check (comma-separated, case-insensitive) |

`config.example` in the repo holds exactly these keys with the example values above.

---

### Task 1: Confirm the open questions in a scratch plugin

The design leaves four facts to confirm, and Task 3's shape depends on the first one. Nothing here
is kept except the findings.

**Files:**
- Create: `docs/findings.md`

- [ ] **Step 1:** In a scratch folder outside the repo, make a minimal plugin. Its `SessionStart`
  hook (all matchers) appends `export STACK_PROBE=yes` to `$CLAUDE_ENV_FILE`, and prints
  `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"PROBE-RULE-7"}}`.
- [ ] **Step 2:** Run `claude -p --plugin-dir <scratch> "Run echo \$STACK_PROBE with Bash, then tell me whether your context contains PROBE-RULE-7."`.
  Expected: the output shows `yes` and confirms the rule text.
- [ ] **Step 3:** Check that `SessionStart` fires again after compaction: start an interactive
  session with `--plugin-dir`, run `/compact`, and ask again for the probe text. Then do the same
  for `/clear`.
- [ ] **Step 4:** Put both `plugin.json` and `marketplace.json` (`"source": "./"`) in one
  `.claude-plugin/` folder. Run `claude plugin validate <scratch>`, then add it with
  `claude plugin marketplace add <scratch>`, install it at **project** scope in a scratch repo, and
  check that it loads. Remove it again with `claude plugin marketplace remove`. Never use user
  scope here: that would change the machine's real setup.
- [ ] **Step 5:** Find whether any `claude plugin` subcommand or settings key turns on auto-update
  for one marketplace (`claude plugin marketplace --help`, then the docs: the
  `extraKnownMarketplaces` entry's `autoUpdate`).
- [ ] **Step 6:** Write `docs/findings.md`: one short paragraph per question, saying what was
  run and what happened. If Step 2's variable did not arrive, write "Fallback needed" at the top.
  Task 3 then takes its fallback branch.
- [ ] **Step 7: Commit** `docs/findings.md`.

### Task 2: Plugin skeleton, config reader, name check and CI

**Files:**
- Create: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` (shape as confirmed in
  Task 1)
- Create: `lib/config.sh`, `config.example`, `LICENSE` (MIT), `package.json` (scripts only:
  `"test": "node --test test/"`)
- Create: `test/helpers.ts`, `test/config.test.ts`, `test/names.test.ts`
- Create: `.githooks/pre-push`, `.github/workflows/test.yml`

**Interfaces:**
- Produces: `lib/config.sh` defines `stack_config KEY` (prints the value, or nothing if missing;
  expands a leading `~`), and `stack_config_path` (prints the path in use).
- Produces: `test/helpers.ts` exports:
  - `run(cmd: string, args: string[], opts: {input?: string, env?: Record<string,string>, cwd?: string}) => {code: number, stdout: string, stderr: string}`
  - `tempDir(): string`
  - `writeConfig(dir: string, values: Record<string,string>): string` (returns the path)
  - `fakeBin(dir: string, name: string, script: string): void` (an executable on a `PATH` dir;
    every call is appended to `<dir>/<name>.log`)

- [ ] **Step 1: Write the failing tests**
  - `config.test.ts`:
    - `reads a key`: config `OWNER_LOGIN=ada` → `stack_config OWNER_LOGIN` prints `ada`.
    - `missing key prints nothing`: exit 0, empty output.
    - `missing file prints nothing`: same.
    - `expands ~`: `BOT_TOKEN_FILE=~/t` prints `$HOME/t`.
    - `ignores comments`: a `# x` line has no effect.
  - `names.test.ts`:
    - `no forbidden name in the repo`: walks every tracked file (`git ls-files`) and fails on any
      case-insensitive match from `FORBIDDEN_NAMES`, except the exempt fields named in Global
      Constraints. The failure names each file and line.
    - It skips, printing a notice, when `FORBIDDEN_NAMES` is unset.
- [ ] **Step 2:** `npm test`. Expected: FAIL, because `lib/config.sh` doesn't exist.
- [ ] **Step 3:** Implement `lib/config.sh`, the two `.claude-plugin` files, `config.example`, and
  `LICENSE`.
- [ ] **Step 4:** Add `.githooks/pre-push`, which runs `npm test` and blocks the push on failure.
  The README (Task 8) says to run `git config core.hooksPath .githooks` once per clone.
- [ ] **Step 5:** Add `.github/workflows/test.yml`. On push and pull request, it runs `npm test`
  with `FORBIDDEN_NAMES` taken from the Actions secret `STACK_FORBIDDEN_NAMES`, and
  `claude plugin validate .` if the CLI can be installed in CI (otherwise skip that step with a
  notice).
- [ ] **Step 6:** `npm test` with a local config that sets `FORBIDDEN_NAMES`. Expected: PASS.
- [ ] **Step 7: Commit.**

### Task 3: Rules and the session start hook

**Files:**
- Create: `rules.md`
- Create: `hooks/session-start.sh`, `hooks/hooks.json` (SessionStart entry only for now)
- Test: `test/session-start.test.ts`

**Interfaces:**
- Consumes: `stack_config` (Task 2).
- Produces: `hooks/hooks.json`, which Task 4 adds its entries to.

- [ ] **Step 1:** Write `rules.md` from the owner's current global `~/.claude/CLAUDE.md`, made
  general: "you"/"me" become "the owner", account names become "the bot account", and sections
  about one machine are dropped. Add the workflow from the design's "The workflow it carries"
  where the old file doesn't already say it. Keep it short: the cap is shared with the opening
  line.
- [ ] **Step 2: Write the failing tests** (`test/session-start.test.ts`). The hook input is
  `{"source":"startup","cwd":<dir>}` and `CLAUDE_ENV_FILE` is a temp file.
  - `loads the rules`: `additionalContext` contains `rules.md`'s first heading.
  - `names owner and bot first`: `additionalContext` starts with
    `The owner is Ada (GitHub \`ada\`). The bot account is \`ada-bot\`.`
  - `stays under the cap`: `additionalContext.length < 10000`.
  - `sets the author`: the env file has `export GIT_AUTHOR_NAME=`, `GIT_AUTHOR_EMAIL`,
    `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL` and `GIT_CONFIG_COUNT=1`,
    `GIT_CONFIG_KEY_0=commit.gpgsign`, `GIT_CONFIG_VALUE_0=false`. Values are shell-quoted.
  - `token in a marked repo`: cwd is a subfolder of a repo with `claude.bot=true`, and the token
    file holds `t0k`. The env file exports `GH_TOKEN=t0k`.
  - `token in a worktree of a marked repo`: same, from a `git worktree add` folder.
  - `no token outside a marked repo`: unmarked repo, and a folder outside any repo. The env file
    has no `GH_TOKEN`.
  - `marked repo, token file missing`: output contains a `⚠️` line naming the token file; the
    rules still load; no `GH_TOKEN`.
  - `no config at all`: the rules load without the owner line, plus one `⚠️` line saying the config
    is missing and naming `setup-machine`; exit 0.
  - `no CLAUDE_ENV_FILE`: the rules still load, exit 0.
- [ ] **Step 3:** `npm test`. Expected: FAIL.
- [ ] **Step 4:** Implement `hooks/session-start.sh` and register it in `hooks/hooks.json` for
  `startup|resume|clear|compact`, as `${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh`. Build the JSON
  with `jq`. **Fallback** (only if `docs/findings.md` says "Fallback needed"): drop the env-file
  writing and its tests. Task 6 then writes the author into `settings.json`, and the README
  describes the shell wrapper.
- [ ] **Step 5:** `npm test`. Expected: PASS.
- [ ] **Step 6:** Check by hand: `claude -p --plugin-dir . "What does your context say about who the owner is?"`
  with a scratch `CLAUDE_STACK_CONFIG`. Expected: it names the scratch owner.
- [ ] **Step 7: Commit.**

### Task 4: The guard hooks

**Files:**
- Create: `hooks/run.sh`, and from `~/.claude/hooks/`: `enforce-worktree.sh`,
  `enforce-pkg-manager.sh`, `enforce-venv.sh`, `pre-commit-build-check.sh`, `nag-python-shape.sh`,
  `worktree-install.sh`, `heredoc.pl`. Leave out the `.bak*` files.
- Modify: `hooks/hooks.json`
- Test: `test/hooks/<hook>.test.ts`, one per hook, and `test/hooks/run.test.ts`

**Interfaces:**
- Consumes: `stack_config DISABLED_HOOKS` (Task 2); `hooks/hooks.json` (Task 3).
- Produces: `hooks/run.sh <name>`, which every entry in `hooks.json` other than the session start
  hook calls.

`run.sh` passes stdin to `hooks/<name>.sh` and returns its output and exit code, with three
exceptions:
- If `<name>` is in `DISABLED_HOOKS`, it exits 0 with no output.
- If a tool the hook needs is missing (`jq`, `perl`), it exits 0 and prints a `⚠️` line to stderr.
- If the hook exits with a code other than 0 or 2, it exits 0 and prints a `⚠️` line naming the hook
  and the code.

- [ ] **Step 1: Write the failing tests for `run.sh`:** `disabled hook does nothing`,
  `missing jq passes with a warning` (run with a `PATH` that has no `jq`), `crash passes with a
  warning` (a test hook that exits 3), `block still blocks` (a test hook that exits 2).
- [ ] **Step 2: Write one test file per hook** that pins its current behaviour. Build the cases by
  reading each hook's header comment and logic:
  - `enforce-worktree`: blocks `git checkout -b x` in a primary checkout; allows it in a worktree;
    allows `git checkout -b` inside a heredoc body; allows it with `CLAUDE_ALLOW_PRIMARY_BRANCH=1`.
  - `enforce-pkg-manager`: blocks `npm install` next to `pnpm-lock.yaml`; allows `pnpm install`;
    ignores heredoc text.
  - `enforce-venv`: rewrites `python x.py` to the project's environment when `.venv` exists;
    leaves it alone when no environment exists; never blocks.
  - `pre-commit-build-check`: blocks `git commit` when `.claude/build-check` exits 1; allows it
    when that exits 0.
  - `nag-python-shape`: prints its advice after a `python - <<EOF` command; says nothing after
    `python x.py`.
  - `worktree-install`: runs the package manager's install in a new worktree with `package.json`
    and no `node_modules` (fake `pnpm` on `PATH`); does nothing when `node_modules` exists.
- [ ] **Step 3:** `npm test`. Expected: FAIL.
- [ ] **Step 4:** Copy the hooks in. Take any personal name or machine path out of them, and point
  them at `heredoc.pl` through `$(dirname "$0")`. Write `run.sh`, and register each hook in
  `hooks.json` with the same event and matcher as in the owner's `~/.claude/settings.json` today.
- [ ] **Step 5:** `npm test`. Expected: PASS.
- [ ] **Step 6: Commit.**

### Task 5: The skills

**Files:**
- Create: `skills/prep-for-merge/SKILL.md`, `skills/drift-review/SKILL.md`,
  `skills/landed/SKILL.md`, `skills/landed/sweep-worktrees.sh`
- Test: `test/sweep.test.ts`

- [ ] **Step 1:** Copy each skill from `~/.claude/skills/` and make it general:
  - Replace names with "the owner".
  - Remove every step that writes to the status board, and every mention of the board.
  - drift-review: keep how a review runs. Replace its list of what to look for with "read
    `REVIEW.md` at the repo root; if there is none, use this list", followed by a general list
    (duplication, values that should be read from one source, things computed twice, needless
    machinery and dead code, prose).
  - Drop project-specific lines, such as named folders or a build tool's config.
  - Skill descriptions keep their trigger phrases ("prep for merge", "merged, clean up", "naive
    review").
- [ ] **Step 2: Write the failing test** `test/sweep.test.ts`. In a temp repo with a fake `gh`
  (printing `[]`) and a local bare repo as `origin`:
  - `removes a detached worktree on main`: dry run prints `remove`; `--apply` removes it; no
    `branch '0' not found`.
  - `keeps a locked detached worktree`: prints `keep … locked`.
  - `keeps a worktree with uncommitted changes`.
  - `removes a merged branch worktree and its branch`.
- [ ] **Step 3:** `npm test`. Expected: FAIL.
- [ ] **Step 4:** Copy `~/.claude/skills/landed/sweep-worktrees.sh` (it already has the field
  separator fix).
- [ ] **Step 5:** `npm test`. Expected: PASS.
- [ ] **Step 6:** Check by hand that `claude -p --plugin-dir . "List your skills whose names start with claude-stack"`
  lists all three.
- [ ] **Step 7: Commit.**

### Task 6: setup-machine

**Files:**
- Create: `scripts/setup-machine`, `permissions.json` (the kit's allowed commands)
- Test: `test/setup-machine.test.ts`

**Interfaces:**
- Consumes: `lib/config.sh` (Task 2).
- Usage: `scripts/setup-machine <gist id or URL>`, run from a clone. Gets the gist with
  `gh gist view <id> --raw`.

- [ ] **Step 1:** Write `permissions.json`, a JSON array of the allowed commands that belong to the
  workflow rather than one machine. Sort the current `~/.claude/settings.json` list: keep the
  general commands (`git`, `gh`, `pnpm`, read-only tools, the kit's own scripts); leave out
  anything naming a machine path, a person or one project. Put the list of what was left out, and
  why, in the PR description, not the repo.
- [ ] **Step 2: Write the failing tests.** Use a temp `HOME`, fake `gh` and `claude` on `PATH`
  (their calls are logged), and a gist whose text is a valid config:
  - `writes the config`: `~/.config/claude-stack/config` equals the gist text.
  - `stops without the bot token`: the token file is missing → exit 1, a `⚠️` line saying how to
    make one, and no `claude` calls.
  - `stops when the token isn't the bot`: fake `gh api user` returns another login → exit 1.
  - `installs the plugin`: the `claude` log has `plugin marketplace add <owner>/<repo>`, taken from
    the clone's `origin`, and `plugin install claude-stack@<marketplace> --scope user`.
  - `turns on updates`: auto-update is turned on by the method Task 1 found.
  - `installs extras`: each `EXTRA_PLUGINS` entry is installed, and each `EXTRA_COMMANDS` entry is
    run.
  - `merges permissions`: given a `settings.json` with other keys and one kit permission already
    there, the result keeps the other keys and has each kit permission once.
  - `creates settings.json` when absent.
  - `second run changes nothing`: settings, config and the `claude` log are unchanged on a second
    run, apart from "already installed" lines.
  - `runs gh auth setup-git`.
  - `reports what it couldn't do`: a failing fake `claude` gives a `⚠️` line and a final exit 1.
- [ ] **Step 3:** `npm test`. Expected: FAIL.
- [ ] **Step 4:** Implement `scripts/setup-machine` in the order of the design's seven steps. Merge
  with `jq`, and write the file only when its content changes.
- [ ] **Step 5:** `npm test`. Expected: PASS.
- [ ] **Step 6: Commit.**

### Task 7: new-project

**Files:**
- Create: `scripts/new-project`
- Create: `templates/AGENTS.md`, `templates/CLAUDE.md` (the single line `@AGENTS.md`),
  `templates/REVIEW.md`, `templates/CODEOWNERS`, `templates/.claude/settings.json`,
  `templates/.githooks/pre-commit`, `templates/.github/workflows/review-freshness.yml`,
  `templates/.github/workflows/auto-merge.yml`, `templates/scripts/review-freshness.sh`
- Test: `test/new-project.test.ts`

**Interfaces:**
- Consumes: `lib/config.sh` (Task 2).
- Usage: `scripts/new-project` run inside a repo whose `origin` is on GitHub. Takes no arguments.

The review freshness workflow, its script and the auto-merge workflow come from the owner's main
project's `.github/workflows/` and `scripts/review-freshness.sh`, made general. The check stays
**neutral**: it records how many commits came after the last review and never blocks.

- [ ] **Step 1:** Write the templates.
  - `CODEOWNERS` holds `* @{{OWNER_LOGIN}}`. This is the one template filled in when written,
    because GitHub reads the file literally.
  - `pre-commit` runs `format`, `typecheck` and `test` from `package.json` when those scripts
    exist, says which it ran, and refuses the commit on a failure.
  - `AGENTS.md` is a short skeleton: a heading, a line for what the project is, and empty
    "Rules" and "Commands" sections.
  - `REVIEW.md` holds the general list from drift-review, for the project to edit.
- [ ] **Step 2: Write the failing tests.** Use a temp repo whose `origin` is
  `https://github.com/ada/demo.git`, and a fake `gh` that logs calls and answers from fixtures:
  - `marks the repo`: `git config claude.bot` is `true`.
  - `invites the bot`: `gh api -X PUT repos/ada/demo/collaborators/ada-bot` with `permission=push`.
  - `creates missing labels only`: when the fixture already has `bug`, `gh label create` isn't
    called for `bug`, and is called once for each other label. The labels are `bug`,
    `enhancement`, `task`, `chore`, `documentation`, `P0`–`P4` and `in-progress`.
  - `requires code owner review`: a ruleset on the default branch, created with
    `require_code_owner_review: true` and 1 approval, when none exists. When the fixture has one,
    it isn't changed.
  - `no branch rules on this plan`: the fake `gh` answers the ruleset call with 403 and "Upgrade
    to GitHub Pro" → a `⚠️` line saying branch rules need a paid plan for private repos; the
    other steps still run.
  - `turns on auto-merge`: `gh repo edit --enable-auto-merge`.
  - `writes missing files only`: an existing `AGENTS.md` is untouched, and each missing template
    is written.
  - `points git at the hooks`: `core.hooksPath` is `.githooks`.
  - `second run changes nothing`: the files are unchanged, and the `gh` log shows only reads.
  - `prints the manual steps`: the output ends with the Cloudflare preview step.
- [ ] **Step 3:** `npm test`. Expected: FAIL.
- [ ] **Step 4:** Implement `scripts/new-project`.
- [ ] **Step 5:** `npm test`. Expected: PASS.
- [ ] **Step 6: Commit.**

### Task 8: README

**Files:**
- Create: `README.md`

- [ ] **Step 1:** Write the README. It covers:
  - what the kit is;
  - a new machine: install Claude Code, `gh auth login`, make the bot token file, clone,
    `scripts/setup-machine <gist>`;
  - a new project: `scripts/new-project`;
  - the config keys (point to `config.example`);
  - switching a hook off;
  - `git config core.hooksPath .githooks` for contributors.

  Keep it short and plain.
- [ ] **Step 2:** `npm test`. Expected: PASS, so the name check covers the README.
- [ ] **Step 3: Commit.**

### Task 9: Move this machine over

This changes the owner's live setup, so it runs in the main session with the owner, never as a
subagent, and each step waits for the owner's go-ahead.

- [ ] **Step 1:** Write the owner's config as a secret gist (`gh gist create --secret`), from
  `config.example`.
- [ ] **Step 2:** Back up `~/.claude/settings.json`, `~/.claude/CLAUDE.md` and the three skill
  folders into one dated folder under `~/.claude/backups/`.
- [ ] **Step 3:** Run `scripts/setup-machine <gist>`.
- [ ] **Step 4:** Remove the moved hooks from `~/.claude/settings.json`: the six guards, and the
  `author`/`GIT_CONFIG_*` entries in `env` if Task 3 took its main branch. Move `~/.claude/CLAUDE.md`
  and `~/.claude/skills/{landed,drift-review,prep-for-merge}` into the backup. If Task 3 took its
  main branch, the `claude` shell wrapper that sets the bot token goes too. The status board's
  end-of-turn hook stays in `settings.json` until the board has its own plugin.
- [ ] **Step 5:** Check a new session in two repos, one marked and one not:
  - the rules load;
  - `git checkout -b x` in a primary checkout is blocked;
  - `gh api user` gives the bot only in the marked repo;
  - a test commit's author is the bot.
- [ ] **Step 6:** Delete the stale `scripts/sweep-worktrees.sh` copies in other repos, each through
  that repo's own pull request.

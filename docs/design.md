# claude-stack: design

Status: approved, 2026-12-12.

## Why

One person works with Claude Code across several repos and wants every session, on every machine
and in every new project, to follow the same working rules. Today those rules, the skills that carry
them out and the hooks that enforce them sit loose in one machine's `~/.claude`:

- They have no history. A fix to one script could not be committed anywhere.
- They don't reach a second machine. There, commits come out under the owner's name instead of the
  bot account's, and the skills are missing.
- Copies kept inside repos drift: a fix reaches one copy and not the others.

claude-stack is a Claude Code plugin that carries those rules, skills and hooks. With it, a new
machine or a new project starts out working the same way as the others.

## The workflow it carries

In outline (the rules file says it in full):

- Everything lives in git. Sessions work in worktrees, never in a repo's primary checkout.
- Claude commits and posts as a **bot account**, separate from the **owner**. Claude's past
  decisions are then never attributed to the owner, and the owner can review and approve Claude's
  pull requests, which GitHub forbids for your own.
- Work starts from an issue. Claude leaves notes and pictures on the issue while working out the
  problem, then on the pull request while building, and adds tests that pin down the behaviour.
  Every pull request gets a preview build, and Claude offers links to the exact view to check.
- The owner reviews the plan and the behaviour. When it looks right, the owner says "prep for
  merge". Claude then rebases, runs a correctness review and a duplication-and-design review, acts
  on the findings, and repeats until both come back clean.
- Only the owner approves. Approval merges the pull request, and the merge deploys.
- Periodically: an architecture review (logged errors, work that was harder than expected, slow
  tests) and an audit of the last two weeks (what worked, what Claude kept retrying, whether the
  rules and permissions need to change).

## Goals

- **One home.** Rules, skills and hooks live in this repo, under version control.
- **New machine:** a short, documented sequence takes a machine from a fresh install to one where
  commits are authored by the bot and every skill and hook is present. Running it again changes
  nothing.
- **New project:** one command gives a repo the files and GitHub settings the workflow needs.
- **General.** Nothing in the repo names a particular person, account or project, so anyone can
  install it with their own names.

## Non-goals

- Claude Code cloud sessions. They don't read the user's `settings.json`, and they're left for
  later.
- The status board. The owner's board is a separate repo with its own plugin. This kit must work
  without it and must not mention it.
- Machine preferences: terminal integration, voice, and recording tools such as
  HypAware. They stay in each machine's own settings, or are listed as extra installs in the
  owner's private config.
- The architecture review and audit skills. They belong here, but they're designed separately,
  after the kit exists.

## Anti-goals

These would make it a failure even if it worked:

- A copy of a rule or skill living anywhere else, in a project repo or on a branch. That is the
  drift this replaces.
- A personal name, account, email or project name in the repo. The test under "Keeping it general"
  enforces this.
- A secret in the repo or the gist: tokens stay where each machine keeps them.
- A setup step that fails quietly. Every step that can't finish, such as a sign-in or an update
  that couldn't reach GitHub, says so.

## Approaches considered

1. **Link files into `~/.claude` from a repo.** Simple, and it covers settings and CLAUDE.md
   directly. But Claude Code rewrites `settings.json` itself, so a linked copy keeps showing changes
   nobody made. The owner also trusts a plugin more than links.
2. **A Claude Code plugin (chosen).** Claude Code installs it and updates it. It can carry skills,
   hooks and agents, and a start hook can load the rules into every session. It can't carry
   CLAUDE.md or settings, so a setup script covers those few items.
3. **A GitHub template repo for new projects.** It is copied once and then drifts, which is the
   problem this replaces.

## Design

### The repo

One public repo is both the plugin and the marketplace that offers it.
Claude Code installs plugins from a marketplace, and here the marketplace lists just this one
plugin, with `"source": "./"`.

```
.claude-plugin/plugin.json        the plugin
.claude-plugin/marketplace.json   the marketplace, listing the plugin at ./
rules.md                          the workflow rules, loaded at every session start
hooks/hooks.json                  hook registrations
hooks/*.sh, hooks/heredoc.pl      the hooks
skills/<name>/SKILL.md            prep-for-merge, drift-review, landed, …
scripts/setup-machine             once per machine
scripts/new-project               once per repo
templates/                        files new-project writes into a repo
config.example                    what the private config holds
test/                             the name check, hook tests
docs/design.md                    this file
```

`plugin.json` sets no `version`, so installs follow the latest commit on main.

### Names come from config

The text says "the owner" and "the bot account" throughout. The owner's private config, a secret
GitHub gist, holds the real values:

- the owner's name and GitHub login;
- the bot's GitHub login;
- the commit author name and email;
- where this machine keeps the bot's token;
- extra plugins and tools to install on a new machine.

`setup-machine` copies the config to `~/.config/claude-stack/config`, which the hooks read. The
session start hook opens the rules with one line that names them, for example: "The owner is Ada
(GitHub `ada`). The bot account is `ada-bot`."

The rules are filled in only through this line, never by placeholders. Claude Code reads skill
files as written, so a placeholder would show up literally in some places and not in others.

### Rules at session start

`rules.md` replaces the user's global CLAUDE.md. A `SessionStart` hook prints it as
`additionalContext`, after the line naming the owner and bot. The hook runs
however a session starts.

Claude Code caps hook text at **10,000 characters**. Beyond that, it saves the text to a file and
shows only a 2,000-character preview. The rules must stay under the cap, and a test checks it.

### Skills

All three skills come over from the current machine, made general:

- **prep-for-merge.** It loses its board steps (the board's own skill says when to post a status).
  Otherwise it stays as it is: rebase, two reviews in parallel, act on findings, the "Reviewed up
  to" comment, at most three rounds.
- **drift-review.** It keeps how a review is run: a fresh reviewer, checked findings, a numbered
  list. What to look for moves to each project's `REVIEW.md`. The skill reads it from there,
  falling back to a short general list when a project has none.
- **landed.** Leave the worktree, sweep merged worktrees, update main, clear the `in-progress`
  label. It includes the sweep script, with the fix for worktrees that have no branch.

The rest of the workflow is text in `rules.md`, not more skills: starting from an issue, notes and
pictures on issues and pull requests, preview links, and asking the owner for review when handing
back. (Builder's call.)

Skills are named with the plugin's prefix (`stack:landed`) and still trigger from their
descriptions. The plugin is called `stack`, not `claude-stack`, because Claude Code reserves plugin
names starting with `claude-`; the repo and the marketplace keep the longer name.

### Hooks

Registered in `hooks/hooks.json`, and referring to their scripts through `${CLAUDE_PLUGIN_ROOT}`:

| Hook | When | Does |
|---|---|---|
| session start | SessionStart | loads the rules; sets the session's environment (below) |
| enforce-worktree | before Bash | blocks creating or switching branches in a primary checkout |
| enforce-pkg-manager | before Bash | blocks the wrong package manager when a lockfile says which |
| enforce-venv | before Bash | rewrites bare `python` and `pip` to the project's environment |
| pre-commit-build-check | before Bash | blocks commit and push while the project fails to build |
| nag-python-shape | after Bash | tells Claude to write scripts to files, after the command has run |
| worktree-install | after EnterWorktree | installs dependencies in a new worktree |

`heredoc.pl` is shared by the Bash hooks, so that text inside a heredoc is never read as a command.

Hooks run on every command, so a broken one gets in the way of everything. Two safeguards:

- **Every hook has tests:** sample hook inputs, and what it must block, allow or rewrite, run in
  CI.
- **Each hook can be switched off** by name in the private config, without uninstalling the plugin.
  A hook that fails on its own error lets the command through and says so, rather than blocking.

### The bot's identity

- **Commits** carry the bot's author name and email in every repo.
- **GitHub** access goes by who owns the repo on GitHub. In repos under the owner's login
  (`OWNER_LOGIN`), Claude is the bot. In any other repo it is the owner, because other people
  sometimes give the owner access personally and the bot can't get in.

The repo decides, not the folder the session started in, so moving between repos can't leave Claude
on the wrong account. The session start hook sets this up by writing to `$CLAUDE_ENV_FILE`, which
Claude Code applies to every later Bash command:

- **The bot is the default.** The hook points `gh` at a settings folder with only the bot signed in.
- **`gh`** has no account setting per repo, so `lib/bin/gh` goes ahead of it on `PATH`. It works out
  the repo from the command (`-R`, `GH_REPO`, a GitHub address, the path in `gh api repos/...`), or
  else from the folder, and switches to the owner for other people's repos and where the folder has
  no remote.
- **Git over HTTPS** signs in to GitHub through the same script. It has to be set separately, because
  the owner's own sign-in runs `gh` by its full path, which skips `PATH`.
- **Git over SSH** uses the owner's key everywhere.

A mistake should fail as the bot, never pass as the owner. So a repo the script can't make out gets
the bot, and so does anything that runs `gh` without the script, such as a login shell (`zsh -l`)
that puts its own folders first on `PATH`. With the bot's token missing, the bot's commands fail.

The script lives in the plugin's folder for that version. If an update deletes that folder, git over
HTTPS fails in sessions that were already open, and `gh` is the bot everywhere, until a new session.

When the bot can't write to one of the owner's repos, a ⚠️ line says so and links to the page that
adds it. `gh` checks only after a command fails. Git checks each time it signs in, because it doesn't
report a later "permission denied" to the sign-in step.

### setup-machine

It assumes Claude Code is installed and the owner is signed in to `gh`. Each step checks before it
acts, so a second run changes nothing:

1. Fetch the config gist and write it to `~/.config/claude-stack/config`. It is the owner's one secret
   gist described as `claude-stack config`, unless an id or URL is given. The id is never in the repo,
   because anyone who has it can read the gist.
2. Check that the bot's token file exists and that GitHub reads it as the bot. If not, say how to
   make one, and stop.
3. Run `gh auth setup-git`, so Claude Code's background updates can reach GitHub.
4. `claude plugin marketplace add <owner>/<repo>`, read from the clone's own `origin`, then install the plugin at user scope, and
   turn on automatic updates. They are off by default for marketplaces not run by Anthropic.
5. Install the config's extra plugins and tools.
6. Merge the permissions list into `~/.claude/settings.json`, adding missing entries and removing
   none. File edits are allowed only under the config's `CODE_FOLDER`, so settings and token files
   elsewhere still ask. Git config may be read without asking but not changed, because it can
   change who git signs in as. If the config sets `HISTORY_DAYS`, write it
   as `cleanupPeriodDays`, so session transcripts outlive Claude Code's 30-day default.
7. Set up the status line, unless the owner already has a different one: install or update
   [ccstatusline](https://www.npmjs.com/package/ccstatusline), copy `statusline.json` to where it
   reads its layout, and turn it on. The layout is a copy rather than a link, so the clone can move
   and the bar doesn't change with the branch. If the two differ, neither is changed, because the
   script can't tell which is newer.
8. Print what it did, and what it couldn't.

Which allowed commands belong in the kit, and which belong to one machine, is sorted while
building.

### new-project

Run inside a repo, local and on GitHub, that the owner owns:

- marks it as a repo Claude works in (`git config claude.bot true`), for the owner's other tools:
  nothing in this kit reads the mark;
- adds the bot as a collaborator;
- creates the issue labels: type, priority and `in-progress`;
- writes a `CODEOWNERS` file naming the owner, and requires a code owner's approval to merge, so the
  bot's approval never counts. Repo admins may merge past the rule, because GitHub never lets the
  owner approve their own pull request; the bot isn't an admin. Turns on auto-merge. Where the repo's plan doesn't allow branch
  rules (private repos on a free plan), it says so;
- adds the "Review freshness" check, which counts commits after the last ``Reviewed up to `sha` ``
  comment. The owner's main project already has one; it comes over as it is, made general;
- writes a starter pre-commit hook that runs the project's own format, typecheck and test commands,
  and points git at it. Like `AGENTS.md`, it belongs to the project from then on: what it checks is
  the project's business, so it isn't a copy that can drift;
- writes a short `AGENTS.md` (with `CLAUDE.md` as `@AGENTS.md`), a starter `REVIEW.md` and a
  `.claude/settings.json`;
- prints the steps it can't do, such as connecting the repo to Cloudflare for preview builds.

It is safe to run on an existing repo: it adds what's missing and leaves alone what's there.

### Keeping it general

A test fails when any file in the repo contains a name from a list kept outside the repo. Its
first entries are the owner's name, the bot's login and the owner's project names. The test reads
the list from the private config, so the list itself never appears in the repo. A pre-push hook in
this repo runs it on every push. CI runs it too, reading the list from an Actions secret, and skips
it with a notice where the secret isn't available (pull requests from forks).

Exempt: the metadata files whose format requires the publisher's name. These are
`marketplace.json`'s `owner`, `plugin.json`'s `author` and `repository`, and the `LICENSE`
copyright line. They name who publishes the kit, not whom it serves. (Builder's call.)

## Moving the current machine over

1. Build the plugin from the current `~/.claude` files, with the names taken out.
2. Install it. Remove the same hooks from `~/.claude/settings.json`, and move
   `~/.claude/CLAUDE.md` and `~/.claude/skills/{landed,drift-review,prep-for-merge}` aside.
3. Check a session in the owner's main project and one in a second repo: the rules load, the hooks block what they
   should, and the bot's commits and posts are the bot's.
4. Delete the old copies: the scripts in other repos, and the copies set aside in step 2.

The status board becomes its own plugin in its own repo, as separate work.

## Left to the builder

- The exact text of `rules.md`, kept under the cap.
- The format of the config file.
- How the hooks find their own files and the config.
- Which permissions go in the kit.

## What Claude Code does, as tested

Checked on Claude Code 2.1.341 with a throwaway plugin loaded through `--plugin-dir`, before
building on it.

- **A start hook can set the session's environment.** Lines like `export X=yes` appended to
  `$CLAUDE_ENV_FILE` reach every later Bash command, and the hook's `additionalContext` reaches
  Claude. So one hook loads the rules and sets the commit author and token.
- **The start hook runs again** after `/compact` (`source: "compact"`), `/clear` (`"clear"`, with a
  new session id) and on resume (`"resume"`), and the variables and rules survive. This was tested
  in non-interactive runs only.
- **One `.claude-plugin/` folder holds both** `plugin.json` and `marketplace.json`, with the plugin
  at `"source": "./"`. `claude plugin validate` passes. Hook commands should quote
  `"${CLAUDE_PLUGIN_ROOT}"`.
- **Plugin names starting with `claude-` are reserved,** so the plugin is `stack` and the
  marketplace keeps `claude-stack`.
- **Automatic updates are a setting, not a command.** They come from `"autoUpdate": true` on the
  marketplace's `extraKnownMarketplaces` entry in `~/.claude/settings.json`, and are off by default
  for marketplaces Anthropic doesn't run. `DISABLE_AUTOUPDATER=1`, `DISABLE_UPDATES=1` or
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` turn them off unless `FORCE_AUTOUPDATE_PLUGINS=1` is
  set.
- **`${CLAUDE_PLUGIN_ROOT}` is filled in inside skill text,** so a skill can name a plugin file by
  path. It is not set in the shell that Bash commands run in.

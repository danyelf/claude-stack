# claude-stack

A Claude Code plugin that carries one person's way of working with Claude to every machine and
project:

- **Working rules**, loaded at the start of every session.
- **Skills:** `stack:prep-for-merge`, `stack:drift-review`, `stack:regret-check` and
  `stack:landed`.
- **Guard hooks** that keep work in worktrees and use the right package manager and Python
  environment.
- **A bot account**: Claude commits as the bot everywhere, and posts as the bot in the owner's repos,
  so the owner can review and approve Claude's pull requests.

The design is in [docs/design.md](docs/design.md).

## What it needs

`git`, `gh`, `jq`, `perl` and Claude Code. Node 24 runs the tests and the new projects' pre-commit
hook.

## Your config

Your names live in a private config, never in this repo. Copy [config.example](config.example),
fill in your own values, and save it as a **secret** GitHub gist with a single file. `setup-machine`
copies it to `~/.config/claude-stack/config`.

The bot account needs a GitHub token, saved in a file on each machine (`BOT_TOKEN_FILE`). The token
itself never goes in the config. The session start hook signs the bot in to a `gh` settings folder of
its own, `~/.config/claude-stack/gh`, which then holds the token too.

In a Claude session, `gh` and git over HTTPS use the bot in every repo under your GitHub login
(`OWNER_LOGIN`), and your own account in every other repo. Add the bot as a collaborator to each of
your repos that Claude works in. Where you haven't, Claude gets a reminder with the link. Git over SSH
always uses your key.

## A new machine

1. Install Claude Code and sign in to `gh` as yourself (`gh auth login`).
2. Save the bot's token in the file your config names.
3. Clone this repo and run `scripts/setup-machine <your gist's id or URL>`.

It checks the token, installs the plugin with automatic updates on, installs your extra plugins and
tools, and adds the kit's allowed commands to `~/.claude/settings.json`, along with rules against
printing the bot's token. Claude may edit files
without asking only under your config's `CODE_FOLDER`, and session transcripts are kept for your
config's `HISTORY_DAYS` instead of Claude Code's 30 days. It is safe to run again, and it never removes
a permission you already have.

## A new project

Inside a repo whose origin is on GitHub, run `scripts/new-project` from your clone of this repo.

- **GitHub:** it marks the repo as one Claude works in (`claude.bot`), invites the bot as a
  collaborator, creates the issue labels, requires a code owner's approval to merge (repo admins may merge their own pull requests
  past it), and turns on auto-merge.
- **Starter files:** it writes `AGENTS.md` (with `CLAUDE.md` pointing at it), `REVIEW.md`,
  `CODEOWNERS`, `.claude/settings.json`, a pre-commit hook, and the review-freshness and auto-merge
  workflows. It never overwrites a file that is already there. Commit the new files yourself.
- **Manual steps:** it ends with the steps it can't do itself, such as connecting the repo to
  Cloudflare for preview builds.

## Switching a hook off

List its name in `DISABLED_HOOKS` in your config, for example
`DISABLED_HOOKS=enforce-venv`. The hooks are `enforce-worktree`, `enforce-pkg-manager`,
`enforce-venv`, `pre-commit-build-check`, `nag-python-shape` and `worktree-install`. A hook that
fails on its own error lets the command through and says so.

## Working on the kit

Run `git config core.hooksPath .githooks` once per clone, so the tests run before every push.
`npm test` runs them. The name check needs `FORBIDDEN_NAMES` set in your config or environment, and
fails if any of those names appears in the repo.

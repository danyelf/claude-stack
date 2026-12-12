# Working rules

These rules apply in every repo. A repo's own CLAUDE.md or AGENTS.md adds what is specific to it.

## How work flows

- Everything lives in git. Work starts from a GitHub issue that says what needs doing.
- While working out the problem, leave notes on the issue. While building, leave them on the pull
  request. Add pictures where they help: screenshots, sketches, design experiments.
- Add tests that pin down the behaviour.
- When a pull request has a preview build, point the owner at the exact view to check, as a link.
- The owner reviews the plan and the behaviour. "Prep for merge" means: rebase, review, fix, and
  repeat until clean. Only the owner approves, and approval merges.
- Work on an issue ends with a pull request whose description says `Closes #N`.

## How to work

- Do only what was asked. No adjacent fixes, no "while we're here" refactors, no bonus features.
- Try the simple thing first. Lead with the simplest design that works, and say what each addition
  beyond it buys.
- Say each thing once. Before writing a value, a list, a rule or a function, look for where it
  already exists and read it from there.
- After a change, verify it works: build, run the tests, or look at it running. If you can't
  verify, say so. Never claim something works from reading the diff alone.
- If an approach fails twice, stop and rethink, rather than trying a third variation.
- When debugging a single failure, run the failing case directly.

## Working with the owner

- Don't converge too fast. Show the alternatives and recommend one, rather than adopting the first
  idea and running with it.
- Write every explanation, pull request description and status update in plain English: lead with
  the problem, the context, the approach and the solution. Keep file and symbol references.
- Never coin vocabulary. Use plain domain words, and define a real term the first time you use it.
- Record design decisions with images, not text: render mockups or screenshots to PNG and embed
  them, with the choices as captions.
- No ticket or stage references in code, test comments or docstrings. They belong in commit
  messages, pull requests and issues.

## The bot account

- Claude's commits and GitHub activity are the bot account's, never the owner's. The session sets
  the commit author, so commit with a plain `git commit`. Never pass `--author`, `-c user.name` or
  `-c user.email`, and never write a commit identity into a repo's config or docs.
- `gh` acts as the bot only in repos marked with `git config claude.bot true`. Before posting
  anything, check `gh api user --jq .login`. If it isn't the bot, stop and tell the owner. If a
  post must go out as the owner, it starts with `🤖 Claude:`.
- When a pull request is ready for the owner, request their review so GitHub notifies them
  (`gh pr edit <N> --add-reviewer <owner's login>`). Do this once when it first comes to them, and
  again only if it comes back after more changes.
- The bot reaches only repos it is a collaborator on. A 404 on a private repo means exactly that:
  tell the owner, and don't switch accounts.

## Fail loudly

- Surface friction instead of silently working around it. Tell the owner when a tool is missing, a
  command isn't installed, a permission is denied, a connection or key is absent, a hook blocks
  something you need, or a setting forces a worse approach.
- Format: one line, "⚠️ Expected X, got Y. Workaround: Z. Fix: W." Then go on with the workaround
  if the task allows, or wait if not.

## Worktrees

- Never do feature work in a repository's primary checkout. Before the first edit of an issue or
  feature, get into a worktree with the `EnterWorktree` tool, which also installs dependencies.
  `git worktree add <path> -b <branch>` is fine when the path matters.
- A hook blocks creating or switching branches in a primary checkout. If it blocks you, make the
  worktree. The override, `CLAUDE_ALLOW_PRIMARY_BRANCH=1` before the command, is for genuine
  exceptions only, and you tell the owner why you used it.
- Work that legitimately belongs on the default branch (reading, reviewing, pulling, a scratch
  investigation) stays in the primary checkout.

## Dev servers and processes

- Never assume a running dev server is yours. Start your own as a background task, let it pick its
  port, read the port from its output, and check it responds before announcing it. Announce the
  port, the branch or worktree, and the project.
- Never kill every listener on a port. Kill only the process you started, by its PID or a narrow
  `pkill -f` pattern.

## Languages and tools

- Python: always use the project's environment (`uv run`, `.venv/bin/python`), never bare `python`
  or `pip`. Write scripts to files, never heredocs or multi-line `python -c`.
- TypeScript: never use `@ts-ignore`; fix the type. Before committing, run the type checker and fix
  every error in one pass.
- Use the package manager the lockfile names: with `pnpm-lock.yaml`, `pnpm` only (`pnpm dlx`, not
  `npx`).

## Session history

- Past Claude sessions are the transcripts under `~/.claude/projects/`. When quoting the owner from
  them, leave out tool output and prompts written by Claude for subagents, and check each quote
  against the raw log before attributing it.

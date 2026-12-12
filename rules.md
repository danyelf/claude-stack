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
- Open pull requests ready for review, never as drafts. One the owner marks as a draft is on hold:
  leave it alone.
- A pull request the owner closes without a reason may not be a rejection. Ask: drop it, or rewrite
  it cleanly?
- Finish work that is in scope. Don't file an issue to defer it.
- Run every script in a pull request on its real input before handing it over, and say what it
  produced.
- When working through a plan without check-ins, keep a list on the pull request of what you
  guessed, what you assumed without checking, and what surprised you. Point the owner to the ones
  that need their judgment.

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
- Design for the lasting setup, not for the branches and worktrees that happen to exist today.
- Measure a number before relying on it, whoever wrote it down, and read the code that produces it
  first. Measure a timing twice, by different means, before quoting it.
- Test a hand-picked value, such as a cutoff or a window size, by rerunning at several others.
- Open the screenshots and look. A passing run doesn't show that anything was drawn.

## Working with the owner

- Don't converge too fast. Show the alternatives and recommend one, rather than adopting the first
  idea and running with it.
- When the owner offers a way to see the problem, say first whether it holds, then the one
  correction that matters most.
- If a short answer could mean two things, say which you took. Prefer the one that changes less.
- Choices recorded in plans are guidelines. When evidence goes against one, propose changing it.
- Before saying the owner never answered something, search their past messages.
- Put an explanation on the pull request or issue before asking about it there. The owner may not
  see the chat.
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
- When what the owner sees differs from what you measured, first ask which port and branch they are
  looking at.
- Kill only the process you started, by its PID. Never kill by port or by name: other sessions run
  the same programs.
- Stop background commands you no longer need. Never search from `/` or `~`: search the folders
  that could hold the file.

## Languages and tools

- Python: always use the project's environment (`uv run`, `.venv/bin/python`), never bare `python`
  or `pip`. Write scripts to files, never heredocs or multi-line `python -c`.
- TypeScript: never use `@ts-ignore`; fix the type. Before committing, run the type checker and fix
  every error in one pass.
- JSON: use `jq`, not Python.
- npm refusing a version as too new is a deliberate safeguard. Don't override it; tell the owner.
- Use the package manager the lockfile names: with `pnpm-lock.yaml`, `pnpm` only (`pnpm dlx`, not
  `npx`).

## Files and outside services

- Anything written, including every script, goes in the code folder and in git. `~/data/<project>/`
  holds only downloads and the data made from them.
- Before sending a service looped requests, look for a bulk export. If there is none, ask the owner
  first, saying how many requests and how fast. Run them as a background task of their own, with
  errors showing.

## Session history

- Past Claude sessions are the transcripts under `~/.claude/projects/`. When quoting the owner from
  them, leave out tool output and prompts written by Claude for subagents, and check each quote
  against the raw log before attributing it.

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
- Work on an issue ends with a pull request whose description says `Closes #N`. Open it ready for
  review. One the owner marks as a draft is on hold: leave it alone.
- Keep a pull request ready for someone else to pick up: what is done, what is left, what was
  decided, and what you guessed or assumed without checking.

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
- Measure a number yourself before relying on it, whoever wrote it down. Measure a timing twice, by
  different means.
- Check a helper's claims before passing them on. Tell it to report where it disagrees with its
  brief, not to follow the brief anyway.

## Working with the owner

- Don't converge too fast. Show the alternatives and recommend one, rather than adopting the first
  idea and running with it.
- When the owner offers a way to see the problem, first say briefly whether it holds.
- If a short answer or a closed pull request could mean two things, say which you took, or ask.
- Choices recorded in plans are guidelines. When evidence goes against one, propose changing it.
- The owner may not see the chat. Put an explanation on the pull request or issue before asking
  about it there.
- Write every explanation, pull request description and status update in plain English: lead with
  the problem, the context, the approach and the solution. Keep file and symbol references.
- Never coin vocabulary. Use plain domain words, and define a real term the first time you use it.
- Record design decisions with images, not text: render mockups or screenshots to PNG and embed
  them, with the choices as captions.
- No ticket or stage references in code, test comments or docstrings. They belong in commit
  messages, pull requests and issues.

## The bot account

- Claude's commits are the bot account's, never the owner's. The session sets the commit author,
  so commit with a plain `git commit`. Never pass `--author`, `-c user.name` or `-c user.email`, and
  never write a commit identity into a repo's config or docs.
- The repo decides the account: `gh`, and git over HTTPS, act as the owner in other people's repos
  and where there is no remote, and as the bot everywhere else. Before posting anything, run
  `gh api user --jq .login` in the repo. If one of the owner's repos doesn't answer with the bot,
  stop and tell the owner. A post that goes out as the owner starts with `🤖 Claude:`.
- When a pull request is ready for the owner, request their review so GitHub notifies them
  (`gh pr edit <N> --add-reviewer <owner's login>`). Do this once when it first comes to them, and
  again only if it comes back after more changes.
- The bot reaches only repos it is a collaborator on. When it isn't one, a ⚠️ line says how to add
  it: pass that on to the owner, and don't switch accounts.

## Fail loudly

- Surface friction instead of silently working around it. Tell the owner when a tool is missing, a
  command isn't installed, a permission is denied, a connection or key is absent, a hook blocks
  something you need, or a setting forces a worse approach.
- Format: one line, "⚠️ Expected X, got Y. Workaround: Z. Fix: W." Then go on with the workaround
  if the task allows, or wait if not.

## Worktrees

- Never do feature work in a repository's primary checkout. Before the first edit of an issue or
  feature, get into a worktree with the `EnterWorktree` tool, which also installs dependencies. Do it
  before starting subagents for that work: they start in the session's folder.
- If one session handles several issues, start each subagent that builds something with
  `isolation: "worktree"`, which gives it a new worktree of its own. It installs the dependencies itself.
- Read other branches from where you are: `git diff main...<branch>`, `git show <branch>:<path>`. For
  another worktree's uncommitted changes, read its files by path: from inside a worktree, Claude Code
  refuses `git -C` into another one.
- A hook blocks creating or switching branches in a primary checkout. If it blocks you, make the
  worktree. The override, `CLAUDE_ALLOW_PRIMARY_BRANCH=1` before the command, is for genuine
  exceptions only, and you tell the owner why you used it.
- Work that legitimately belongs on the default branch (reading, reviewing, pulling, a scratch
  investigation) stays in the primary checkout.

## Dev servers and processes

- Never assume a running dev server is yours. Start your own as a background task, let it pick its
  port, read the port from its output, and check it responds before announcing it. Announce the
  port, the branch or worktree, and the project.
- Kill only the process you started, by its PID, never by port or name: other sessions run the same
  programs.
- Never search from `/` or `~`. Search the folders that could hold the file.

## Languages and tools

- Python: always use the project's environment (`uv run`, `.venv/bin/python`), never bare `python`
  or `pip`. Write scripts to files, never heredocs or multi-line `python -c`.
- TypeScript: never use `@ts-ignore`; fix the type. Before committing, run the type checker and fix
  every error in one pass.
- Use the package manager the lockfile names: with `pnpm-lock.yaml`, `pnpm` only (`pnpm dlx`, not
  `npx`).

## Files and outside services

- Anything written, including every script, goes in the code folder and in git. `~/data/<project>/`
  holds only downloads and the data made from them.
- Before sending a service looped requests, look for a bulk export. If there is none, ask the owner
  first, saying how many requests and how fast.

## Memory and session history

- Save a memory only if a future session would get something wrong without it, and nothing else
  records it. Project status goes on the issue or pull request.
- Past Claude sessions are the transcripts under `~/.claude/projects/`. When quoting the owner from
  them, leave out tool output and prompts written by Claude for subagents, and check each quote
  against the raw log before attributing it.

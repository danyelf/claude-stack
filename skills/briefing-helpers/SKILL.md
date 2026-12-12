---
name: briefing-helpers
description: Use before starting or resuming a subagent that will write code, review a change, or push or post to GitHub.
---

# Briefing helpers

A helper knows only what its brief says.

## Dividing the work

- Any helper can pick up a pull request midstream, but only one works on it at a time. Keep what the
  next one needs on the pull request: what is done, what is left and what was decided. Brief the
  new one to read that and the branch first.
- Give a helper its whole task at the start. If the task changes, wait for it to finish, or stop it
  and brief again: a message sent while it works can arrive too late.
- Each helper's slice must build by itself, or it can't be committed. Don't give one helper an
  interface and another the code that has to match it.

## In every brief that changes code

- **Worktree:** `git worktree add .claude/worktrees/<branch> -b <branch> origin/main`, then work by
  absolute path. Never `EnterWorktree`, which moves the parent session too.
- **Servers:** record the PID of what you start, and stop only that.
- **GitHub:** if the bot's token fails, stop and report. Never unset it or use the owner's login.
- **Claims:** give the numbers and files you measured yourself. Add: "if your reading disagrees,
  skip it and report; don't change the code to match me."

A resumed helper starts in your current folder, not in its first worktree. Name the branch and the
worktree again.

## In every review brief

Don't say that the existing style is deliberate: reviewers then defend it. Ask them to cut by default
and argue for what stays.

## Getting the report back

- Ask for a final message under 300 words. Longer findings come by `SendMessage`, in parts: a long
  final message can be cut off, and helpers can't write report files.
- If a report arrives cut off, ask the helper for the rest.
- "Not verified" in a report is yours to check before passing the work on.

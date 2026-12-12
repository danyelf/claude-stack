---
name: drift-review
description: Use when the owner asks for a naive review, a second pair of eyes, or a check for duplication, redundancy, drift, or doing the same thing two ways — on a pull request, a branch or the current change.
---

# Drift review

This review is not about correctness. It assumes the change works. What it looks for is a codebase
that says the same thing in two places and lets them drift apart.

"Naive" means a fresh subagent that has not seen this conversation, the pull request description or
the project's design docs and plans. Those are the author's account, and the reviewer should form
its own.

## What to look for

The list lives in the project's `REVIEW.md`, at the repo root. A project without one uses the
general list in `${CLAUDE_PLUGIN_ROOT}/templates/REVIEW.md`. Give the reviewer the list's full path,
with the plugin root filled in: a subagent can't resolve it.

## Dispatch

The target is what the owner names: a pull request number, a branch, or else the current branch
against `origin/main`. Send one `general-purpose` subagent in the background with this brief,
filled in:

> Review <target> in the repo at <path>. Read the diff (`gh pr diff N` or
> `git diff origin/main...HEAD`), skipping lockfiles and the project's design docs and plans. Read
> whole files at the change's head (`git fetch origin pull/N/head`, then
> `git show FETCH_HEAD:<path>`). Do not read the pull request description. Change nothing, commit
> nothing, post nothing.
>
> Assume the code works. Look for what <the list's path> lists, in its order.
>
> Report a correctness bug only if you trip over one. Verify every finding before reporting it and
> cite `path:line`. Reply with a numbered list, most important first, one or two sentences each,
> ending with the fix you would make.

## Bringing it back

Open each cited line before acting on it: reviewers misread, and the code may have moved. Drop what
does not hold up, and correct what only partly does. Then act on the findings and post the review on
the pull request as the `prep-for-merge` skill says: fix what follows the repo's rules without
asking the owner, and ask the owner only about what is theirs. Fixes to a merged pull request go on
a new branch from main.

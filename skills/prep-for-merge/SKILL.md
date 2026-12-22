---
name: prep-for-merge
description: Use when the owner says a pull request looks good and asks to prep it for merge ("413 looks great, prep for merge"), or asks for a review of a PR whose behaviour they have already checked.
---

# Prep for merge

The owner has checked that the pull request does what they wanted. What is left is theirs to skip:
review it, simplify and clean it, act on the review, bring it up to date with main, and make sure it
still works. Do all of it without them, and come back only when it is ready or when a decision is
genuinely theirs.

One agent owns the pull request through all of this, briefed once with the whole scope. If the lead
dispatches it, the brief is this skill plus the PR number; nothing gets added while it works.

## The loop

1. **Bring it up to date.** In the PR's worktree, `git fetch origin && git rebase origin/main`,
   resolve conflicts, `git push --force-with-lease`.
2. **Regret check**, when any of these holds: the owner sent the pull request back three or more
   times, it replaces one that was closed, or it adds a new app, page or package. Follow the
   `regret-check` skill. On **redo**, stop and put it to the owner. On **tidy first**, fix those
   regrets under the rules below, then go on.
3. **Review.** Two reviews of the whole branch against `origin/main`:
   - a fresh reviewer, dispatched by the `drift-review` skill's brief;
   - a correctness review (`/code-review`, or a second fresh agent asked for bugs only).

   Run them in parallel and wait for both.
4. **Check every finding** by opening the cited lines. Drop what does not hold up; correct what only
   partly does.
5. **Act on findings** by the rules below.
6. **Verify.** The type checker and the project's tests; the browser or end-to-end suites the change
   can break, as the project's AGENTS.md or CLAUDE.md asks (one at a time, waiting in the
   foreground); fresh screenshots in the PR if the interface changed.
7. **Push and post the review** on the PR (format below), naming the commit the reviewers read, with
   what became of each finding.
8. **Review the fixes.** Mechanical ones: read the fix commits yourself and post a second comment
   naming the new head. More than mechanical: back to step 3, reviewing only the fix commits. Stop
   after three rounds, whatever is left: if reviews keep finding things, the design is the problem,
   and that is the owner's to hear.
9. **Report** to the owner in chat, in a few lines: ready to merge, or the questions that are theirs
   (at most three, each with your recommendation).

## Acting on findings

Fix without asking whatever brings the code closer to the repo's own rules (AGENTS.md, CLAUDE.md,
REVIEW.md): one source of truth, nothing written twice, the simplest design, shared code that knows
no particular text, tests that check behaviour, plain and short prose, dead code gone. The owner
does not want to approve these one by one.

Ask the owner only when a fix would:

- change what a user of the project sees or does;
- change the scope they agreed, or touch code outside the PR's purpose;
- choose between designs they have not chosen between;
- go against something they said.

Decline a finding, and say why in the review comment, when it would make the code longer or more
indirect for no reader's benefit.

## The review comment

One comment per round. Its first line is exactly:

```
Reviewed up to `<short sha, as GitHub shows it: 7 characters>`
```

That line is what the review-freshness check reads (`new-project` adds it to a repo); it counts the
commits after it. Then one line
per finding: what it was, and what became of it (fixed in `<short sha>`, declined because ..., or
asked of the owner). Nothing in it reads as an approval: merging is the owner's call.

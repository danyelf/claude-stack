---
name: regret-check
description: Use when the owner asks whether a pull request's code is worth keeping, needs a cleanup, should be reimplemented or generalizes, or what they will regret later ("anything I'm going to regret?", "are we happy with this code?"), and when prep-for-merge calls for it.
---

# Regret check

The bug review and the drift review take the design as given. This one asks whether the owner will
be glad to own this code in three months. They have seen what the change does, not how it is built,
so write for someone who hasn't read the diff.

## Look at

1. **What main gained while the branch was open.** If main is already merged in, that is main's side
   of the merge commits. Does something there now do the same job as part of this branch? For a
   branch built on another branch, look at that one too.
2. **What the owner kept sending back:** their notes on the pull request and the issue. Two or more
   about the same part count as a sign against its design.
3. **Borrowed parts.** For each existing part the branch builds on, list every setting, format key,
   special case and changed behavior added to it for this feature alone.
4. **Shared code the branch changed.** Who else uses it, and is it harder to change now?
5. **What earlier rounds left behind:** code, settings, data fields and docs for a version the
   owner has since changed.
6. **What breaks next:** hardcoded values, hand-kept lists, links or ids that shift when data is
   regenerated. List the open issues, read the ones about this feature, and say which of them this
   code makes hard.

Open the code behind each point before writing it down.

## Decide

- **Redo** when one borrowed part has a list of three or more from step 3 and the owner's notes, or
  the open issues, keep asking that part for things it was not made for. Judge each part on its
  own. The feature needs its own version of that part; the rest of the branch can stay, so the
  heading names the piece to redo. Working code, a small diff and requests already met don't change
  this verdict.
- **Tidy first** when the design holds and a regret would cost readers or the owner something soon
  after the merge.
- **Keep** otherwise, however many small regrets there are.

## Write

One comment on the pull request:

- **Heading:** `## Regret check: keep`, `tidy first` or `redo`, then one sentence saying why.
- **Regrets**, most serious first, at most five. Each says what it is and where (`path`), what will
  set it off, and what to do: fix before merging, file an issue, or live with it.
- **What main gained:** what overlaps with this branch, or "nothing that overlaps".
- **Shared code changed:** one line for each package or app, and who else it affects.
- For **redo** only: what to carry over, and the design to start from.

Then tell the owner the verdict and the first regret in chat, with any bug you came across: bugs
don't go in this comment. File issues only when they say so.

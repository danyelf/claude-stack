# What a review looks for

The drift review reads this list. It assumes the change works, and looks for these, in this order.
Edit the list to fit this project.

1. The same thing done in two places, or two ways: logic, lists, strings, types. Anything that can
   drift out of step with a twin.
2. A value written out where one named constant or one source of truth should be read.
3. Anything computed twice.
4. Cleverness, indirection or machinery the change does not need; dead code.
5. Code in the wrong place: each part of the project keeps to what it is for.
6. Prose in comments, docs and messages: cut by default, and argue for what stays.

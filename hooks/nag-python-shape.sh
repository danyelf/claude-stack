#!/bin/bash
# nag-python-shape.sh — PostToolUse hook for Bash
#
# Companion to enforce-venv.sh. That hook rewrites and never blocks; this one delivers
# the "write it to a file" correction AFTER the command has already run, so the model
# is told without the command being stopped and without the human being prompted.
#
# The point of doing it here rather than in PreToolUse: a false positive costs a
# sentence of unnecessary advice, not a blocked command. Nothing is ever lost.

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
[ -z "$COMMAND" ] && exit 0

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
HEREDOC="$HOOK_DIR/heredoc.pl"
[ -f "$HEREDOC" ] || exit 0

CMD_ONLY=$(printf '%s\n' "$COMMAND" | perl "$HEREDOC" strip)
echo "$CMD_ONLY" | grep -qE '\bpython3?\b' || exit 0

# python must be in command position, not an argument to grep/echo/etc. The leading
# [^ |&;]* allows a path prefix, so `.venv/bin/python -c` is judged on its shape too —
# naming the right interpreter does not excuse a five-line snippet.
echo "$CMD_ONLY" | grep -qE '(^|&&|\|\||\||;|\$\(|`)\s*[^ |&;]*python3?\b' || exit 0

# NAG goes to the model (additionalContext); SEEN goes to the terminal (systemMessage).
# Both, deliberately: the model needs the instruction, and the user needs to see that the
# rule is being caught and is not quietly recurring. Keep SEEN to one scannable line.
NAG=""
SEEN=""
if echo "$CMD_ONLY" | grep -qE 'python3?(\s+-)?\s*<<'; then
    NAG="That used a python heredoc. Write the script to a file (one Write call) and run the file instead — heredocs mangle under the shell and never show up in a traceback."
    SEEN="⚠️ python heredoc caught — model told to write it to a file."
else
    # Count the lines of the -c argument itself, not of the whole shell command, so a
    # single-line `python -c` inside a long && chain is not mistaken for a multiline one.
    SNIPPET_LINES=$(printf '%s\n' "$CMD_ONLY" | perl -0777 -ne '
        my $n = 0;
        while (/python3?\s+(?:-\w+\s+)*-c\s+(["\x27])(.*?)\1/gs) {
            my $c = ($2 =~ tr/\n//) + 1;
            $n = $c if $c > $n;
        }
        print $n;
    ')
    if [ -n "$SNIPPET_LINES" ] && [ "$SNIPPET_LINES" -gt 3 ]; then
        NAG="That 'python -c' was $SNIPPET_LINES lines long. Write it to a file (one Write call) and run the file — easier to debug, and it won't get mangled. If it was inspecting JSON, jq is usually the better tool."
        SEEN="⚠️ ${SNIPPET_LINES}-line 'python -c' caught — model told to write it to a file."
    fi
fi

[ -z "$NAG" ] && exit 0

jq -n --arg c "$NAG" --arg s "$SEEN" '{
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: $c
  },
  systemMessage: $s
}'
exit 0

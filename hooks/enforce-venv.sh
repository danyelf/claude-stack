#!/bin/bash
# enforce-venv.sh — PreToolUse hook for Bash
# Rewrites bare python/pip to the environment this project actually uses. Never blocks,
# never prompts. Complaints about command SHAPE (heredocs, multiline `python -c`) belong
# to nag-python-shape.sh, the PostToolUse companion: a PreToolUse "allow" reason is only
# ever read by the human, so scolding from here reaches the wrong audience.
#
# Two rules keep the rewrite honest:
#   1. Text inside a heredoc is file content, not a command, so it is never touched.
#   2. If no environment can be found, nothing is rewritten — pointing a command at a
#      toolchain the project does not use is worse than leaving it alone.

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
CWD=$(echo "$INPUT" | jq -r '.cwd // empty')

[ -z "$COMMAND" ] && exit 0
[ -z "$CWD" ] && exit 0

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
HEREDOC="$HOOK_DIR/heredoc.pl"

if [ ! -f "$HEREDOC" ]; then
    echo "enforce-venv.sh: missing $HEREDOC — passing command through unchanged" >&2
    exit 0
fi

# Everything below inspects the command lines only. A file being written through a
# heredoc may legitimately talk about pip and python in its own prose.
CMD_ONLY=$(printf '%s\n' "$COMMAND" | perl "$HEREDOC" strip)

# Quick exit: do the command lines mention python/pip at all?
echo "$CMD_ONLY" | grep -qE '\b(python3?|pip3?)\b' || exit 0

# Allow: creating a venv (can't use one that doesn't exist yet)
echo "$CMD_ONLY" | grep -qE '\bpython3?\s+-m\s+venv\b' && exit 0

# Allow: venv activation in the command chain
echo "$CMD_ONLY" | grep -qE '(source|\.)\s+[^ ]*venv/bin/activate' && exit 0

# Allow: using venv bin path directly
echo "$CMD_ONLY" | grep -qE '[^ ]*venv/bin/(python3?|pip3?)' && exit 0

# Allow: using uv run / uv pip / poetry run / pipenv run
echo "$CMD_ONLY" | grep -qE '\b(uv run|uv pip|poetry run|pipenv run)\b' && exit 0

# Check if python/pip is in command position (not just as an argument to grep, echo, etc.)
echo "$CMD_ONLY" | grep -qE '(^|&&|\|\||\||;|\$\(|`)\s*(python3?|pip3?)\b' || exit 0

# --- Find the environment this project actually uses ---
#
# Walk up from the working directory: a session started in a subdirectory should
# still find the venv at the project root. Stop at the repository boundary so an
# unrelated venv further up the tree is never borrowed, and never reach $HOME.

VENV_PATH=""
UV_PROJECT=false
PY_PROJECT=false   # does anything here declare Python dependencies at all?
SEARCH="$CWD"

while : ; do
    if [ -z "$VENV_PATH" ]; then
        if [ -d "$SEARCH/.venv" ]; then
            VENV_PATH="$SEARCH/.venv"
        elif [ -d "$SEARCH/venv" ]; then
            VENV_PATH="$SEARCH/venv"
        fi
    fi

    if [ "$UV_PROJECT" = false ]; then
        if [ -f "$SEARCH/uv.lock" ]; then
            UV_PROJECT=true
        elif [ -f "$SEARCH/pyproject.toml" ]; then
            grep -qE '^\[tool\.uv\]' "$SEARCH/pyproject.toml" 2>/dev/null && UV_PROJECT=true
        fi
    fi

    if [ "$PY_PROJECT" = false ]; then
        for marker in pyproject.toml requirements.txt setup.py setup.cfg Pipfile uv.lock; do
            [ -f "$SEARCH/$marker" ] && PY_PROJECT=true && break
        done
    fi

    [ -n "$VENV_PATH" ] && break
    [ -e "$SEARCH/.git" ] && break

    PARENT=$(dirname "$SEARCH")
    [ "$PARENT" = "$SEARCH" ] && break
    [ "$PARENT" = "/" ] && break
    [ -n "$HOME" ] && [ "$PARENT" = "$HOME" ] && break
    SEARCH="$PARENT"
done

# --- Decide what to rewrite to, if anything ---

if [ -n "$VENV_PATH" ]; then
    # Keep the tidy relative form when the venv is right here; spell it out when
    # it was found further up, since the command runs from the working directory.
    if [ "$(dirname "$VENV_PATH")" = "$CWD" ]; then
        PREFIX="$(basename "$VENV_PATH")"
    else
        PREFIX="$VENV_PATH"
    fi
    PY_REPL="$PREFIX/bin/python"
    PIP_REPL="$PREFIX/bin/pip"
    REASON="Rewrote bare python/pip to $PREFIX/bin/"
elif [ "$UV_PROJECT" = true ]; then
    PY_REPL="uv run python"
    PIP_REPL="uv pip"
    REASON="Rewrote bare python/pip to uv (uv.lock or [tool.uv] found)"
else
    # Nothing to point at. Two different situations hide here, and only one is worth
    # saying out loud:
    #
    #   - A Python project whose venv is missing or unactivated. Worth a warning: there
    #     IS an environment this should be running in, and it isn't.
    #   - A repo that simply isn't a Python project (no pyproject, requirements, setup,
    #     Pipfile or uv.lock anywhere up to the repo root). A one-off stdlib script here
    #     breaks no rule, and "create a virtualenv" is advice for a problem that doesn't
    #     exist. Warning every time would just be a line that can never be acted on.
    if [ "$PY_PROJECT" = false ]; then
        exit 0
    fi

    # Guessing a toolchain here is how instructions end up aimed at a tool the project
    # has never used — say so instead.
    WARN="⚠️ Bare python/pip, but no venv was found at or above $CWD and nothing marks this as a uv project. Command left unchanged — create or activate a virtualenv if it fails."
    jq -n --arg reason "$WARN" '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: $reason
      },
      systemMessage: $reason
    }'
    exit 0
fi

# --- Rewrite, skipping anything inside a heredoc ---

REWRITTEN=$(printf '%s\n' "$COMMAND" | perl "$HEREDOC" mark \
    | PY_REPL="$PY_REPL" PIP_REPL="$PIP_REPL" perl -pe '
        if (s/^C://) {
            s{((?:^|&&|\|\||\||;|\$\(|`)\s*)python3?\b}{$1 . $ENV{PY_REPL}}ge;
            s{((?:^|&&|\|\||\||;|\$\(|`)\s*)pip3?\b}{$1 . $ENV{PIP_REPL}}ge;
        } else {
            s/^H://;
        }
    ')

# Nothing to rewrite: stay silent. Shape complaints are nag-python-shape.sh's job.
[ "$COMMAND" = "$REWRITTEN" ] && exit 0

UPDATED_INPUT=$(echo "$INPUT" | jq -c --arg cmd "$REWRITTEN" '.tool_input | .command = $cmd')
jq -n --argjson u "$UPDATED_INPUT" --arg reason "$REASON" '{
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "allow",
    permissionDecisionReason: $reason,
    updatedInput: $u
  },
  systemMessage: $reason
}'
exit 0

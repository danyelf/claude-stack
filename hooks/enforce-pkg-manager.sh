#!/bin/bash
# enforce-pkg-manager.sh — PreToolUse hook for Bash
# Blocks using the wrong package manager when a lockfile exists.
#
# Only actual commands are checked. A file written through a heredoc may mention
# "npm install" in its own documentation without that being a command to run.

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
CWD=$(echo "$INPUT" | jq -r '.cwd // empty')

[ -z "$COMMAND" ] && exit 0
[ -z "$CWD" ] && exit 0

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
HEREDOC="$HOOK_DIR/heredoc.pl"

if [ ! -f "$HEREDOC" ]; then
    echo "enforce-pkg-manager.sh: missing $HEREDOC — passing command through unchanged" >&2
    exit 0
fi

CMD_ONLY=$(printf '%s\n' "$COMMAND" | perl "$HEREDOC" strip)

# Detect the project's package manager from lockfile
PKG_MGR=""
LOCKFILE=""
if [ -f "$CWD/pnpm-lock.yaml" ]; then
    PKG_MGR="pnpm"; LOCKFILE="pnpm-lock.yaml"
elif [ -f "$CWD/yarn.lock" ]; then
    PKG_MGR="yarn"; LOCKFILE="yarn.lock"
elif [ -f "$CWD/bun.lockb" ] || [ -f "$CWD/bun.lock" ]; then
    PKG_MGR="bun"; LOCKFILE="bun.lock"
elif [ -f "$CWD/package-lock.json" ]; then
    PKG_MGR="npm"; LOCKFILE="package-lock.json"
fi

[ -z "$PKG_MGR" ] && exit 0

# Package management subcommands that should use the correct manager
SUBCMDS="install|i|add|remove|rm|uninstall|run|start|test|build|ci|exec|dlx|create"

# Check each wrong package manager
for WRONG in npm yarn pnpm bun; do
    [ "$WRONG" = "$PKG_MGR" ] && continue
    if echo "$CMD_ONLY" | grep -qE "(^|&&|\|\||\||;|\$\(|\`)\s*${WRONG}\s+($SUBCMDS)\b"; then
        echo "BLOCKED: This project uses $PKG_MGR ($LOCKFILE exists). Use '$PKG_MGR' instead of '$WRONG'." >&2
        exit 2
    fi
done

# Also block npx when project doesn't use npm
if [ "$PKG_MGR" != "npm" ]; then
    if echo "$CMD_ONLY" | grep -qE '(^|&&|\|\||\||;|\$\(|`)\s*npx\s'; then
        case "$PKG_MGR" in
            pnpm) ALT="pnpm dlx" ;;
            yarn) ALT="yarn dlx" ;;
            bun) ALT="bunx" ;;
        esac
        echo "BLOCKED: This project uses $PKG_MGR ($LOCKFILE exists). Use '$ALT' instead of 'npx'." >&2
        exit 2
    fi
fi

exit 0

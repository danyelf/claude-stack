#!/bin/bash
# worktree-install.sh — PostToolUse hook for EnterWorktree
# Auto-installs dependencies when a worktree is created.

INPUT=$(cat)
CWD=$(echo "$INPUT" | jq -r '.cwd // empty')

[ -z "$CWD" ] && exit 0

# Only act if there's a package.json but no node_modules
[ -f "$CWD/package.json" ] || exit 0
[ -d "$CWD/node_modules" ] && exit 0

# Detect package manager and install
cd "$CWD" || exit 0

if [ -f "pnpm-lock.yaml" ]; then
    echo "Worktree: installing dependencies with pnpm..." >&2
    pnpm install 2>&1
elif [ -f "yarn.lock" ]; then
    echo "Worktree: installing dependencies with yarn..." >&2
    yarn install 2>&1
elif [ -f "bun.lockb" ] || [ -f "bun.lock" ]; then
    echo "Worktree: installing dependencies with bun..." >&2
    bun install 2>&1
else
    echo "Worktree: installing dependencies with npm..." >&2
    npm install 2>&1
fi

exit 0

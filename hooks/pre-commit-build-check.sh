#!/bin/bash
# pre-commit-build-check.sh — PreToolUse hook for Bash
# Blocks git commit/push when the project has build errors.
# Auto-detects project type (TypeScript, Rust, etc.)
# For custom checks, create an executable .claude/build-check in your project.

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
CWD=$(echo "$INPUT" | jq -r '.cwd // empty')

[ -z "$COMMAND" ] && exit 0
[ -z "$CWD" ] && exit 0

# Only intercept git commit and git push
echo "$COMMAND" | grep -qE '(^|&&|\|\||\||;)\s*git\s+(-C\s+("[^"]+"|'"'"'[^'"'"']+'"'"'|[^ ;&|]+)\s+)*(commit|push)\b' || exit 0

# --- Find the repository the commit lands in ---
# The session's cwd is not always where the command runs: a command that
# starts with `cd <dir> &&`, or uses `git -C <dir>`, commits in <dir>. Check
# the top of that repository, not the session's.
TARGET="$CWD"
GIT_C=$(echo "$COMMAND" | grep -oE 'git\s+-C\s+("[^"]+"|'"'"'[^'"'"']+'"'"'|[^ ;&|]+)' | tail -1 | sed -E 's/^git[[:space:]]+-C[[:space:]]+//')
CD_DIR=$(echo "$COMMAND" | grep -oE '(^|&&|;)\s*cd\s+("[^"]+"|'"'"'[^'"'"']+'"'"'|[^ ;&|]+)' | tail -1 | sed -E 's/^(&&|;)?[[:space:]]*cd[[:space:]]+//')
for DIR in "$GIT_C" "$CD_DIR"; do
    [ -z "$DIR" ] && continue
    DIR="${DIR%\"}"; DIR="${DIR#\"}"; DIR="${DIR%\'}"; DIR="${DIR#\'}"
    DIR=$(eval echo "$DIR")  # expand ~ and $HOME
    case "$DIR" in /*) ;; *) DIR="$CWD/$DIR" ;; esac
    if [ -d "$DIR" ]; then TARGET="$DIR"; break; fi
done
TOP=$(git -C "$TARGET" rev-parse --show-toplevel 2>/dev/null)
[ -n "$TOP" ] && CWD="$TOP"

# A repository with its own git pre-commit hook already checks its commits;
# running a typecheck here as well doubles the wait.
HOOK=$(cd "$CWD" && git rev-parse --git-path hooks/pre-commit 2>/dev/null)
case "$HOOK" in /*) ;; ?*) HOOK="$CWD/$HOOK" ;; esac
[ -n "$HOOK" ] && [ -x "$HOOK" ] && exit 0

# --- Determine build check command ---

BUILD_CMD=""

# 1. Custom per-project check script
if [ -x "$CWD/.claude/build-check" ]; then
    BUILD_CMD="$CWD/.claude/build-check"

# 2. TypeScript project
elif [ -f "$CWD/tsconfig.json" ] && [ -f "$CWD/package.json" ]; then
    # Detect package manager
    PKG_RUN="npm run"
    PKG_EXEC="npx"
    if [ -f "$CWD/pnpm-lock.yaml" ]; then
        PKG_RUN="pnpm run"
        PKG_EXEC="pnpm exec"
    elif [ -f "$CWD/yarn.lock" ]; then
        PKG_RUN="yarn run"
        PKG_EXEC="yarn"
    elif [ -f "$CWD/bun.lockb" ] || [ -f "$CWD/bun.lock" ]; then
        PKG_RUN="bun run"
        PKG_EXEC="bunx"
    fi

    # Prefer a dedicated typecheck script if it exists
    if jq -e '.scripts.typecheck' "$CWD/package.json" > /dev/null 2>&1; then
        BUILD_CMD="$PKG_RUN typecheck"
    elif jq -e '.scripts["type-check"]' "$CWD/package.json" > /dev/null 2>&1; then
        BUILD_CMD="$PKG_RUN type-check"
    else
        BUILD_CMD="$PKG_EXEC tsc --noEmit"
    fi

# 3. Rust project
elif [ -f "$CWD/Cargo.toml" ]; then
    BUILD_CMD="cargo check"
fi

# No build check available → allow
[ -z "$BUILD_CMD" ] && exit 0

# --- Run build check ---

cd "$CWD" || exit 0
BUILD_OUTPUT=$(eval "$BUILD_CMD" 2>&1)
BUILD_EXIT=$?

if [ "$BUILD_EXIT" -ne 0 ]; then
    echo "BLOCKED: Build check failed — fix errors before committing/pushing." >&2
    echo "Check: $BUILD_CMD (exit $BUILD_EXIT)" >&2
    echo "" >&2
    echo "$BUILD_OUTPUT" | tail -40 >&2
    exit 2
fi

exit 0

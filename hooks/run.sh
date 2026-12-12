#!/bin/bash
# run.sh <name> — runs hooks/<name>.sh for hooks.json, and never blocks because of its own failure.
#
# Passes stdin, stdout, stderr and the exit code through, except:
#   - the hook is listed in DISABLED_HOOKS in the config: exit 0, no output;
#   - a tool the hook needs is not installed: exit 0 with a warning;
#   - the hook exits with anything but 0 or 2 (it crashed): exit 0 with a warning.
# Exit 2 is how a hook blocks a command, so it is passed through.

name="${1:-}"
here="${BASH_SOURCE[0]%/*}"

# Claude Code hides stderr when a hook exits 0, so a warning goes out as a
# systemMessage on stdout. Without jq the JSON is built by hand.
warn_and_exit() {
  local text="$1"
  if command -v jq >/dev/null 2>&1; then
    jq -n --arg m "$text" '{systemMessage: $m}'
  else
    text="${text//\\/\\\\}"
    text="${text//\"/\\\"}"
    printf '{"systemMessage":"%s"}\n' "$text"
  fi
  exit 0
}

# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh" 2>/dev/null ||
  warn_and_exit "⚠️ claude-stack: can't read lib/common.sh, so hook '$name' was skipped."

if [ -z "$name" ]; then
  warn_and_exit "⚠️ claude-stack: run.sh was called without a hook name."
fi

for disabled in $(stack_config DISABLED_HOOKS); do
  [ "$disabled" = "$name" ] && exit 0
done

script="$here/$name.sh"
if [ ! -f "$script" ]; then
  warn_and_exit "⚠️ claude-stack: hook '$name' not found at $script, so it was skipped."
fi

# Tools each hook calls. A hook not listed here needs jq.
case "$name" in
  enforce-worktree|enforce-pkg-manager|enforce-venv|nag-python-shape) needs="jq perl" ;;
  *) needs="jq" ;;
esac

for tool in $needs; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    warn_and_exit "⚠️ claude-stack: hook '$name' needs '$tool', which is not installed, so it was skipped."
  fi
done

/bin/bash "$script"
code=$?
case "$code" in
  0|2) exit "$code" ;;
  *)
    warn_and_exit "⚠️ claude-stack: hook '$name' failed with exit code $code, so the command went through."
    ;;
esac

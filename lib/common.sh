#!/bin/bash
# Shared by every hook and script: the config reader, messages and GitHub addresses. Source this
# file.

# Messages. warn marks the run as failed by setting FAILED=1; the script decides what to do with it.
say() { printf '%s\n' "$*"; }
warn() { printf '⚠️ %s\n' "$*"; FAILED=1; }
stop() { printf '⚠️ %s\n' "$*"; exit 1; }

# Prints owner/repo for a GitHub remote address, or nothing if it isn't one.
# Takes https (with or without user@), ssh://git@ and git@ forms, with or without .git.
github_slug() {
  printf '%s\n' "$1" |
    sed -E -n 's#^(https?://([^/@]+@)?|ssh://git@|git@)github\.com[:/]+([^/]+/[^/]+)/?$#\3#p' |
    sed -E 's#\.git$##'
}

# The one config file every hook and script reads.

stack_config_path() {
  printf '%s\n' "${CLAUDE_STACK_CONFIG:-$HOME/.config/claude-stack/config}"
}

# Prints the value of KEY, or nothing if the file or the key is missing.
# The last line that sets a key wins. A leading ~ becomes $HOME.
stack_config() {
  local key="$1" file line value=""
  file="$(stack_config_path)"
  [ -f "$file" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line#"${line%%[![:space:]]*}"}"
    case "$line" in
      "$key="*) value="${line#"$key="}" ;;
    esac
  done < "$file"
  case "$value" in
    "~") value="$HOME" ;;
    "~/"*) value="$HOME/${value#\~/}" ;;
  esac
  [ -n "$value" ] && printf '%s\n' "$value"
  return 0
}

# The gh settings folder where only the bot is signed in.
stack_bot_gh_dir() {
  printf '%s\n' "$(dirname "$(stack_config_path)")/gh"
}

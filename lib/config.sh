#!/bin/bash
# Reads the one config file every hook and script shares. Source this file.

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

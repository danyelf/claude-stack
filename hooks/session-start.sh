#!/bin/bash
# SessionStart hook: loads the rules, names the owner and bot, and writes the
# commit author and (in a marked repo) the bot's token to $CLAUDE_ENV_FILE.
# It always exits 0: a failure here must never block the session.

here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../lib/config.sh
. "$here/../lib/config.sh"

warnings=""
warn() { warnings="${warnings}⚠️ $1"$'\n'; }

if ! command -v jq >/dev/null 2>&1; then
  echo "⚠️ claude-stack: jq is not installed, so the working rules were not loaded." >&2
  exit 0
fi

input="$(cat)"
cwd="$(printf '%s' "$input" | jq -r '.cwd // empty' 2>/dev/null)"
[ -n "$cwd" ] || cwd="$PWD"

owner_name="$(stack_config OWNER_NAME)"
owner_login="$(stack_config OWNER_LOGIN)"
bot_login="$(stack_config BOT_LOGIN)"
author_name="$(stack_config AUTHOR_NAME)"
author_email="$(stack_config AUTHOR_EMAIL)"
token_file="$(stack_config BOT_TOKEN_FILE)"

owner_line=""
config_file="$(stack_config_path)"
if [ ! -f "$config_file" ]; then
  warn "claude-stack: no config at $config_file, so the owner and bot are not named and no author is set. Run setup-machine."
else
  missing=""
  for key in OWNER_NAME OWNER_LOGIN BOT_LOGIN AUTHOR_NAME AUTHOR_EMAIL; do
    [ -n "$(stack_config "$key")" ] || missing="$missing $key"
  done
  [ -z "$missing" ] || warn "claude-stack: the config at $config_file is missing:$missing. Run setup-machine."
fi
if [ -n "$owner_name" ] && [ -n "$owner_login" ] && [ -n "$bot_login" ]; then
  owner_line="The owner is $owner_name (GitHub \`$owner_login\`). The bot account is \`$bot_login\`."
fi

env_file="${CLAUDE_ENV_FILE:-}"
if [ -n "$env_file" ]; then
  {
    if [ -n "$author_name" ] && [ -n "$author_email" ]; then
      printf 'export GIT_AUTHOR_NAME=%q\n' "$author_name"
      printf 'export GIT_AUTHOR_EMAIL=%q\n' "$author_email"
      printf 'export GIT_COMMITTER_NAME=%q\n' "$author_name"
      printf 'export GIT_COMMITTER_EMAIL=%q\n' "$author_email"
      printf 'export GIT_CONFIG_COUNT=1\n'
      printf 'export GIT_CONFIG_KEY_0=commit.gpgsign\n'
      printf 'export GIT_CONFIG_VALUE_0=false\n'
    fi
    # --local also reads a worktree's main repo, and ignores a global setting.
    if [ "$(git -C "$cwd" config --local --get claude.bot 2>/dev/null)" = "true" ]; then
      if [ -z "$token_file" ]; then
        warn "claude-stack: this repo is marked for the bot, but BOT_TOKEN_FILE is not set in the config, so gh runs as you."
      elif [ ! -s "$token_file" ]; then
        warn "claude-stack: this repo is marked for the bot, but the token file $token_file is missing or empty, so gh runs as you."
      else
        printf 'export GH_TOKEN=%q\n' "$(tr -d '\r\n' < "$token_file")"
      fi
    fi
  } >> "$env_file" 2>/dev/null || warn "claude-stack: could not write to $env_file, so no author or token is set."
fi

rules="$(cat "$here/../rules.md" 2>/dev/null)"
[ -n "$rules" ] || warn "claude-stack: rules.md could not be read."

context=""
[ -z "$owner_line" ] || context="$owner_line"$'\n\n'
[ -z "$warnings" ] || context="$context$warnings"$'\n'
context="$context$rules"

jq -n --arg c "$context" \
  '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $c}}' 2>/dev/null
exit 0

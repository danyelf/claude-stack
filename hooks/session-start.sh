#!/bin/bash
# SessionStart hook: loads the rules, names the owner and bot, and writes the
# commit author and (in a marked repo) the bot's gh settings folder to $CLAUDE_ENV_FILE.
# It always exits 0: a failure here must never block the session.

here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"

warnings=""
warn() { warnings="${warnings}⚠️ $1"$'\n'; }

if ! command -v jq >/dev/null 2>&1; then
  echo "⚠️ claude-stack: jq is not installed, so the working rules, author and token were not set."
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
  [ -n "$owner_name" ] || missing="$missing OWNER_NAME"
  [ -n "$owner_login" ] || missing="$missing OWNER_LOGIN"
  [ -n "$bot_login" ] || missing="$missing BOT_LOGIN"
  [ -n "$author_name" ] || missing="$missing AUTHOR_NAME"
  [ -n "$author_email" ] || missing="$missing AUTHOR_EMAIL"
  [ -z "$missing" ] || warn "claude-stack: the config at $config_file is missing:$missing. Run setup-machine."
fi
if [ -n "$owner_name" ] && [ -n "$owner_login" ] && [ -n "$bot_login" ]; then
  owner_line="The owner is $owner_name (GitHub \`$owner_login\`). The bot account is \`$bot_login\`."
fi

env_file="${CLAUDE_ENV_FILE:-}"
marked=""
# --local also reads a worktree's main repo, and ignores a global setting.
[ "$(git -C "$cwd" config --local --get claude.bot 2>/dev/null)" = "true" ] && marked=1
if [ -z "$env_file" ]; then
  if [ -n "$marked" ]; then
    warn "claude-stack: CLAUDE_ENV_FILE is not set, so gh runs as you and the commit author could not be set."
  elif [ -n "$author_name" ] && [ -n "$author_email" ]; then
    warn "claude-stack: CLAUDE_ENV_FILE is not set, so the commit author could not be set."
  fi
else
  {
    if [ -n "$author_name" ] && [ -n "$author_email" ]; then
      printf 'export GIT_AUTHOR_NAME=%q\n' "$author_name"
      printf 'export GIT_AUTHOR_EMAIL=%q\n' "$author_email"
      printf 'export GIT_COMMITTER_NAME=%q\n' "$author_name"
      printf 'export GIT_COMMITTER_EMAIL=%q\n' "$author_email"
      # This replaces any GIT_CONFIG_* variables already set.
      printf 'export GIT_CONFIG_COUNT=1\n'
      printf 'export GIT_CONFIG_KEY_0=commit.gpgsign\n'
      printf 'export GIT_CONFIG_VALUE_0=false\n'
    fi
    if [ -n "$marked" ]; then
      token=""
      [ -z "$token_file" ] || token="$(tr -d '[:space:]' < "$token_file" 2>/dev/null)"
      if [ -z "$token_file" ]; then
        warn "claude-stack: this repo is marked for the bot, but BOT_TOKEN_FILE is not set in the config, so gh and git can't reach GitHub."
      elif [ -z "$token" ]; then
        warn "claude-stack: this repo is marked for the bot, but the token file $token_file is missing or empty, so gh and git can't reach GitHub."
      fi
      # The bot is signed in to a gh settings folder of its own. A token in GH_TOKEN could be unset,
      # and gh would fall back to the owner's login. With no token it gets one that fails, because
      # with none at all git would use the owner's; with no user, gh would.
      gh_dir="$(dirname "$config_file")/gh"
      mkdir -p "$gh_dir" && new="$(mktemp "$gh_dir/new.XXXXXX")" &&
        printf 'github.com:\n    user: %s\n    oauth_token: %s\n    git_protocol: https\n' \
          "${bot_login:-missing}" "${token:-missing}" > "$new" && mv "$new" "$gh_dir/hosts.yml" ||
        warn "claude-stack: could not write $gh_dir/hosts.yml, so gh may run as you."
      printf 'unset GH_TOKEN GITHUB_TOKEN\nexport GH_CONFIG_DIR=%q\n' "$gh_dir"
    fi
  } >> "$env_file" 2>/dev/null || warn "claude-stack: could not write to $env_file, so no author or token is set."
fi

rules="$(cat "$here/../rules.md" 2>/dev/null)"
[ -n "$rules" ] || warn "claude-stack: rules.md could not be read."

context=""
[ -z "$owner_line" ] || context="$owner_line"$'\n\n'
[ -z "$warnings" ] || context="$context$warnings"$'\n'
context="$context$rules"

if ! jq -n --arg c "$context" --arg w "$warnings" \
  '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $c}}
   + (if $w == "" then {} else {systemMessage: $w} end)' 2>/dev/null; then
  echo "⚠️ claude-stack: could not build the hook output, so the working rules were not loaded."
fi
exit 0

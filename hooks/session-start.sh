#!/bin/bash
# SessionStart hook: loads the rules, names the owner and bot, and writes to $CLAUDE_ENV_FILE the
# commit author and the settings that make gh and git act as the bot in the owner's repos.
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

# Adds a git setting for the session. This replaces any GIT_CONFIG_* variables already set.
git_settings=0
git_setting() {
  printf 'export GIT_CONFIG_KEY_%d=%q\nexport GIT_CONFIG_VALUE_%d=%q\n' "$git_settings" "$1" "$git_settings" "$2"
  git_settings=$((git_settings + 1))
}

env_file="${CLAUDE_ENV_FILE:-}"
bot_ready=""
[ -n "$owner_login" ] && [ -n "$bot_login" ] && bot_ready=1
if [ -z "$env_file" ]; then
  if [ -n "$bot_ready" ]; then
    warn "claude-stack: CLAUDE_ENV_FILE is not set, so gh and git run as you and the commit author could not be set."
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
      git_setting commit.gpgsign false
    fi
    if [ -n "$bot_ready" ]; then
      token=""
      [ -z "$token_file" ] || token="$(tr -d '[:space:]' < "$token_file" 2>/dev/null)"
      if [ -z "$token_file" ]; then
        warn "claude-stack: BOT_TOKEN_FILE is not set in the config, so gh and git can't reach GitHub in $owner_login's repos."
      elif [ -z "$token" ]; then
        warn "claude-stack: the token file $token_file is missing or empty, so gh and git can't reach GitHub in $owner_login's repos."
      fi
      # The bot is signed in to a gh settings folder of its own. With no token it gets one that
      # fails, so its commands stop with an error and never run as the owner.
      gh_dir="$(stack_bot_gh_dir)"
      mkdir -p "$gh_dir" && new="$(mktemp "$gh_dir/new.XXXXXX")" &&
        printf 'github.com:\n    user: %s\n    oauth_token: %s\n    git_protocol: https\n' \
          "$bot_login" "${token:-missing}" > "$new" && mv "$new" "$gh_dir/hosts.yml" ||
        warn "claude-stack: could not write $gh_dir/hosts.yml, so gh and git can't reach GitHub in $owner_login's repos."

      # A session started from another one can inherit the bot's folder, which would make every repo the bot's.
      printf '[ "${GH_CONFIG_DIR:-}" != %q ] || unset GH_CONFIG_DIR\n' "$gh_dir"

      # lib/bin/gh chooses the account for each gh command, by repo.
      bin="$(cd "$here/../lib/bin" && pwd)"
      printf 'export PATH=%q:"$PATH"\n' "$bin"
      # A plugin update can delete this version's folder, and the real gh would then run as the owner.
      printf '[ -x %q ] || gh() { echo "⚠️ claude-stack was updated and its gh is gone. Start a new session." >&2; return 1; }\n' "$bin/gh"

      # Git signs in to the owner's repos through the same script. The empty helper drops the
      # owner's sign-in there; useHttpPath tells the script which repo it is.
      repos="credential.https://github.com/$owner_login"
      git_setting "$repos.helper" ""
      git_setting "$repos.helper" "!$(printf '%q' "$bin/gh") auth git-credential"
      git_setting "$repos.useHttpPath" true
    fi
    [ "$git_settings" = 0 ] || printf 'export GIT_CONFIG_COUNT=%d\n' "$git_settings"
  } >> "$env_file" 2>/dev/null || warn "claude-stack: could not write to $env_file, so gh and git run as you and no author is set."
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

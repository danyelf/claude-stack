#!/bin/bash
# SessionStart hook: loads the rules, names the owner and bot, and writes the
# commit author and (in a marked repo) the bot's token to $CLAUDE_ENV_FILE.
# It always exits 0: a failure here must never block the session.

here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"

warnings=""
warn() { warnings="${warnings}⚠️ $1"$'\n'; }

git_settings=0
git_setting() {
  printf 'export GIT_CONFIG_KEY_%d=%q\n' "$git_settings" "$1"
  printf 'export GIT_CONFIG_VALUE_%d=%q\n' "$git_settings" "$2"
  git_settings=$((git_settings + 1))
}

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
    warn "claude-stack: CLAUDE_ENV_FILE is not set, so the bot's token and the commit author could not be set."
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
    if [ -n "$marked" ]; then
      token=""
      [ -z "$token_file" ] || token="$(tr -d '[:space:]' < "$token_file" 2>/dev/null)"
      if [ -n "$token" ]; then
        printf 'export GH_TOKEN=%q\n' "$token"
      else
        problem="BOT_TOKEN_FILE is not set in the config"
        [ -z "$token_file" ] || problem="the token file $token_file is missing or empty"
        warn "claude-stack: this repo is marked for the bot, but $problem, so gh and git can't reach GitHub."
      fi
      # Without the token, gh and git must fail, not use the owner's login. A settings folder with no
      # login stops gh, but its git helper still reads the keychain, so git gets one that knows only
      # the token.
      gh_dir="$(dirname "$config_file")/gh"
      mkdir -p "$gh_dir" 2>/dev/null || warn "claude-stack: could not create $gh_dir."
      printf 'export GH_CONFIG_DIR=%q\n' "$gh_dir"
      printf 'export GITHUB_TOKEN=\n'
      printf 'export GIT_TERMINAL_PROMPT=0\n'
      printf 'export GIT_ASKPASS=false\n'
      # shellcheck disable=SC2016 # git runs this later, with the token of that moment
      token_helper='!f() { [ "$1" = get ] && [ -n "$GH_TOKEN" ] && printf "username=x-access-token\npassword=%s\n" "$GH_TOKEN"; }; f'
      for host in github.com gist.github.com; do
        git_setting "credential.https://$host.helper" ""
        git_setting "credential.https://$host.helper" "$token_helper"
      done
      # SSH would use the owner's key, so it is off; the usual SSH addresses go over HTTPS instead.
      printf 'export GIT_SSH_COMMAND=false\n'
      git_setting url.https://github.com/.insteadOf git@github.com:
      git_setting url.https://github.com/.insteadOf ssh://git@github.com/
    fi
    # This replaces any GIT_CONFIG_* variables already set.
    [ "$git_settings" -eq 0 ] || printf 'export GIT_CONFIG_COUNT=%d\n' "$git_settings"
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

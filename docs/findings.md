# Findings: what Claude Code does with a plugin

Tested on Claude Code 2.1.341, 2026-12-12, with a throwaway plugin loaded through `--plugin-dir`.
No user-level settings or installs were touched.

## A start hook can set the session's environment

The plugin's `SessionStart` hook appended `export STACK_PROBE=yes` to `$CLAUDE_ENV_FILE` and
returned `additionalContext` with the text `PROBE-RULE-7`. In
`claude -p --plugin-dir <plugin> "Run echo $STACK_PROBE with Bash, then tell me whether your context contains PROBE-RULE-7."`
the command printed `yes`, and Claude found the text in its context. So the start hook can both
load the rules and set the commit author and token for every later command.

## The start hook runs again after compaction and /clear

With the hook logging its input, `claude -p --resume <id> "/compact"` logged `source: "compact"`,
and `"/clear"` logged `source: "clear"` with a new session id. Resuming logs `source: "resume"`. A
prompt after the compaction still saw both the variable and the rule text. This was tested in
non-interactive runs only, and is worth checking once in a live terminal.

## One folder holds both the plugin and its marketplace

A single `.claude-plugin/` folder with `plugin.json` and `marketplace.json` (the plugin entry's
`"source": "./"`) passed `claude plugin validate`. Its warnings were for a missing marketplace
description and author, and for an unquoted `${CLAUDE_PLUGIN_ROOT}` in a hook command: hook
commands should quote it. `claude plugin marketplace add <folder>` worked, and
`claude plugin install <plugin>@<marketplace> --scope project` in a scratch repo wrote
`{"enabledPlugins": {"<plugin>@<marketplace>": true}}` to that repo's `.claude/settings.json`. A
plain session in that repo loaded the plugin.

`claude plugin marketplace add` defaults to user scope, so the test removed the marketplace again.

## Automatic updates are a setting, not a command

No `claude plugin` subcommand and no `marketplace.json` field turns on automatic updates. The docs
say they come from `"autoUpdate": true` on the marketplace's `extraKnownMarketplaces` entry in a
settings file, which overrides the toggle in the `/plugin` menu. They are off by default for
marketplaces Anthropic doesn't run. `DISABLE_AUTOUPDATER=1`, `DISABLE_UPDATES=1` or
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` turn the update pass off unless
`FORCE_AUTOUPDATE_PLUGINS=1` is also set. Not tested live, since that would have meant editing the
real user settings. `setup-machine` writes the setting into `~/.claude/settings.json`.

## Subagents can't write Markdown reports

A Claude Code rule refuses Markdown files written by subagents: "Subagents should return findings
as text, not write report files." In this build, the main session writes the `.md` files from
what subagents return.

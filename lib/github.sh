#!/bin/bash
# GitHub helpers for the setup scripts. Source this file.

# Prints owner/repo for a GitHub remote address, or nothing if it isn't one.
# Takes https (with or without user@), ssh://git@ and git@ forms, with or without .git.
github_slug() {
  printf '%s\n' "$1" |
    sed -E -n 's#^(https?://([^/@]+@)?|ssh://git@|git@)github\.com[:/]+([^/]+/[^/]+)/?$#\3#p' |
    sed -E 's#\.git$##'
}

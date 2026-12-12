#!/bin/bash
# Messages for the setup scripts. Source this file.
# warn marks the run as failed by setting FAILED=1; the script decides what to do with it.

say() { printf '%s\n' "$*"; }
warn() { printf '⚠️ %s\n' "$*"; FAILED=1; }
stop() { printf '⚠️ %s\n' "$*"; exit 1; }

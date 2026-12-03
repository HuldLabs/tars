#!/usr/bin/env sh
# `PreToolUse` (Bash) hook of the daneel-acoes gate — thin shell: the engine is the Node next to it
# (same rule for the hook and for the tests). Contract: stdin = harness JSON, exit 2 = blocks.
# FAILS OPEN: without node, lets it through (a safety belt, not a barrier).
set -u
command -v node >/dev/null 2>&1 || exit 0
exec node "$(dirname "$0")/daneel-acoes.mjs"

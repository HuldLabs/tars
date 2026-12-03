#!/usr/bin/env sh
# `PreToolUse` (Bash) hook of the prod-guard gate — thin shell: the gate engine is the Node next
# to it (same rule for the hook and for the tests). Contract: stdin = harness JSON,
# 2 = blocks. FAILS OPEN: without node, lets it through (a safety belt, not a barrier).
set -u
command -v node >/dev/null 2>&1 || exit 0
exec node "$(dirname "$0")/gate.mjs"

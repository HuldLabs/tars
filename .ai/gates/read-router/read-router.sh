#!/usr/bin/env sh
# PreToolUse hook (matcher: Edit|Write|MultiEdit|NotebookEdit) of the read-router gate. Fails CLOSED: without a JS
# runtime nobody can tell whether the required reading happened.
set -u
for js in node bun; do
  command -v "$js" >/dev/null 2>&1 && exec "$js" "$(dirname "$0")/read-router.mjs"
done
echo "read-router: no node or bun in PATH; the required reading cannot be checked" >&2
exit 2

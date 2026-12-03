#!/usr/bin/env bash
# PreToolUse - bars a known long command in the foreground (rule "comando longo vai para segundo plano").
# Passes with run_in_background, or with `timeout N` where N <= 10. The project adds one extended regex per line
# in `.ai/long-commands.txt` (# comments). Text in quotes of echo/grep/-m is not the command.
set -uo pipefail
source "$(dirname "$0")/lib-json.sh" || { echo "guard: lib-json.sh ausente - bloqueado ate o tars sync repor" >&2; exit 2; }
HOOK_INPUT="$(cat 2>/dev/null || true)"
[ "$(jget tool_name)" = "Bash" ] || exit 0
# jget only returns strings; run_in_background is a boolean.
printf '%s' "$HOOK_INPUT" | grep -Eq '"run_in_background"[[:space:]]*:[[:space:]]*true' && exit 0
CMD="$(so_comando "$(jget tool_input.command)")"
LONG='(next|docker|docker[[:space:]]+buildx|cargo)[[:space:]]+build|(npm|bun|pnpm|yarn)[[:space:]]+(install|ci|add|audit)|uv[[:space:]]+(lock|sync)|pytest[[:space:]]*$|pytest[[:space:]]+(-[^[:space:]]+[[:space:]]*)+$'
EXTRA="${CLAUDE_PROJECT_DIR:-.}/.ai/long-commands.txt"
if [ -f "$EXTRA" ]; then
  MORE="$(grep -Ev '^[[:space:]]*(#|$)' "$EXTRA" | paste -sd'|' -)"
  [ -n "$MORE" ] && LONG="$LONG|$MORE"
fi
while IFS= read -r segment; do
  segment="$(printf '%s' "$segment" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  printf '%s' "$segment" | grep -Eq '(^|[[:space:]])timeout[[:space:]]+([1-9]|10)s?[[:space:]]' && continue
  printf '%s' "$segment" | grep -Eq "(^|[[:space:]/])($LONG)([[:space:]]|\$)" || continue
  echo "guard foreground-long-command: '$segment' takes more than ~10 s; run it in the background (run_in_background: true)." >&2
  exit 2
done <<EOF_SEGMENTS
$(printf '%s\n' "$CMD" | tr ';&|' '\n\n\n')
EOF_SEGMENTS
exit 0

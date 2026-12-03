#!/usr/bin/env bash
# Stop — ADAPTED from Fabber. The original gate blocks when there is open work AND
# nothing will wake the session again (empty session_crons). segtools has NO coordinator
# nor crons/heartbeat (interactive sessions), so Fabber's signal does not exist here:
# blocking every Stop with a BACKLOG 'Em andamento' would freeze the session. So this hook
# is ADVISORY (warns, never blocks) and charges what makes sense without heartbeat:
#   - open work in the BACKLOG (Em andamento/Bloqueado) => reminder to reflect it in HANDOFF.md.
# Fails OPEN.
set -uo pipefail

source "$(dirname "$0")/lib-json.sh"
HOOK_INPUT="$(cat 2>/dev/null || true)"
ACTIVE="$(jget stop_hook_active)"
[ "$ACTIVE" = "true" ] && exit 0   # anti-loop (regra do harness)

CWD="$(jget cwd)"; ROOT="${CLAUDE_PROJECT_DIR:-$CWD}"; [ -z "$ROOT" ] && ROOT="$(pwd)"
[ -d "$ROOT" ] || exit 0
B="$ROOT/BACKLOG.md"; [ -r "$B" ] || exit 0

OPEN="$(awk '
  /^## Em andamento/ {s=1;next}
  /^## Bloqueado/    {s=2;next}
  /^## /             {s=0;next}
  s && (/^- / || /^\| /) {print}
' "$B" 2>/dev/null | head -n 8 || true)"

if [ -n "$OPEN" ]; then
  {
    echo "stop-gate (advisory): ha trabalho aberto no BACKLOG.md e a sessao esta encerrando."
    echo "Garanta que o proximo passo esta em HANDOFF.md (cursor vivo), nao so no chat:"
    printf '  %s\n' "$OPEN"
    echo "Se o item foi concluido, mova-o para DELIVERED.md."
  } >&2
fi
exit 0

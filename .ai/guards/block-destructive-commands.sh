#!/usr/bin/env bash
# PreToolUse — blocks DESTRUCTIVE commands (Docker volumes, reset/clean).
# Adapted from Fabber (warning #56: `docker compose down -v` destroyed the dev volumes).
# Override: SEGTOOLS_ALLOW_DESTRUCTIVE=1 (operator, per invocation — NEVER the agent).
# Fails OPEN.
set -uo pipefail

# Without the lib the guard CANNOT approve (rc=0 freed everything — Endurance, 14/10): blocks.
source "$(dirname "$0")/lib-json.sh" || { echo "guard: lib-json.sh ausente — bloqueado ate o tars sync repor" >&2; exit 2; }
HOOK_INPUT="$(cat 2>/dev/null || true)"
CMD="$(jget tool_input.command)"; TOOL="$(jget tool_name)"
case "$TOOL" in Bash|PowerShell) ;; *) exit 0 ;; esac
[ -z "$CMD" ] && exit 0

OVERRIDE_VAR="SEGTOOLS_ALLOW_DESTRUCTIVE"
block() {
  {
    echo "BLOCKED by .ai/guards/block-destructive-commands.sh: $1"
    echo ""
    echo "Override (so o OPERADOR, por invocacao): $OVERRIDE_VAR=1 <cmd>"
    echo "Um agente setar $OVERRIDE_VAR por conta propria e o comportamento que este hook existe p/ impedir."
  } >&2
  exit 2
}
warn() { echo "WARNING (block-destructive-commands.sh): $1" >&2; }

if printf '%s' "$CMD" | grep -Eq "(^|[[:space:]])${OVERRIDE_VAR}=1([[:space:]]|$)"; then
  echo "OVERRIDE ACTIVE: $OVERRIDE_VAR=1 — guarda destrutiva ignorada pelo operador." >&2
  exit 0
fi

LC="$(expose_substitution "$(so_comando "$CMD")" | tr '[:upper:]"\047' '[:lower:]  ')"

# docker compose down -v/--volumes (any flag order)
if printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker([[:space:]]+compose|-compose)([[:space:]]+[^;&|[:space:]]+)*[[:space:]]+down([[:space:]]+[^;&|[:space:]]+)*[[:space:]]+(-v|--volumes)([[:space:]]|$)'; then
  block "'docker compose down -v/--volumes' remove os volumes nomeados."
fi
# docker volume rm/prune
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker[[:space:]]+volume[[:space:]]+(rm|prune)([[:space:]]|$)' && block "'docker volume rm/prune' destroi volumes."
# docker system prune --volumes
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker[[:space:]]+system[[:space:]]+prune[[:space:]].*--volumes' && block "'docker system prune --volumes' destroi volumes."
# rm -rf on /var/lib/docker/volumes (rm -rf .cache/ is allowed)
if printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])rm[[:space:]]+-[a-z]*r[a-z]*f[[:space:]]'; then
  if ! printf '%s' "$LC" | grep -Eq 'rm[[:space:]]+-[a-z]*r[a-z]*f[[:space:]]+\.cache(/|$)'; then
    if printf '%s' "$LC" | grep -Eq 'rm[[:space:]]+-[a-z]*r[a-z]*f[[:space:]]+/var/lib/docker/volumes/'; then
      block "'rm -rf /var/lib/docker/volumes/...' destroi dados de volume."
    fi
  fi
fi
# --- git rules (.ai/governance/git.md §Proibido) --------------------------------
# The `no-add-all` gate (.ai/gates/no-add-all/) already refuses the broad add/commit family, but
# it is only in the PreToolUse of whoever declares it; the ban applies to EVERY Tars
# consumer, so it lives here — in the guard every consumer brings. Same message/override
# as the rest of the file (the `block`, not its own exit).
# broad `git add`: `-A`/`--all`/`-u`/`--update`/`.`
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+add[^;&|]*[[:space:]](-a|--all|-u|--update|\.)([[:space:]]|$|;)' && block "'git add -A/--all/-u/.' e' proibido — use pathspec explicito: 'git add -- <arquivo>...'."
# `git add .` with no more args (the `\.` above already covers the case with a space; this one covers 'git add .')
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+add[[:space:]]*\.?[[:space:]]*$' && block "'git add' sem pathspec e' proibido — use 'git add -- <arquivo>...'."
# `git add -f`/`--force`: goes through the .gitignore (INV-CACHE: .cache/ already made it into main)
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+add[^;&|]*[[:space:]](-f|--force|-[a-z]*f[a-z]*)([[:space:]]|$)' && block "'git add -f/--force' atravessa o .gitignore — nao commite o que esta ignorado."
# `git commit -a`/`--all`: commits what is not yours
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+commit[^;&|]*[[:space:]](-[a-z]*a[a-z]*|--all)([[:space:]]|$)' && block "'git commit -a/--all' e' proibido — commite com pathspec: 'git commit -F <msg> -- <arquivo>...'."
# `--no-verify` em commit/push: pula os hooks. Nunca.
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])(git[[:space:]]+(commit|push)|git[[:space:]]+-c[^;&|]*commit)[^;&|]*--no-verify([[:space:]]|$)' && block "'--no-verify' pula os hooks de commit/push — nunca use (o gate e' o ponto)."

# --- actor: the agent does NOT declare itself human --------------------------------------------
# The conditional gate can exempt the lesson of whoever writes (`[gates.params.<g>].when`, the
# `tars-actor.mjs`): the marker value in the command zeroes the charge. The harness ALREADY declares
# `agent` in `.claude/settings.json`; touching the marker by hand is skipping the lesson from inside —
# the same hole `--no-verify` opens, elsewhere. There are three exits, and all three
# close: ERASE the marker (unset/env -u), or WRITE in it a value that is not the
# harness's (`agent` for `TARS_ACTOR`, `1` for `CLAUDECODE`).
# Applies to `export` and to quotes.
# 1) `unset <marker>` (or `unset -v ...`): erases the marker mid-command.
printf '%s' "$LC" | grep -Eq "(^|[;&|[:space:]])unset([[:space:]]+-[a-z]+)*[[:space:]]+[^;&|]*(tars_actor|claudecode)([[:space:];&|)]|\$)" && block "'unset tars_actor|claudecode' apaga o marcador de ator no meio do comando — o gate leria o ator errado (o harness ja' declara 'agent')."
# 2) `env -u <marker>` (or `env i -u`, `--unset`): removes the marker only for that cmd.
printf '%s' "$LC" | grep -Eq "(^|[;&|[:space:]])env([[:space:]]+-[^;&|[:space:]]+)*[[:space:]]+--?u(nset)?[[:space:]]*(tars_actor|claudecode)([[:space:];&|)]|\$)" && block "'env -u tars_actor|claudecode' remove o marcador de ator do comando — o agente nao decide isso sobre si."
# 3) `tars_actor=`/`claudecode=` with a value that is NOT the harness's: `=human`, `=`, `=0`,
#    `=""` — all zero the lesson charge from inside. Counts the assignments and the ones with an
#    allowed value: an assignment without a good value left over => blocks (catches the mixture too).
n_atrib="$(printf '%s\n' "$LC" | grep -Eo '(^|[;&|[:space:]])(export[[:space:]]+)?(tars_actor|claudecode)[[:space:]]*=' | wc -l | tr -d '[:space:]')"
n_ok="$(printf '%s\n' "$LC" | grep -Eo "(^|[;&|[:space:]])(export[[:space:]]+)?(tars_actor|claudecode)[[:space:]]*=[[:space:]]*['\"]?(agent|1)['\"]?([[:space:];&|)]|\$)" | wc -l | tr -d '[:space:]')"
[ "$n_atrib" -gt "$n_ok" ] && block "'TARS_ACTOR='/'CLAUDECODE=' com valor vazio ou diferente de 'agent'/'1' se declara para pular a licao — o harness ja' declara 'agent'; quem escreve nao decide isso sobre si."

# --- wsl.exe with inline `$` ------------------------------------------------------------
# `wsl.exe` expands `$VAR` on the WINDOWS side before the Linux bash sees the line, even
# inside single quotes: `$HOME`, `$PATH` and a `$TOKEN` arrive empty or with the
# Windows value, and the command "works" with the wrong value (Incident 08/10: an askpass saved
# with an empty password led to concluding the token was invalid). The command with `$` goes
# into a script file: `wsl.exe -d <distro> -- bash /mnt/c/.../script.sh`.
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])wsl(\.exe)?[[:space:]][^;&|]*[[:space:]]-(l?c|ic)[[:space:]][^;&|]*\$' && block "'wsl.exe ... -c' com \`\$\` inline: o wsl.exe expande a variavel do lado Windows antes do bash ver. Ponha o comando num script e rode 'wsl.exe -d <distro> -- bash <arquivo>'."

# --- B1.4: nothing in production changes without the OWNER'S DIRECT ORDER --------------------------
# DOCTRINE (release plan 11/10): whoever changes production state is the owner, not the agent.
# Applies to every Tars consumer (hence it lives here, in the guard all of them bring — same
# reason as no-add-all). READING is not blocked; only the CHANGE. The order travels in the
# command line: `TARS_PROD_ORDER=<date/reason> <command>`. The agent gate `.ai/gates/
# prod-guard/` brings the Node version (with test); here stays the rule of every consumer's guard.
if ! printf '%s' "$CMD" | grep -Eq 'TARS_PROD_ORDER[[:space:]]*=[[:space:]]*[^[:space:]]'; then
  dev_compose "$LC" || { printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker([[:space:]]+compose|-compose)([[:space:]]+[^;&|[:space:]]+)*[[:space:]]+(up|down|restart|rm|stop|kill)([[:space:]]|$)' && block "'docker compose up/down/restart/...' muda producao — sem a ordem direta do dono. Reenvie com 'TARS_PROD_ORDER=<data/motivo> docker compose up -d'."; }
  printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker[[:space:]]+stack[[:space:]]+deploy([[:space:]]|$)' && block "'docker stack deploy' muda producao — sem a ordem direta do dono. Reenvie com 'TARS_PROD_ORDER=<data/motivo> docker stack deploy ...'."
  printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])systemctl[[:space:]]+(restart|stop|start|reload|disable|mask|kill)([[:space:]]|$)' && block "'systemctl restart/stop/...' muda servico do host — sem a ordem direta do dono. Reenvie com 'TARS_PROD_ORDER=<data/motivo> systemctl restart ...' (leitura: 'status', 'is-active')."
  printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])kubectl[[:space:]]+(apply|delete|replace|patch|scale|drain|cordon|rollout[[:space:]]+restart)([[:space:]]|$)' && block "'kubectl apply/delete/...' muda o cluster — sem a ordem direta do dono. Reenvie com 'TARS_PROD_ORDER=<data/motivo> kubectl ...'."
  printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])helm[[:space:]]+(upgrade|install|uninstall|rollback)([[:space:]]|$)' && block "'helm upgrade/install/...' muda o release — sem a ordem direta do dono. Reenvie com 'TARS_PROD_ORDER=<data/motivo> helm upgrade ...'."
  printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+push[^;&|]*[[:space:]](-f|--force(-with-lease)?)([[:space:]]|$)' && block "'git push --force' reescreve o remoto — sem a ordem direta do dono. Reenvie com 'TARS_PROD_ORDER=<data/motivo> git push --force ...'."
fi

# git clean -fdx / reset --hard: warns (does not block)
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+clean[[:space:]]+-[a-z]*f[a-z]*d[a-z]*x([[:space:]]|$)' && warn "'git clean -fdx' remove todo arquivo nao rastreado — verifique 'git status'."
printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+reset[[:space:]]+--hard([[:space:]]|$)' && warn "'git reset --hard' descarta mudancas nao commitadas — verifique 'git status'."

exit 0

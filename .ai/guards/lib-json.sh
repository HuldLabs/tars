#!/usr/bin/env bash
# lib-json.sh: one field of the hook JSON. The hook reads stdin ONCE in the parent shell
# (HOOK_INPUT="$(cat)") and then calls jget; jget does not read stdin ($(jget) is a subshell).
# node or bun first (they start faster than uv), then Python by uv; never the host python3.
# Usage:
#   source "$(dirname "$0")/lib-json.sh"
#   HOOK_INPUT="$(cat 2>/dev/null || true)"
#   CMD="$(jget tool_input.command)"
jget() {
  local js
  for js in node bun; do
    command -v "$js" >/dev/null 2>&1 || continue
    printf '%s' "${HOOK_INPUT:-}" | "$js" -e '
let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{
  try{let d=JSON.parse(s);
    for(const k of process.argv.at(-1).split(".")) d=(d&&typeof d==="object")?d[k]:"";
    process.stdout.write(typeof d==="string"?d:"");}catch(e){}
});' "$1" 2>/dev/null && return 0
  done
  command -v uv >/dev/null 2>&1 || return 0
  printf '%s' "${HOOK_INPUT:-}" | uv run --no-project --quiet python -c '
import json, sys
try:
    d = json.load(sys.stdin)
    for k in sys.argv[1].split("."):
        d = d.get(k, {}) if isinstance(d, dict) else {}
    sys.stdout.write(d if isinstance(d, str) else "")
except Exception:
    pass
' "$1" 2>/dev/null || true
}

# strip_heredoc: drops the heredoc body that is only TEXT. The body stays when something runs it: a shell, an
# interpreter or ssh on the opening line, or a substitution in a body whose delimiter is not quoted.
strip_heredoc() {
  printf '%s\n' "$1" | awk '
    function run(l) { return l ~ /(^|[ \t;&|\/(])((ba|z|da|k)?sh|ssh|python[0-9.]*|node|nodejs|bun|deno|perl|ruby|php|psql|mysql|source|eval|xargs)([ \t;&|)]|$)/ }
    end != "" {
      t = $0; if (dash) sub(/^\t+/, "", t)
      if (t == end) { end = ""; next }
      if (keep || (!quoted && $0 ~ /\$\(|`/)) print
      next
    }
    {
      if (match($0, /(^|[^<])<<-?[ \t]*["\047]?[A-Za-z_][A-Za-z0-9_]*["\047]?/)) {
        m = substr($0, RSTART, RLENGTH); dash = (m ~ /<<-/); quoted = (m ~ /["\047]/); keep = run($0)
        sub(/^.*<<-?[ \t]*/, "", m); gsub(/["\047]/, "", m); end = m
      }
      print
    }'
}

# so_comando: the command without what is provably TEXT: heredoc bodies and the quoted arguments of -m/--message,
# echo, printf, grep and rg. Text quoting `git add -A` is not the command (coord Tars, 01/11). Double quotes with a
# substitution are kept: the shell runs it. `bash -c "..."` is judged too: there the text IS the command.
# Twin of `soComando` in `.ai/gates/lib-comando.mjs`.
so_comando() {
  local s
  s="$(strip_heredoc "$1" | sed -E "s/((^|[[:space:]])(-m|--message)[[:space:]]+)(\"[^\"\$\`]*\"|'[^']*')/\1_/g")"
  # Piped into a shell, what was printed becomes a command (Endurance, 01/11).
  if ! printf '%s' "$s" | grep -Eq '\|[[:space:]]*(ba|z|da)?sh([[:space:]]|$)'; then
    s="$(printf '%s\n' "$s" | sed -E ":a; s/((^|[[:space:];&|])(echo|printf|grep|rg)([^;&|\"']*_)*[^;&|\"']*)(\"[^\"\$\`]*\"|'[^']*')/\1_/; ta")"
  fi
  printf '%s\n' "$s"
}

# dev_compose: true when EVERY docker compose that changes state in the command is local dev: each file is under
# deploy/dev/ or is *.dev.yaml, or, without files, the project name ends in -dev. Anything remote is not dev.
dev_compose() {
  local segment files found=1
  printf '%s' "$1" | grep -Eiq '(^|[[:space:];&|])(ssh|docker_host=|docker_context=|compose_file=)|--context|[[:space:]]-h[[:space:]]|--host' && return 1
  while IFS= read -r segment; do
    printf '%s' "$segment" | grep -Eiq 'docker([[:space:]]+compose|-compose)([[:space:]]+[^[:space:]]+)*[[:space:]]+(up|down|restart|rm|stop|kill)([[:space:]]|$)' || continue
    files="$(printf '%s' "$segment" | grep -Eo '(^|[[:space:]])(-f|--file)[=[:space:]]+[^[:space:]]+' | sed -E 's/.*(-f|--file)[=[:space:]]+//')"
    if [ -z "$files" ]; then
      printf '%s' "$segment" | grep -Eq '(^|[[:space:]])(-p|--project-name)[=[:space:]]+[a-z0-9_-]*-dev([[:space:]]|$)' || return 1
    else
      printf '%s\n' "$files" | grep -q '\.\.' && return 1
      printf '%s\n' "$files" | grep -Evq '(^|/)deploy/dev/|\.dev\.ya?ml$' && return 1
    fi
    found=0
  done <<EOF_SEGMENTS
$(printf '%s\n' "$1" | tr ';&|' '\n\n\n')
EOF_SEGMENTS
  return $found
}

# expose_substitution: `$(cmd)` and backticks become separate commands, so a rule anchored on separators sees them.
expose_substitution() { printf '%s\n' "$1" | sed -E ':a; s/\$\(([^()]*)\)/; \1 ; /; ta; s/`/ ; /g'; }

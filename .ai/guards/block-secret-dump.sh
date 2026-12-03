#!/usr/bin/env bash
# PreToolUse — blocks commands that DUMP secrets (sops/age, .env, env, docker).
# Adapted from Fabber (block-secret-dump.sh), without `wp`/`op`: the secrets live in the project's
# encrypted cache (`tars secrets`), and the app has NO .env in plain text.
# Contract: stdin {tool_name, tool_input:{command}}; exit 2 = block (stderr = reason).
# Fails OPEN: any unexpected error -> exit 0.
set -uo pipefail

# Without the lib the guard CANNOT approve (rc=0 freed everything — Endurance, 14/10): blocks.
source "$(dirname "$0")/lib-json.sh" || { echo "guard: lib-json.sh ausente — bloqueado ate o tars sync repor" >&2; exit 2; }
HOOK_INPUT="$(cat 2>/dev/null || true)"
CMD="$(jget tool_input.command)"; TOOL="$(jget tool_name)"
case "$TOOL" in Bash|PowerShell) ;; *) exit 0 ;; esac
[ -z "$CMD" ] && exit 0
# A heredoc body written to a file is text, not a read; a body that something runs stays (strip_heredoc).
LC="$(expose_substitution "$(strip_heredoc "$CMD")" | tr '[:upper:]' '[:lower:]')"

block() {
  {
    echo "BLOCKED by block-secret-dump: $1"
    echo ""
    echo "Segredos ficam no cache cifrado do projeto (tars secrets)."
    echo "Alternativas seguras:"
    echo "  - tars secrets check         (confere sem abrir valor)"
    echo "  - compara por hash: <cmd> | sha256sum"
    echo "  - docker inspect --format '{{json .Mounts}}' <container>"
    echo "  - docker compose ps (nunca 'config')"
  } >&2
  exit 2
}

# 1. sops --decrypt to stdout (no hash)
if printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])sops([[:space:]]|$)'; then
  if printf '%s' "$LC" | grep -Eq '(^|[[:space:]])(-d|--decrypt)([[:space:]]|$)'; then
    if ! printf '%s' "$LC" | grep -Eq '\|[[:space:]]*(sha256sum|sha1sum|shasum)'; then
      block "'sops --decrypt' imprime o conteudo decifrado."
    fi
  fi
fi

# 2. node tools/framework/secrets.mjs print (dumps values)
if printf '%s' "$LC" | grep -Eq 'secrets\.mjs[[:space:]]+print'; then
  block "'secrets.mjs print' despeja os valores dos segredos."
fi

# 3. read PRINTING the value of a secret file — judges the ACTION, not the path.
# Only blocks when the command (a) READS/DUMPS (cat/less/head/tail/sed/awk/strings...)
# (b) a SECRET file (*.env, *.sops, *.key, token/secret/credentials, secrets/...)
# (c) whose value goes to stdout (without | sha256sum). A path with "secrets" in the NAME
# (e.g. src/secrets/install.sh, source code) does NOT block by itself.
READERS='(^|[;&|[:space:]])(cat|bat|batcat|less|more|head|tail|sed|awk|strings|xxd|od|nl|tac|vi|vim|nano|emacs|source|get-content|gc)[[:space:]]|(^|[;&|[:space:]])[.][[:space:]]'
# Anchors by SEPARATOR CLASS (^|[[:space:]/]) — GNU grep's `(^|/)` fails
# intermittently when the input comes through a PIPE (tested: exit 1 with the text
# present); the class is stable.
SECRETFILE='(^|[[:space:]/])(\.env([.][a-z0-9_-]+)?|secrets/[^[:space:]]+|[^[:space:]]*\.(env|sops|key|pem|p12|pfx|token|credentials|netrc)|(id_rsa|id_ed25519|\.netrc|\.npmrc|\.pypirc|\.pgpass))([[:space:]]|$)|\.cache/segtools|\.config/sops|keys\.txt'
# source code inside secrets/ is not a secret value (src/secrets/install.sh)
SRCCODE='\.(tpl|sh|bash|zsh|py|mjs|cjs|js|ts|tsx|jsx|go|rs|rb|java|kt|md|json|toml|ya?ml|txt|html|css|scss)([[:space:]]|$)'
# The jq filter (`jq -r .token`) is a JSON field, not a file (Endurance, 01/11: with `sed`/`cat`
# in the same command, the `.token` matched as a secret file).
# `--env-file X` hands the file to the program (`op run`, docker) without printing it.
SCAN="$(printf '%s' "$LC" | sed -E "s/--env-file[=[:space:]]+[^[:space:]]+//g; s/(^|[^a-z])jq([[:space:]]+-[a-z]+)*[[:space:]]+['\"]?\.[a-z0-9_.]+//g")"
if printf '%s' "$LC" | grep -Eq "$READERS"; then
  if printf '%s' "$SCAN" | grep -Eq "$SECRETFILE" && ! { printf '%s' "$LC" | grep -Eq '(^|[[:space:]/])secrets/.*'"$SRCCODE"; }; then
    # reading a .sops (ENCRYPTED) is harmless; but only the pure READER-VERB: `cat a.sops`,
    # never `cat secrets/x | cat` (the latter feeds plain text to a real reader).
    if ! { printf '%s' "$LC" | grep -Eq '\.sops([[:space:]]|$)'; } \
       || printf '%s' "$LC" | grep -Eq '\.sops[[:space:]]*[|;&]'; then
      # `| sha256sum` on the file side = proof by hash, exempt
      if ! printf '%s' "$LC" | grep -Eq '\|[[:space:]]*(sha256sum|sha1sum|shasum)'; then
        block "le/imprime em stdout o valor de um arquivo de segredo (.env/.sops/secrets/chave)."
      fi
    fi
  fi
fi

# 4. bare env / printenv
printf '%s' "$LC" | grep -Eq '(^|[;&[:space:]])printenv([[:space:]]*($|[;&]))' && block "bare 'printenv' despeja o ambiente."
printf '%s' "$LC" | grep -Eq '(^|[;&[:space:]])env([[:space:]]*($|[;&]))' && block "bare 'env' despeja o ambiente."
# 4b. `op read` without --out-file: prints the secret's value on screen.
if printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])op[[:space:]]+read([[:space:]]|$)'; then
  printf '%s' "$LC" | grep -Eq -- '(--out-file|-o[[:space:]][^[:space:]]+)[[:space:]]' || block "'op read' sem --out-file imprime o valor do segredo."
fi

# 5. docker inspect without --format
if printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker[[:space:]]+inspect([[:space:]]|$)'; then
  printf '%s' "$LC" | grep -Eq -- '(--format|[[:space:]]-f[[:space:]])' || block "'docker inspect' sem --format dumps o container (env vars)."
fi

# 6. docker compose ... config|convert (resolves ${VAR}); config --services is exempt
if printf '%s' "$LC" | grep -Eq '(^|[;&|[:space:]])docker(-compose|[[:space:]]+compose)[[:space:]]'; then
  if printf '%s' "$LC" | grep -Eq '(^|[[:space:]])config([[:space:]]|$)' && ! printf '%s' "$LC" | grep -Eq '(^|[[:space:]])config[[:space:]]+--services([[:space:]]|$)'; then
    block "'docker compose config' resolve e imprime todos os \${VAR} em texto puro."
  fi
  printf '%s' "$LC" | grep -Eq '(^|[[:space:]])convert([[:space:]]|$)' && block "'docker compose convert' idem."
  # 7. docker compose exec <svc> env/printenv
  printf '%s' "$LC" | grep -Eq 'exec[[:space:]]+[^[:space:]]+[[:space:]]+(env|printenv)([[:space:]]|$)' && block "'docker compose exec ... env/printenv' despeja o ambiente do container."
fi
# 8. interpreter (node/python/deno/bun) reading secrets/ or the age key.
# Anchors the interpreter to the START of the segment (^ or after ; & |), and requires the
# secret term IN THE SAME segment ([^;&|]* does not cross a separator) — so
# `grep keys.txt` / `rg readFileSync` (non-interpreter executable) are NOT false positives,
# but `node ... secrets/` after `&&` or `|` still blocks.
if printf '%s' "$LC" | grep -Eq '(^|[;&|])[[:space:]]*([a-z_][a-z0-9_]*=[^[:space:]]+[[:space:]]+)*(node|nodejs|python3?|deno|bun)[[:space:]][^;&|]*([^a-z0-9_/-]secrets/|\./secrets/|\.cache/segtools|age\.key|keys\.txt|\.config/sops|sops/age)'; then
  block "um interpretador (node/python/...) le secrets/ ou a chave age."
fi

exit 0


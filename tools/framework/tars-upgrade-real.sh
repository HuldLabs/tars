#!/usr/bin/env bash
# REAL UPGRADE test (dev.23): installs the PREVIOUS version in a project, updates to the NEW one
# and checks what the consumer sees. The dev.20/21 bugs (guards lib deleted, a guard that
# passed without the lib, an upgrade that said "nothing changed" and kept the old file) only appeared
# when a consumer really updated — no test took that path.
#
#   tools/framework/tars-upgrade-real.sh <previous-binary> <new-binary>
#
# Runs in the release CI before publishing (job `upgrade-real`) and on the machine of whoever touches sync.
set -euo pipefail
velho="$(realpath "$1")"
novo="$(realpath "$2")"
raiz="$(cd "$(dirname "$0")/../.." && pwd)"
falha() { echo "upgrade-real: FALHOU — $*" >&2; exit 1; }

p="$(mktemp -d)"
trap 'rm -rf "$p"' EXIT
cd "$p"
git init -q
export TARS_EMBED_CACHE="$p/.cache-tars"

"$velho" init >/dev/null
# A typical consumer: the two guards that BLOCK (the case that broke) and a governance file.
sed -i 's/^guards  = \[\]/guards  = ["block-secret-dump", "block-destructive-commands"]/' .ai/tars.toml
grep -q '"block-secret-dump"' .ai/tars.toml || falha "nao consegui declarar os guards no manifesto"
"$velho" sync >/dev/null

v_velho="$("$velho" --version)"
v_novo="$("$novo" --version)"
echo "upgrade-real: ${v_velho} -> ${v_novo}"

"$novo" sync --upgrade >/dev/null

# 1) the lock says the new version
grep -q "\"version\": \"${v_novo}\"" .ai/tars.lock || falha "o lock nao esta' em ${v_novo}"

# 2) every copied file is EQUAL to the new catalog's (nothing stayed in the old version)
for f in $(cd .ai/base && find . -type f -name '*.sh' | sed 's#^\./##'); do
  cmp -s ".ai/base/$f" "$raiz/.ai/$f" || falha ".ai/base/$f ficou diferente do catalogo ${v_novo}"
done

# 3) nothing a guard uses was deleted
test -f .ai/base/guards/lib-json.sh || falha "o upgrade apagou .ai/base/guards/lib-json.sh"

# 4) without the lib, the guards BLOCK (exit 2) — they never approve
for g in block-secret-dump block-destructive-commands; do
  d="$(mktemp -d)"
  cp ".ai/base/guards/$g.sh" "$d/"
  set +e
  echo '{"tool_name":"Bash","tool_input":{"command":"ls"}}' | bash "$d/$g.sh" >/dev/null 2>&1
  rc=$?
  set -e
  rm -rf "$d"
  test "$rc" = 2 || falha "guard $g sem a lib saiu com rc=$rc (tem de bloquear com 2)"
done

# 5) idempotent: running again copies nothing
if "$novo" sync | grep -q '^copia '; then falha "o 2o sync ainda copiou arquivo (nao e' idempotente)"; fi

echo "upgrade-real: OK (${v_velho} -> ${v_novo})"

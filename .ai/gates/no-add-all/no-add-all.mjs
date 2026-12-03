// no-add-all — REFUSES broad `git add` (and `git commit -a`) in the agent's Bash, via PreToolUse.
//
// WHY (R1): the checkout is SHARED — several workers commit in the same tree. A
// `git add -A`/`git add .`/`git commit -a` carries the file of ANOTHER front (01/10: the README of
// one worker went into another's commit). The POP requires an explicit pathspec; this guard is the
// version IN CODE of that rule. `git add -f` goes into the same list: it goes through the
// .gitignore, and that is how `.cache/` ended up in main 3x on 02/10 (INV-CACHE).
//
// Hook contract (same as the `.ai/guards/` guards): stdin = harness JSON
// {hook_event_name, tool_name, tool_input:{command}}; exit 2 = block (stderr = reason);
// FAILS OPEN on a bad payload (a safety belt, not a barrier).
//
// Ported from segtools' `tools/method/worker/worker-destructive-guard.mjs` — ONLY the broad
// add/commit family. The rules that depend on segtools' topology (docker volumes,
// DROP/TRUNCATE, lane gate, .cache/ path) were left out on purpose: that belongs to the
// project, not to the catalog.
import { soComando } from '../lib-comando.mjs'
import fs from 'node:fs'
import path from 'node:path'

/** [regex, name, what to do instead]. */
export const REGRAS = [
  [/\bgit\s+add\b[^;&|\n]*\s(-A|--all|-u|--update|\.(?=\s|$|;)|:\/(?=\s|$))/, 'git add amplo', 'adicione os SEUS arquivos pelo nome: `git add -- <arquivo>...`'],
  [/\bgit\s+add\s*(\.|-A|--all)?\s*$/, 'git add amplo', 'adicione os SEUS arquivos pelo nome: `git add -- <arquivo>...`'],
  [/\bgit\s+add\b[^;&|\n]*\s(-f|--force|-[a-zA-Z]*f[a-zA-Z]*)(?=\s|$)/, 'git add -f', 'o arquivo esta no .gitignore de proposito: nao commite; se precisa versionar, mova para fora do ignorado'],
  [/\bgit\s+commit\b[^;&|\n]*\s(-[a-zA-Z]*a[a-zA-Z]*|--all)(?=\s|$)/, 'git commit -a', 'commit com pathspec: `git commit -F <msg> -- <arquivo>...`'],
]

/** First violated rule: {nome, dica, trecho} or null. */
export function achar(comando) {
  if (typeof comando !== 'string' || !comando.trim()) return null
  comando = soComando(comando)
  for (const [re, nome, dica] of REGRAS) {
    const m = comando.match(re)
    if (m) return { nome, dica, trecho: m[0].trim() }
  }
  return null
}

const mensagem = (a) =>
  [
    `ADD AMPLO BARRADO: \`${a.trecho}\` (${a.nome}).`,
    '',
    "O checkout e' compartilhado: isto levaria o arquivo de OUTRA frente para o seu commit.",
    `No lugar: ${a.dica}.`,
    '',
  ].join('\n')

const lerPayload = () => {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
  } catch {
    return null
  }
}

// Only runs as a hook; the test imports `achar` without triggering the stdin read.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const payload = lerPayload()
  const cmd = payload?.tool_input?.command
  if (!payload || payload.hook_event_name !== 'PreToolUse' || payload.tool_name !== 'Bash' || !cmd) process.exit(0)
  const achado = achar(cmd)
  if (!achado) process.exit(0)
  process.stderr.write(mensagem(achado))
  process.exit(2)
}

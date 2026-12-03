// prod-guard — BLOCKS a command that CHANGES production without the owner's direct order, via PreToolUse.
//
// DOCTRINE B1.4 (11/10 release plan): "nothing in production changes without the owner's direct order".
// Applies to what RECREATES/changes state on the production host: `docker compose up/down/restart`,
// `docker stack deploy`, `systemctl restart/stop`, `kubectl apply/delete/rollout restart`,
// `helm upgrade/install/uninstall` — and the manual rollback of a deploy. The owner authorizes with the
// flag `TARS_PROD_ORDER=1` (or the order date in `TARS_PROD_ORDER=<text>`), which travels in the
// command line itself; without it, the command does NOT run.
//
// WHY (R1): a `compose up` without an order takes down the stack the owner administers and the agent does not
// know how to raise it back — the guard is the rule's version IN CODE, and the explicit escape records WHO
// ordered it. READING (`up -d --dry-run`, `docker ps`, `curl`) is not blocked: only the change.
//
// Hook contract (same as the `.ai/guards/` guards and `no-add-all`): stdin = harness JSON
// {hook_event_name, tool_name, tool_input:{command}}; exit 2 = block (stderr = reason);
// FAILS OPEN on a bad payload (a safety belt, not a barrier).
import { devCompose, soComando } from '../lib-comando.mjs'
import fs from 'node:fs'
import path from 'node:path'

/** Flags that declare the owner's direct order. Any one present releases the command. */
export const ORDEM = /\bTARS_PROD_ORDER\s*=\s*\S+/

/**
 * [regex, name, what to do instead]. Only what CHANGES state in production; reading stays
 * out. `compose up -d` recreates a container; `compose config`/`ps`/`pull` do not.
 */
export const REGRAS = [
  [/\bdocker(-|\s+)compose\b[^;&|]*\b(up|down|restart|rm|stop|kill)\b/, 'docker compose muda producao', 'peca a ordem ao dono e reenvie com `TARS_PROD_ORDER=<data/motivo> <comando>`'],
  [/\bdocker\s+stack\s+(deploy|rm|ps\s+--?\w*\s*deploy)?[^;&|]*/, 'docker stack deploy', 'peca a ordem ao dono e reenvie com `TARS_PROD_ORDER=<data/motivo> <comando>`'],
  [/\bsystemctl\s+(restart|stop|start|reload|disable|mask|kill)\b/, 'systemctl muda servico do host', 'peca a ordem ao dono; leitura (`status`, `is-active`) nao precisa'],
  [/\bkubectl\s+(apply|delete|replace|patch|scale|rollout\s+restart|drain|cordon)\b/, 'kubectl muda o cluster', 'peca a ordem ao dono e reenvie com `TARS_PROD_ORDER=<data/motivo> <comando>`'],
  [/\bhelm\s+(upgrade|install|uninstall|rollback)\b/, 'helm muda o release', 'peca a ordem ao dono e reenvie com `TARS_PROD_ORDER=<data/motivo> <comando>`'],
  [/\bgit\s+push\b[^;&|]*\s(-f|--force(-with-lease)?)(?=\s|$)/, 'force-push reescreve o remoto', 'force-push precisa de ordem direta do dono: `TARS_PROD_ORDER=<motivo> git push --force ...`'],
]

/** First violated rule: {nome, dica, trecho} or null. With the owner's order, it never violates. */
export function achar(comando, env = {}) {
  comando = soComando(String(comando ?? ''))
  if (typeof comando !== 'string' || !comando.trim()) return null
  const temOrdem = ORDEM.test(comando) || ORDEM.test(env.TARS_PROD_ORDER ?? '')
  if (temOrdem) return null
  for (const [re, nome, dica] of REGRAS) {
    const m = comando.match(re)
    if (m && nome.startsWith('docker compose') && devCompose(comando)) continue
    if (m) return { nome, dica, trecho: m[0].trim() }
  }
  return null
}

const mensagem = (a) =>
  [
    `PROD BARRADO: \`${a.trecho}\` (${a.nome}).`,
    '',
    'Nada em producao muda sem a ORDEM DIRETA DO DONO (doutrina B1.4).',
    `No lugar: ${a.dica}.`,
    'A ordem viaja na linha do comando: `TARS_PROD_ORDER=2026-10-11 docker compose up -d`.',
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

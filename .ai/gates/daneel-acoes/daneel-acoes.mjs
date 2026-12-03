// daneel-acoes — charges Daneel's 3 STOP CONDITIONS that only existed as prose in the
// skill (`daneel/stop-conditions`): force-push, push to a PUBLIC repo and vault write.
// Without a gate, "stop and report" was a written order without proof that fails (named debt in
// `.ai/doctrines.toml`); here it becomes a PreToolUse hook that BLOCKS the command before the damage.
//
// WHY (R1): it is the same mechanism as `no-add-all` — the checkout is shared and the agent
// does not decide about itself. The DHO (doctrine of Daneel's actions) requires an EXPRESS ORDER from the owner for
// the three: force-push rewrites history (INV: `HuldLabs/.github` only went out through an AUTHORIZED
// force-push — `HANDOFF.md:22`); a public repo already received an undue commit; `op item edit`
// writes to the vault and the SA day to day is for READING.
//
// Hook contract (same as the `.ai/guards/` guards): stdin = harness JSON
// {hook_event_name, tool_name, tool_input:{command}}; exit 2 = block (stderr = reason);
// FAILS OPEN on a bad payload (a safety belt, not a barrier).
//
// OVERRIDE: only the OPERATOR, per invocation — `DANEEL_ALLOW=1 <cmd>`. An agent setting the variable
// on its own is exactly the behavior this hook exists to prevent (same
// rule as `block-destructive-commands`).
import { soComando } from '../lib-comando.mjs'
import fs from 'node:fs'
import path from 'node:path'

/** [regex, name, what to do instead]. The three stop conditions + the mandatory `-T`. */
export const REGRAS = [
  [
    /\bgit\s+push\b[^;&|]*(\s--force(-with-lease)?\b|\s-f(?=\s|$)|\s\+[^\s;&|]+|\s--mirror\b)/,
    'force-push',
    'force-push reescreve historia — exige ORDEM EXPRESSA do dono (HANDOFF.md:22). Sem ordem: pare e reporte.',
  ],
  [
    /\bgh\s+repo\s+(create|edit)\b[^;&|]*(--public\b|\s--visibility[= ]public\b)/,
    'repo publico',
    'publicar repo PUBLICO exige aprovacao — consulte a visibilidade ANTES. Sem ordem: pare e reporte.',
  ],
  [
    /\bgh\s+repo\s+edit\b[^;&|]*--visibility[= ]public\b/,
    'tornar repo publico',
    'tornar repo existente PUBLICO exige aprovacao do dono. Sem ordem: pare e reporte.',
  ],
  [
    /\bop\s+item\s+(edit|create|delete)\b/,
    'escrita no cofre',
    'escrever no cofre exige ORDEM EXPRESSA (a SA no dia a dia e de LEITURA — op read apenas). Sem ordem: pare e reporte.',
  ],
  [
    /\btars\s+secrets\s+set\b/,
    'escrita no cofre (tars secrets set)',
    'escrever segredo exige ORDEM EXPRESSA. Sem ordem: pare e reporte.',
  ],
]

/** OPERATOR override: `DANEEL_ALLOW=1` on the line (the agent never decides). */
export const OVERRIDE_VAR = 'DANEEL_ALLOW'

/** Blocks if the command matches any stop condition. Returns the reason, or null. */
export function julga(command) {
  const cmd = soComando(String(command ?? ''))
  if (!cmd.trim()) return null
  if (new RegExp(`(^|[\\s;])(export\\s+)?${OVERRIDE_VAR}=1([\\s;]|$)`).test(cmd)) return null
  if (new RegExp(`(^|[\\s;])env\\s[^;]*${OVERRIDE_VAR}=1`).test(cmd)) return null
  for (const [re, nome, dica] of REGRAS) {
    if (re.test(cmd)) return `BLOCKED (daneel: ${nome}): ${dica}\nOverride (so' o OPERADOR, por invocacao): ${OVERRIDE_VAR}=1 <cmd>`
  }
  return null
}

// --- CLI (same contract as PreToolUse) ------------------------------------
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const lerPayload = () => {
    try {
      return JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
    } catch {
      return null // FAILS OPEN: unreadable payload = safety belt, not a barrier
    }
  }
  const payload = lerPayload()
  const cmd = payload?.tool_input?.command
  if (!payload || payload.hook_event_name !== 'PreToolUse' || !['Bash', 'PowerShell'].includes(payload.tool_name) || !cmd) process.exit(0)
  const motivo = julga(cmd)
  if (motivo) {
    process.stderr.write(motivo + '\n')
    process.exit(2)
  }
  process.exit(0)
}

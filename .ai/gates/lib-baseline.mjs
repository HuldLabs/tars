// BASELINE applier for the gates (item B3.3).
//
// The gate collects the findings and, before failing, asks the baseline: was this finding ALREADY adopted
// debt? If so (same `file:line` AND same snippet hash), it stays EXEMPT; the exit is
// decided only by what is NEW. It is what allows adopting a gate in a repo with debt without becoming
// the "all red" that teaches everyone to use `--no-verify`.
//
// Lives next to the gates (`.ai/gates/lib-baseline.mjs`) because the gate runs as a program and cannot
// depend on `tools/framework/`: in the consumer the catalog is not in the PATH. RELATIVE
// import (`./lib-baseline.mjs`) — the gate and the lib travel together in `tars sync`.
//
// Fail-closed: baseline ABSENT, UNREADABLE or with a hash that does not match = the finding FAILS. Never the
// opposite: a baseline that exempts what it should not is the false green the doctrine forbids.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const BASELINE_FILE = '.ai/gates-baseline.json'
export const BASELINE_HASH_PATTERN = /^[a-f0-9]{16}$/

/** The exempt snippet's hash. `\r\n` normalized so the same snippet ties the same exemption on
 *  Windows and on Linux (the parity incident class). */
export function hashTrecho(trecho) {
  return createHash('sha256').update(String(trecho).replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)
}

/** The canonical key of a finding: `file:line` (the column, if any, goes out). Pure. */
export function chaveDe(achado) {
  const s = String(achado).trim()
  const m = /^(.*?):(\d+)(?::\d+)?$/.exec(s)
  return m ? `${m[1]}:${m[2]}` : s
}

/**
 * Splits findings into `{ novos, isentos }` by gate key and current snippet hash.
 * The api-contract adoption contract (api-contract/GATE.md) requires both; without a
 * snippet reader or a valid hash the finding remains new. Pure.
 */
export function filtrar(achados, base, { trechoDe = null } = {}) {
  const porChave = new Map((base ?? []).filter((item) => item).map(({ key, hash }) => [key, hash]))
  const novos = []
  const isentos = []
  for (const a of achados) {
    const key = chaveDe(a)
    const esperado = porChave.get(key)
    if (trechoDe && typeof esperado === 'string' && BASELINE_HASH_PATTERN.test(esperado) &&
        hashTrecho(trechoDe(key)) === esperado) isentos.push(a)
    else novos.push(a)
  }
  return { novos, isentos }
}

/**
 * Reads the baseline for one gate. Commit callers select the index so an
 * unstaged exemption cannot change the verdict (see lib-staged.mjs).
 * An absent or unreadable baseline leaves every finding chargeable.
 */
export function baseDoGate(project, gate, { indexed = false } = {}) {
  try {
    const contents = indexed
      ? readIndexedBaseline(project)
      : readFileSync(join(project, BASELINE_FILE), 'utf8')
    const entries = JSON.parse(contents)?.gates?.[gate]
    return Array.isArray(entries) ? entries : []
  } catch {
    return []
  }
}

/** Returns an empty baseline when Git cannot provide an indexed blob. */
function readIndexedBaseline(project) {
  const result = spawnSync('git', ['show', `:./${BASELINE_FILE}`], { cwd: project, encoding: 'utf8' })
  return result.status === 0 && !result.error ? result.stdout : '{}'
}

/**
 * Applies the baseline and returns `{ novos, isentos, base }`. `gate` is the name in the file
 * (`TARS_GATE`); `project` is `TARS_PROJECT`. Shortcut for the gates' standard header.
 */
export function aplicarBase(achados, { project, gate, trechoDe = null, indexed = false } = {}) {
  const base = baseDoGate(project, gate, { indexed })
  return { ...filtrar(achados, base, { trechoDe }), base }
}

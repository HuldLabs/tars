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
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const BASELINE_FILE = '.ai/gates-baseline.json'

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
 * Splits `achados` into `{ novos, isentos }`. `trechoDe(key)` (optional) returns the line text
 * to tie the hash; without it — or with an empty hash in the baseline — the exemption counts only by key.
 *
 * `base` is only the GATE's list (`{ key, hash }[]`), not the whole file: whoever reads the file is
 * `baseDoGate`. Pure.
 */
export function filtrar(achados, base, { trechoDe = null } = {}) {
  const porChave = new Map((base ?? []).map((i) => [i.key, i.hash ?? '']))
  const novos = []
  const isentos = []
  for (const a of achados) {
    const key = chaveDe(a)
    if (!porChave.has(key)) { novos.push(a); continue }
    const esperado = porChave.get(key)
    if (!trechoDe || !esperado) { isentos.push(a); continue }
    if (hashTrecho(trechoDe(key)) === esperado) isentos.push(a)
    else novos.push(a) // the snippet changed: the exemption drops and the gate charges again
  }
  return { novos, isentos }
}

/** The baseline list for ONE gate, from the PROJECT file. Absent/unreadable = `[]` (charges everything). */
export function baseDoGate(project, gate) {
  const f = join(project, BASELINE_FILE)
  if (!existsSync(f)) return []
  try {
    const j = JSON.parse(readFileSync(f, 'utf8'))
    const lista = j?.gates?.[gate]
    return Array.isArray(lista) ? lista : []
  } catch {
    return []
  }
}

/**
 * Applies the baseline and returns `{ novos, isentos, base }`. `gate` is the name in the file
 * (`TARS_GATE`); `project` is `TARS_PROJECT`. Shortcut for the gates' standard header.
 */
export function aplicarBase(achados, { project, gate, trechoDe = null } = {}) {
  const base = baseDoGate(project, gate)
  return { ...filtrar(achados, base, { trechoDe }), base }
}

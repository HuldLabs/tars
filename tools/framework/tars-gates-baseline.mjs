// BASELINE MODE for ADOPTION — `tars gates baseline` (Tars release plan, item B3.3
// of the gates axis: "zero result is not success").
//
// THE PROBLEM THIS SOLVES: adopting a gate in a repo that ALREADY has debt becomes an "all
// red" that nobody fixes and everyone learns to skip. `--no-verify` is born here.
// The baseline records the EXISTING violations in a VERSIONED file (`.ai/gates-baseline.json`)
// and the gate now fails ONLY what is NOT in the baseline — the new commit pays the bill, the old
// debt stays named and visible (`tars doctor` shows the size).
//
// RATCHET (the baseline only SHRINKS): a baseline violation that vanished is removed on the next write — the
// debt cannot come back. Writing (`baseline`) only adds what was already failing;
// whoever fixes never reopens. `--prune` takes out of the baseline what no longer fails.
//
// Each key has a content hash. Line-based gates hash a line. Structured gates hash the affected
// object so formatting changes cannot change what is exempt.
//
// NOT A PLACE TO HIDE VIOLATIONS: the baseline is versioned data, reviewed in PR like any
// other file. A NEW violation never enters by itself — only through the owner's explicit `baseline`.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BASELINE_FILE, BASELINE_HASH_PATTERN, chaveDe, filtrar, hashTrecho } from '../../.ai/gates/lib-baseline.mjs'
import { command, planGates, target } from './tars-hooks.mjs'
import { jsRuntime } from './tars-runtime.mjs'
import { parseToml } from './tars-sync.mjs'

export { BASELINE_FILE, chaveDe, hashTrecho }

/** Baseline format (v1). `findings` is per GATE: `{ "<gate>": [{ key, hash }] }`. */
const VERSAO = 1

// These catalog gates implement the --findings protocol. Ordinary hook exit
// codes describe policy violations and cannot serve as collection results.
const CATALOG_FINDINGS_GATES = new Set(['action-idempotent', 'api-contract', 'button-native-link', 'lint-swallow', 'source-doc'])

/** Reads the baseline from disk. Absent or corrupted = EMPTY baseline (the gate charges everything — never the
 *  opposite: an unreadable baseline that exempts would be the false green). `{}` per absent gate. */
export function lerBaseline(project) {
  const f = join(project, BASELINE_FILE)
  if (!existsSync(f)) return { versao: VERSAO, gates: {} }
  try {
    const j = JSON.parse(readFileSync(f, 'utf8'))
    if (!j || typeof j !== 'object' || typeof j.gates !== 'object' || j.gates === null) return { versao: VERSAO, gates: {} }
    return { versao: j.versao ?? VERSAO, gates: j.gates }
  } catch {
    return { versao: VERSAO, gates: {} }
  }
}

/** Writes the baseline (deterministic: gates and keys sorted — reviewable diff, no noise). */
export function gravarBaseline(project, base) {
  const gates = {}
  for (const nome of Object.keys(base.gates).sort()) {
    const itens = base.gates[nome] ?? []
    if (!itens.length) continue // gate sem divida nao entra: a base so' carrega o que existe
    gates[nome] = [...itens].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  }
  const conteudo = JSON.stringify({ versao: VERSAO, gates }, null, 2) + '\n'
  mkdirSync(join(project, '.ai'), { recursive: true })
  writeFileSync(join(project, BASELINE_FILE), conteudo, 'utf8')
  return { caminho: join(project, BASELINE_FILE), gates: Object.keys(gates).length, itens: Object.values(gates).reduce((n, l) => n + l.length, 0) }
}

/**
 * Collect findings before either baseline write path runs (api-contract/GATE.md).
 * Only a successful subprocess can report zero findings. Throw with the gate
 * name and its diagnostic so a partial collection can never reach the ratchet.
 */
function collectGateFindings(gate, { project, hook, params }) {
  const gatePath = target(project, hook, gate)
  if (!existsSync(gatePath)) throw new Error(`cannot collect findings for ${gate.nome}: missing gate at ${gatePath}`)
  const runtime = jsRuntime()
  if (!runtime) throw new Error(`cannot collect findings for ${gate.nome}: missing JS runtime`)
  const cmd = command(gatePath, hook, runtime)
  if (!cmd) throw new Error(`cannot collect findings for ${gate.nome}: no executable at ${gatePath}`)
  const result = spawnSync(cmd[0], [...cmd.slice(1), '--findings'], {
    cwd: project,
    encoding: 'utf8',
    env: {
      ...process.env, ...runtime.env, TARS_PROJECT: project, TARS_GATE: gate.nome, TARS_GATE_PARAMS: JSON.stringify(params),
    },
  })
  if (result.error || result.status !== 0 || typeof result.stdout !== 'string') {
    const reason = result.error?.message ?? (result.signal ? `signal ${result.signal}` : `exit ${result.status}`)
    throw new Error(`cannot collect findings for ${gate.nome}: ${reason}\n${result.stderr ?? ''}`.trimEnd())
  }
  const findings = new Map()
  for (const line of result.stdout.split(/\r?\n/)) {
    const finding = parseFinding(line.trim(), gate.nome)
    // A local gate that ignores --findings can print success text. Only project files count.
    if (!finding) continue
    if (existsSync(join(project, finding.file))) findings.set(finding.key, finding.hash)
    else if (finding.structured) {
      throw new Error(`cannot collect findings for ${gate.nome}: finding ${finding.key} names a missing file ${finding.file}`)
    }
  }
  return findings
}

/** Reject malformed structured findings instead of accepting an exemption without a hash. */
function parseFinding(line, gateName) {
  if (!line) return null
  if (!line.startsWith('{')) {
    const key = chaveDe(line)
    return { key, file: key.replace(/:\d+$/, ''), structured: false }
  }
  let record
  try {
    record = JSON.parse(line)
  } catch (error) {
    throw new Error(`cannot collect findings for ${gateName}: invalid JSON finding: ${error.message}`)
  }
  const { key, file, hash } = record ?? {}
  if (typeof key === 'string' && key && typeof file === 'string' && file &&
      typeof hash === 'string' && BASELINE_HASH_PATTERN.test(hash)) return { key, file, hash, structured: true }
  throw new Error(`cannot collect findings for ${gateName}: structured findings require key, file and a valid hash`)
}

/** Reads the `arquivo:linha` line from disk to tie the snippet HASH. Error or a vanished file
 *  returns '' — the exemption drops (the gate charges again), never the opposite. */
export function lerLinha(project, key) {
  const m = /^(.*?):(\d+)$/.exec(key)
  if (!m) return ''
  try {
    return readFileSync(join(project, m[1]), 'utf8').split(/\r?\n/)[Number(m[2]) - 1] ?? ''
  } catch {
    return ''
  }
}

/** Collects the findings of ALL gates declared in the project (for `baseline`). Reads the
 *  manifest (`.ai/tars.toml`) and runs each gate in `--findings` mode; returns, per gate,
 *  `{ achados, hashDe }` — the findings and their content hashes. */
export function coletarProjeto(project) {
  const manifest = lerManifesto(project)
  const coleta = {}
  for (const hook of ['pre-commit', 'commit-msg', 'pre-push']) {
    for (const gate of planGates(manifest, hook)) {
      if (gate.origem === 'base' && !CATALOG_FINDINGS_GATES.has(gate.nome)) continue
      const params = manifest.gates?.params?.[gate.nome] ?? {}
      const findings = collectGateFindings(gate, { project, hook, params })
      if (!findings.size) continue
      coleta[gate.nome] = {
        achados: [...findings.keys()],
        hashDe: (key) => findings.get(key) ?? hashTrecho(lerLinha(project, key)),
      }
    }
  }
  return coleta
}

/** The project manifest is `.ai/tars.toml` (same reading as `tars hooks`). */
function lerManifesto(project) {
  const f = join(project, '.ai', 'tars.toml')
  try {
    return parseToml(readFileSync(f, 'utf8'))
  } catch (error) {
    throw new Error(`cannot read baseline manifest ${f}: ${error.message}`)
  }
}

/** Uses the same content check as the gate and includes the number of findings. */
export function filtrarPorBase(achados, baseGate, options) {
  return { ...filtrar(achados, baseGate, options), total: achados.length }
}

/** Consolidates findings into a baseline per gate using hashes or hashing the snippets supplied by the caller. */
export function consolidar(coleta) {
  const gates = {}
  for (const [nome, { achados, hashDe, trechoDe }] of Object.entries(coleta)) {
    gates[nome] = achados.map((a) => {
      const key = chaveDe(a)
      return { key, hash: hashDe?.(key) ?? (trechoDe ? hashTrecho(trechoDe(key)) : '') }
    })
  }
  return { versao: VERSAO, gates }
}

/** RATCHET: takes out of the baseline what NO LONGER fails. The baseline only shrinks — a fix does not
 *  reopen the exemption, and the debt cannot come back through the back door. Pure. */
export function podar(base, coleta) {
  const gates = {}
  for (const [nome, itens] of Object.entries(base.gates ?? {})) {
    const vivos = new Set((coleta[nome]?.achados ?? []).map(chaveDe))
    const restantes = (itens ?? []).filter((i) => vivos.has(i.key))
    if (restantes.length) gates[nome] = restantes
  }
  return { versao: VERSAO, gates }
}

/** The size of the debt per gate, so `tars doctor` shows what the baseline hides. */
export function divida(project) {
  const base = lerBaseline(project)
  const linhas = Object.entries(base.gates)
    .map(([gate, itens]) => ({ gate, n: itens.length }))
    .sort((a, b) => b.n - a.n)
  return { linhas, total: linhas.reduce((s, l) => s + l.n, 0) }
}

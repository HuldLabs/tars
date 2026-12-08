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
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { command, planGates, target } from './tars-hooks.mjs'
import { jsRuntime } from './tars-runtime.mjs'
import { parseToml } from './tars-sync.mjs'

/** The file name, at the project root. Versioned on purpose (the diff is the review). */
export const BASELINE_FILE = '.ai/gates-baseline.json'

/** Baseline format (v1). `findings` is per GATE: `{ "<gate>": [{ key, hash }] }`. */
const VERSAO = 1

/** The hash of the exempt SNIPPET — the content anchor (the line alone is not enough). Pure. */
export function hashTrecho(trecho) {
  // `\r\n` normalized: the same snippet on Windows and on Linux must tie the SAME exemption,
  // otherwise the baseline migrates by itself between platforms (the class of the parity incident).
  return createHash('sha256').update(String(trecho).replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)
}

/** The canonical key of a finding: `arquivo:linha`. The gate may emit `arquivo:linha:col`. */
export function chaveDe(achado) {
  const s = String(achado).trim()
  const m = /^(.*?):(\d+)(?::\d+)?$/.exec(s)
  return m ? `${m[1]}:${m[2]}` : s
}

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

/** One --findings run. Each output line holds file:line or a JSON record with file, key and hash.
 * Returns a map of finding keys to any hashes precomputed by the gate. */
function collectGateFindings(gate, { project, hook, params }) {
  const findings = new Map()
  const dir = target(project, hook, gate)
  if (!existsSync(dir)) return findings
  const runtime = jsRuntime()
  if (!runtime) return findings
  const cmd = command(dir, hook, runtime)
  if (!cmd) return findings
  const result = spawnSync(cmd[0], [...cmd.slice(1), '--findings'], {
    cwd: project,
    encoding: 'utf8',
    env: {
      ...process.env, ...runtime.env, TARS_PROJECT: project, TARS_GATE: gate.nome, TARS_GATE_PARAMS: JSON.stringify(params),
    },
  })
  if (result.status !== 0 || typeof result.stdout !== 'string') return findings
  for (const line of result.stdout.split(/\r?\n/)) {
    const finding = parseFinding(line.trim())
    // A local gate that ignores --findings can print success text. Only project files count.
    if (finding && existsSync(join(project, finding.file))) findings.set(finding.key, finding.hash)
  }
  return findings
}

/** Reject malformed structured findings instead of accepting an exemption without a hash. */
function parseFinding(line) {
  if (!line) return null
  if (!line.startsWith('{')) {
    const key = chaveDe(line)
    return { key, file: key.replace(/:\d+$/, '') }
  }
  try {
    const { key, file, hash } = JSON.parse(line)
    if (typeof key === 'string' && key && typeof file === 'string' && file &&
      typeof hash === 'string' && /^[a-f0-9]{16}$/.test(hash)) return { key, file, hash }
  } catch {
    return null
  }
  return null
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
  if (!existsSync(f)) return { gates: {} }
  try {
    return parseToml(readFileSync(f, 'utf8'))
  } catch {
    return { gates: {} }
  }
}

/** Splits what the gate found into `novos` (fails) x `isentos` (is in the baseline, with equal hash).
 *
 *  `achados` is the list `<arquivo>:<linha>`; `trechoDe` is optional and returns the text of the line
 *  to tie the hash. Without `trechoDe`, the hash is empty and the exemption holds only by the key — degraded
 *  mode, never the default.
 *
 *  Pure: writes nothing. The gate decides the exit by `novos.length`. */
export function filtrarPorBase(achados, baseGate, { trechoDe = null } = {}) {
  const porChave = new Map((baseGate ?? []).map((i) => [i.key, i.hash ?? '']))
  const novos = []
  const isentos = []
  for (const a of achados) {
    const key = chaveDe(a)
    if (!porChave.has(key)) {
      novos.push(a)
      continue
    }
    const esperado = porChave.get(key)
    if (!trechoDe || !esperado) {
      isentos.push(a)
      continue
    }
    // The hash ties the exemption to the CONTENT: the snippet changed, the exemption drops and the gate charges again.
    const atual = hashTrecho(trechoDe(key))
    if (atual === esperado) isentos.push(a)
    else novos.push(a)
  }
  return { novos, isentos, total: achados.length }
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

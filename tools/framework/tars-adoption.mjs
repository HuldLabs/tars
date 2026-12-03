// `.ai/adoption.lock`: the proof, step by step, that a repo adopted Tars. `tars check` requires it.
//
// Model: npm's lockfile (declared x locked x installed; `npm ci` refuses divergence), cargo-vet (a human decision is
// data, bound to the content it was made on) and build caches (a result is valid while its inputs do not change).
//   prove  (`tars adopt --prove`)  runs every probe for real and writes the lock only if ALL pass
//   check  (`tars check`)          cheap: every required step is locked, passed, and its inputs are unchanged
//   verify (`tars adopt --verify`) re-runs the probes and writes nothing: the lock is text and can be forged, so this
//                                  is what CI runs; a forged entry fails here
// What it does NOT prove: that the agent understood what it read. Decisions carry a reason, the hash of the card and
// a file of the repo as evidence, so a reviewer has something concrete to refuse.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { adopt, lerManifest } from './tars-adopt.mjs'
import { lerDecisoes } from './tars-catalog.mjs'
import { command } from './tars-hooks.mjs'
import { jsRuntime } from './tars-runtime.mjs'

export const ADOPTION_LOCK = '.ai/adoption.lock'
const TOML = '.ai/tars.toml'
const LOCK = '.ai/tars.lock'
const DECISIONS = '.ai/catalogo-decisoes.json'
const MIN_REASON = 20

const pass = (detail) => ({ ok: true, detail })
const fail = (detail) => ({ ok: false, detail })
const all = (...results) => results.find((r) => !r.ok) ?? pass(results.map((r) => r.detail).join(' · '))
const gatesOf = (manifest, hook) => manifest?.gates?.[hook] ?? []

/** A tars command that must end in 0. */
function mustExitZero(c, ...cmd) {
  const r = c.run(cmd)
  const last = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split(/\r?\n/).at(-1) ?? ''
  const detail = `tars ${cmd.join(' ')}: exit ${r.status} · ${last}`
  return r.status === 0 ? pass(detail) : fail(detail)
}

/** Items of `tars adopt` that must be ok, or a warning whose reason is written. */
function adoptItems(c, ...ids) {
  const open = c.adopt.itens.filter((i) => ids.includes(i.id) && i.estado !== 'ok' && !i.decidido)
  return open.length ? fail(open.map((i) => `${i.id}: ${i.detalhe} -> ${i.comando}`).join('; ')) : pass(ids.join(', '))
}

/** Feeds a base gate with a violation: it must reject, and a crash does not count as rejecting. */
function gateRejects(c, gate, args, input) {
  const dir = join(c.root, '.ai/base/gates', gate)
  if (!existsSync(dir)) return fail(`${gate}: missing in .ai/base/gates`)
  const runtime = jsRuntime()
  const cmd = runtime && command(dir, 'pre-commit', runtime)
  if (!cmd) return fail(`${gate}: no runnable entry`)
  const env = { ...process.env, ...runtime.env, TARS_PROJECT: c.root }
  const r = spawnSync(cmd[0], [...cmd.slice(1), ...args], { cwd: c.root, input, encoding: 'utf8', env })
  if (r.status === null || /ERR_MODULE_NOT_FOUND|SyntaxError|ReferenceError|TypeError/.test(r.stderr ?? '')) {
    return fail(`${gate}: crashed (${(r.stderr ?? '').trim().split('\n')[0]})`)
  }
  return r.status === 0 ? fail(`${gate}: accepted the violation`) : pass(`${gate}: rejected the violation (exit ${r.status})`)
}

/** A decision about the repo: a reason and an evidence file that exists (bound by hash in the lock). */
function decided(c, id) {
  const d = c.decisions[`adopt/${id}`]
  if (String(d?.porque ?? '').trim().length < MIN_REASON) return fail(`missing "adopt/${id}" with \`porque\` in ${DECISIONS}`)
  if (!d.evidencia || !existsSync(join(c.root, d.evidencia))) return fail(`"adopt/${id}" without \`evidencia\` (a file of the repo)`)
  return pass(`${d.porque} (${d.evidencia})`)
}
const evidenceOf = (c, id) => c.decisions[`adopt/${id}`]?.evidencia

/** The commit-msg hook of this repo must refuse a message outside the standard. */
function hooksReject(c) {
  const base = adoptItems(c, 'hooks')
  if (!gatesOf(c.manifest, 'commit-msg').includes('commit-msg')) return all(base, fail('gate commit-msg not declared'))
  const dir = mkdtempSync(join(tmpdir(), 'tars-adoption-'))
  try {
    const message = join(dir, 'message')
    writeFileSync(message, 'message outside the standard\n')
    const r = c.run(['hooks', 'commit-msg', message])
    return all(base, r.status ? pass('commit-msg rejected a bad message') : fail('commit-msg accepted a bad message'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** With the placement gate, the repo also says what each kind of file is (taxonomy); without it, why not. */
function placement(c) {
  const why = decided(c, 'placement')
  if (!gatesOf(c.manifest, 'pre-commit').includes('colocacao-arquivo')) return why
  const matrix = String(c.manifest.gates.params?.['colocacao-arquivo']?.matriz)
  return all(why, gateRejects(c, 'colocacao-arquivo', ['--matriz', matrix, '--arquivos', 'no-family-here/x.xyz']))
}

/** Without a vault section the tree must have no vault reference at all. */
function vault(c) {
  if (c.manifest?.secrets) return mustExitZero(c, 'secrets', 'check')
  const exclude = [':!.ai/base', ':!*.md', ':!.claude', ':!.agents', ':!.opencode']
  const r = spawnSync('git', ['grep', '-lE', 'op://[A-Za-z0-9]', '--', ...exclude], { cwd: c.root, encoding: 'utf8' })
  if (r.status === 0) return fail(`no vault section, but vault references in ${r.stdout.trim().split('\n').slice(0, 3).join(', ')}`)
  if (r.status !== 1) return fail(`git grep did not run: ${r.stderr}`)
  return adoptItems(c, 'secrets')
}

/** Declared agent gates must be wired in the harness and must bite. */
function agentGates(c) {
  const gates = c.manifest?.tars?.agent_gates ?? []
  if (!gates.length) return decided(c, 'agent-gates')
  const settings = join(c.root, '.claude/settings.json')
  const wired = existsSync(settings) ? readFileSync(settings, 'utf8') : ''
  const loose = gates.filter((g) => !wired.includes(g))
  if (loose.length) return fail(`declared but not wired in .claude/settings.json: ${loose.join(', ')}`)
  if (!gates.includes('no-add-all')) return pass(gates.join(', '))
  const call = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git add -A' } }
  const file = join(c.root, '.ai/base/gates/no-add-all/no-add-all.mjs')
  if (!existsSync(file)) return fail('no-add-all: missing in .ai/base/gates')
  const runtime = jsRuntime()
  const [bin] = command(join(c.root, '.ai/base/gates/no-add-all'), 'pre-commit', runtime)
  const r = spawnSync(bin, [file], { cwd: c.root, input: JSON.stringify(call), encoding: 'utf8', env: { ...process.env, ...runtime.env } })
  return r.status === 2 ? pass('no-add-all blocked `git add -A`') : fail(`no-add-all did not block \`git add -A\` (exit ${r.status})`)
}

/** Steps of docs/adocao.md §3 and docs/avaliar-catalogo.md, in order. Every one is required. */
export const STEPS = [
  { id: 'manifest', inputs: () => [TOML], probe: (c) => adoptItems(c, 'manifesto') },
  { id: 'catalog', inputs: () => [TOML, LOCK, DECISIONS], probe: (c) => mustExitZero(c, 'catalog') },
  { id: 'base', inputs: () => [TOML, LOCK], probe: (c) => all(adoptItems(c, 'base'), mustExitZero(c, 'check', '--no-proof')) },
  { id: 'own-rules', inputs: (c) => [DECISIONS, evidenceOf(c, 'own-rules')], probe: (c) => decided(c, 'own-rules') },
  { id: 'git-hooks', inputs: () => [TOML, '.githooks'], probe: hooksReject },
  {
    id: 'placement',
    inputs: (c) => [TOML, c.manifest?.gates?.params?.['colocacao-arquivo']?.matriz, evidenceOf(c, 'placement')],
    probe: placement,
  },
  { id: 'baseline', inputs: () => [TOML], probe: (c) => adoptItems(c, 'baseline') },
  { id: 'vault', inputs: () => [TOML, DECISIONS], probe: vault },
  { id: 'identity', inputs: () => [TOML, DECISIONS], probe: (c) => (c.manifest?.identity ? pass('[identity] declared') : decided(c, 'identity')) },
  {
    id: 'memory',
    inputs: () => [TOML],
    probe: (c) => all(adoptItems(c, 'memoria', 'backlog'), mustExitZero(c, 'memory', 'audit'), mustExitZero(c, 'handoff', 'check')),
  },
  { id: 'boot', inputs: () => [TOML, LOCK, '.ai/context-digest.txt'], probe: (c) => adoptItems(c, 'boot', 'runtime', 'cache-fora-do-git') },
  { id: 'agent-gates', inputs: () => [TOML, '.claude/settings.json'], probe: agentGates },
  { id: 'doctrines', inputs: () => [TOML, LOCK], probe: (c) => all(adoptItems(c, 'doutrinas', 'gates-locais'), mustExitZero(c, 'doctor')) },
]

function hashPath(h, root, rel) {
  const p = join(root, rel)
  if (!existsSync(p)) h.update(`${rel}\0absent\0`)
  else if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) hashPath(h, root, `${rel}/${f}`)
  else h.update(`${rel}\0`).update(readFileSync(p)).update('\0')
}

/** Context of a run. `run` executes a tars command in this repo. */
export const context = (root, run) => ({
  root,
  run,
  manifest: lerManifest(root).manifest,
  decisions: lerDecisoes(root),
  adopt: adopt({ project: root }),
})

export function inputsHash(c, step) {
  const h = createHash('sha256')
  for (const rel of step.inputs(c).filter(Boolean)) hashPath(h, c.root, rel)
  return `sha256-${h.digest('hex').slice(0, 32)}`
}

function readLock(root) {
  const f = join(root, ADOPTION_LOCK)
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}

/** `tars check`: the required steps without a valid proof. Cheap, runs no probe. */
export function unproven(root) {
  let lock
  try {
    lock = readLock(root)
  } catch (e) {
    return [`${ADOPTION_LOCK} unreadable: ${e.message}`]
  }
  const c = context(root, null)
  return STEPS.flatMap((s) => {
    const entry = lock?.steps?.[s.id]
    if (!entry) return [`adoption step ${s.id}: no proof`]
    if (entry.ok !== true) return [`adoption step ${s.id}: failed proof`]
    if (entry.inputs !== inputsHash(c, s)) return [`adoption step ${s.id}: stale proof (one of these changed: ${s.inputs(c).filter(Boolean).join(', ')})`]
    return []
  })
}

/** Runs every probe. Writes the lock only with `write` and only when all pass; same inputs, same file. */
export function prove({ root, run, write = true, log = console.log, now = () => new Date().toISOString() }) {
  const c = context(root, run)
  const previous = readLock(root)?.steps ?? {}
  const steps = {}
  for (const s of STEPS) {
    let r
    try {
      r = s.probe(c)
    } catch (e) {
      r = fail(`the probe crashed: ${e.message}`)
    }
    log(`${r.ok ? 'OK     ' : 'MISSING'} ${s.id.padEnd(12)} ${r.detail}`)
    const inputs = inputsHash(c, s)
    const same = previous[s.id]?.ok && previous[s.id].inputs === inputs
    steps[s.id] = !r.ok ? { ok: false } : same ? previous[s.id] : { ok: true, inputs, at: now(), evidence: r.detail.slice(0, 300) }
  }
  const missing = Object.keys(steps).filter((k) => !steps[k].ok)
  if (write && !missing.length) writeFileSync(join(root, ADOPTION_LOCK), JSON.stringify({ lockfileVersion: 1, steps }, null, 2) + '\n')
  return { ok: !missing.length, missing, steps }
}

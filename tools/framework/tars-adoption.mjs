// `.ai/adoption.lock`: the proof, step by step, that a repo adopted Tars. `tars check` requires it.
//
// Model: npm's lockfile (declared x locked x installed; `npm ci` refuses divergence), cargo-vet (a human decision is
// data, bound to the content it was made on) and build caches (a result is valid while its inputs do not change).
//   prove  (`tars adopt --prove`)  runs every probe for real and writes the lock only if ALL pass
//   check  (`tars check`)          cheap: every required step is locked, passed, and its inputs are unchanged
//   verify (`tars adopt --verify`) re-runs the probes and writes nothing: the lock is text and can be forged, so this
//                                  is what CI runs; a forged entry fails here
// A step that cannot be done yet is DEFERRED, never skipped: `adopt/<step>.defer` in the decisions, with a reason. The
// excuse is measured here, not believed, and it ends by itself:
//   empty-repo  valid while no product file is tracked; the first one makes the step required
//   until       valid until a date (at most 30 days ahead), only for steps that wait for a person, with a BACKLOG item
// Any step without `defer` in STEPS is always possible, so failing it is always a failure. "Does not apply" is not a
// deferral: it is what the probe measures (no vault reference in the tree, for example).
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
const DECISIONS = '.ai/catalog-decisions.json'
const MIN_REASON = 20
const MAX_DEFER_DAYS = 30
const DAY = 86_400_000

const pass = (detail) => ({ ok: true, detail })
const fail = (detail) => ({ ok: false, detail })
const all = (...results) => results.find((r) => !r.ok) ?? pass(results.map((r) => r.detail).join(' · '))
const gatesOf = (manifest, hook) => manifest?.gates?.[hook] ?? []

/** A tars command that must end in 0. */
function mustExitZero(c, ...cmd) {
  const r = c.run(cmd)
  // On failure, the line that says why, not whatever came last.
  const lines = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split(/\r?\n/)
  const last = (r.status && lines.findLast((l) => /FALHA|MISSING|DRIFT|pending:/.test(l))) || (lines.at(-1) ?? '')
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
  if (String(d?.because ?? '').trim().length < MIN_REASON) return fail(`missing "adopt/${id}" with \`because\` in ${DECISIONS}`)
  if (!d.evidence || !existsSync(join(c.root, d.evidence))) return fail(`"adopt/${id}" without \`evidence\` (a file of the repo)`)
  return pass(`${d.because} (${d.evidence})`)
}
const evidenceOf = (c, id) => c.decisions[`adopt/${id}`]?.evidence

/** The script of the adoption itself must reach the agent of this repo. */
const hasSkill = (c) =>
  (c.manifest?.tars?.skills ?? []).includes('tars-adoption') ? pass('skill tars-adoption declared') : fail('declare "tars-adoption" in [tars].skills: it is the script of every adoption and upgrade')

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

/** Files of the product: tracked and not documentation, Tars, harness or repo configuration. */
function productFile(root) {
  const r = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ls-files did not run: ${r.stderr}`)
  return r.stdout.split('\n').find((f) => f.includes('/') && !/^(\.|docs\/|config\/)/.test(f) && !f.endsWith('.md'))
}

/** Why the deferral of a step does not hold (null when it holds). */
function deferralProblem(root, step, defer, now) {
  if (!step.defer) return 'this step is always possible and cannot be deferred'
  if (String(defer.because ?? '').trim().length < MIN_REASON) return `defer without \`because\` (${MIN_REASON}+ characters)`
  if (step.defer === 'empty-repo') {
    const file = productFile(root)
    return file ? `the repo has product files now (${file}); the step is due` : null
  }
  const until = /^\d{4}-\d{2}-\d{2}$/.test(defer.until ?? '') ? Date.parse(`${defer.until}T23:59:59Z`) : NaN
  if (Number.isNaN(until)) return 'defer needs `until` (YYYY-MM-DD)'
  if (until < now) return `deferral ended on ${defer.until}`
  if (until - now > (MAX_DEFER_DAYS + 1) * DAY) return `deferral longer than ${MAX_DEFER_DAYS} days`
  const backlog = join(root, 'BACKLOG.md')
  if (!defer.backlog || !existsSync(backlog) || !readFileSync(backlog, 'utf8').includes(defer.backlog)) return 'defer needs `backlog`: an id that exists in BACKLOG.md'
  return null
}

/** Part of the manifest or of the decisions as an input: an unrelated edit of the file does not make the proof stale. */
const part = (label, value) => ({ label, value: JSON.stringify(value ?? null) })
const manifestPart = (c, ...path) => part(`${TOML} [${path.join('.')}]`, path.reduce((v, k) => v?.[k], c.manifest))
const decisionPart = (c, ...ids) => ids.map((id) => part(`${DECISIONS} adopt/${id}`, c.decisions[`adopt/${id}`]))
const catalogDecisions = (c) => part(`${DECISIONS} (catalog)`, Object.entries(c.decisions).filter(([k]) => !k.startsWith('adopt/')))
const labelOf = (i) => i.label ?? i

/** Steps of docs/adocao.md §3 and docs/avaliar-catalogo.md, in order. Every one is required. */
export const STEPS = [
  { id: 'manifest', inputs: () => [TOML], probe: (c) => all(adoptItems(c, 'manifesto'), hasSkill(c)) },
  { id: 'catalog', inputs: (c) => [manifestPart(c), LOCK, catalogDecisions(c)], probe: (c) => mustExitZero(c, 'catalog') },
  { id: 'base', inputs: () => [TOML, LOCK], probe: (c) => all(adoptItems(c, 'base'), mustExitZero(c, 'check', '--no-proof')) },
  {
    id: 'own-rules',
    defer: 'empty-repo',
    inputs: (c) => [...decisionPart(c, 'own-rules'), evidenceOf(c, 'own-rules')],
    probe: (c) => decided(c, 'own-rules'),
  },
  { id: 'git-hooks', inputs: (c) => [manifestPart(c, 'gates'), ...decisionPart(c, 'hooks'), '.githooks'], probe: hooksReject },
  {
    id: 'placement',
    defer: 'empty-repo',
    inputs: (c) => {
      const params = ['gates', 'params', 'colocacao-arquivo']
      const matrix = params.reduce((v, k) => v?.[k], c.manifest)?.matriz
      return [manifestPart(c, ...params), ...decisionPart(c, 'placement'), matrix, evidenceOf(c, 'placement')]
    },
    probe: placement,
  },
  { id: 'baseline', inputs: (c) => [manifestPart(c, 'gates')], probe: (c) => adoptItems(c, 'baseline') },
  { id: 'vault', defer: 'person', inputs: (c) => [manifestPart(c, 'secrets'), ...decisionPart(c, 'vault', 'secrets')], probe: vault },
  {
    id: 'identity',
    defer: 'person',
    inputs: (c) => [manifestPart(c, 'identity'), ...decisionPart(c, 'identity'), evidenceOf(c, 'identity')],
    probe: (c) => (c.manifest?.identity ? pass('[identity] declared') : decided(c, 'identity')),
  },
  {
    id: 'memory',
    inputs: (c) => [manifestPart(c, 'memory')],
    probe: (c) => all(adoptItems(c, 'memoria', 'backlog'), mustExitZero(c, 'memory', 'audit'), mustExitZero(c, 'handoff', 'check')),
  },
  {
    id: 'boot',
    inputs: (c) => [manifestPart(c, 'runtime'), manifestPart(c, 'tars'), LOCK, '.ai/context-digest.txt'],
    probe: (c) => adoptItems(c, 'boot', 'runtime', 'cache-fora-do-git'),
  },
  {
    id: 'agent-gates',
    inputs: (c) => [manifestPart(c, 'tars', 'agent_gates'), ...decisionPart(c, 'agent-gates'), '.claude/settings.json'],
    probe: agentGates,
  },
  {
    id: 'doctrines',
    inputs: (c) => [manifestPart(c, 'gates'), ...decisionPart(c, 'doutrinas', 'gates-locais'), LOCK],
    probe: (c) => all(adoptItems(c, 'doutrinas', 'gates-locais'), mustExitZero(c, 'doctor')),
  },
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
  for (const input of step.inputs(c).filter(Boolean)) {
    if (input.label) h.update(`${input.label}\0${input.value}\0`)
    else hashPath(h, c.root, input)
  }
  return `sha256-${h.digest('hex').slice(0, 32)}`
}

function readLock(root) {
  const f = join(root, ADOPTION_LOCK)
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}

/** `tars check`: what is open (fails) and what is validly deferred (warns). Cheap, runs no probe. */
export function proofStatus(root, now = Date.now()) {
  let lock
  try {
    lock = readLock(root)
  } catch (e) {
    return { open: [`${ADOPTION_LOCK} unreadable: ${e.message}`], deferred: [] }
  }
  const c = context(root, null)
  const open = []
  const deferred = []
  for (const s of STEPS) {
    const entry = lock?.steps?.[s.id]
    const label = `adoption step ${s.id}`
    if (!entry) open.push(`${label}: no proof`)
    else if (entry.deferred) {
      const defer = c.decisions[`adopt/${s.id}`]?.defer
      const problem = defer ? deferralProblem(root, s, defer, now) : 'the decision to defer is gone'
      if (problem) open.push(`${label}: ${problem}`)
      else deferred.push(`${label}: deferred (${defer.because})`)
    } else if (entry.ok !== true) open.push(`${label}: failed proof`)
    else if (entry.inputs !== inputsHash(c, s)) {
      open.push(`${label}: stale proof, not a failure of the step; inputs: ${s.inputs(c).filter(Boolean).map(labelOf).join(', ')}`)
    }
  }
  return { open, deferred }
}

/** Runs every probe. Writes the lock only with `write` and only when every step passes or is validly deferred. */
export function prove({ root, run, write = true, log = console.log, now = () => new Date().toISOString() }) {
  const c = context(root, run)
  const previous = readLock(root)?.steps ?? {}
  const steps = {}
  const missing = []
  const deferred = []
  for (const s of STEPS) {
    let r
    try {
      r = s.probe(c)
    } catch (e) {
      r = fail(`the probe crashed: ${e.message}`)
    }
    const defer = c.decisions[`adopt/${s.id}`]?.defer
    const problem = !r.ok && defer ? deferralProblem(root, s, defer, Date.now()) : null
    const postponed = !r.ok && defer && !problem
    if (problem) r = fail(`${r.detail} · ${problem}`)
    const state = r.ok ? 'OK' : postponed ? 'DEFERRED' : 'MISSING'
    log(`${state.padEnd(8)} ${s.id.padEnd(12)} ${postponed ? defer.because : r.detail}`)
    if (!r.ok && !postponed) {
      missing.push(s.id)
      continue
    }
    const inputs = inputsHash(c, s)
    const was = previous[s.id]
    if (postponed) {
      deferred.push(s.id)
      steps[s.id] = was?.deferred === defer.because ? was : { deferred: defer.because, at: now() }
    } else steps[s.id] = was?.ok && was.inputs === inputs ? was : { ok: true, inputs, at: now(), evidence: r.detail.slice(0, 300) }
  }
  if (write && !missing.length) writeFileSync(join(root, ADOPTION_LOCK), JSON.stringify({ lockfileVersion: 1, steps }, null, 2) + '\n')
  return { ok: !missing.length, missing, deferred, steps }
}

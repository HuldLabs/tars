#!/usr/bin/env node
// `tars curation` — the curation routine by POINTER (docs/CURATION.md).
//
// What it does (and only that — no reading of project content):
//   1. reads the state in `.ai/curation.json` (the pointer: last curated commit per repo);
//   2. for each NEIGHBOR repo on disk, reads only the DELTA `git log/diff <pointer>..HEAD` of the
//      knowledge paths (`.ai/memory/**`, `HANDOFF*`, `*-lessons.md`,
//      `docs/estudos/**`, `estudos/**`, `docs/adr{,_s}/**`, `docs/engineering/**`, `BACKLOG.md`);
//   3. prints what MOVED (commits + files) and what did not move (silence = already curated);
//   4. with `--advance`, writes the HEAD of each moved repo into the pointer — but ONLY those
//      explicitly read in full (`--reviewed`). A partial read (sample) does not advance:
//      advancing over a sample erases forever the delta between the sample and the full read.
//
// IDEMPOTENT by construction: with no new commit in the repos, the delta is empty and it does
// nothing. The pointer is DATA (`.ai/curation.json`), not code — the same design as
// `.ai/tars.lock`: content file, reviewable, versioned.
//
// It does NOT generalize anything by itself: reading the delta is DETERMINISTIC (git); deciding what enters
// the catalog is judgment (LLM) and remains the `tars promote` call + the record in
// `docs/CURATION.md` (origin -> destination -> situation, with "what does not enter and why").
//
// Usage:
//   node tools/framework/tars-curation.mjs [--repos <dir>] [--state <arquivo>] [--advance] [--json]
//   --repos    folder with the neighbor repos (default: the Tars sibling, `..`)
//   --state    state file (default: <tars>/.ai/curation.json)
//   --advance  advances the pointer (writes the HEAD read); without `--reviewed`, advances nothing
//   --reviewed list of repos read in full (`a,b`; `*` for "all that moved") —
//              only those advance. The round that read only a sample declares only what it read.
//   --json     JSON output (for the coordinator/dashboard)

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findTars } from './tars-sync.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

// The KNOWLEDGE paths — the only thing curation looks at. A commit that only touched
// product code does not enter: the target is memory/study/handoff, not the whole diff.
// (`estudos/` at the root covers the repo that has that folder outside `docs/` — both patterns exist.)
export const KNOWLEDGE_PATHS = [
  '.ai/memory',
  'HANDOFF*',
  '*-lessons.md',
  'docs/estudos',
  'estudos',
  'docs/adr',
  'docs/adrs',
  'docs/engineering',
  'BACKLOG.md',
]

/** read-only git; `-C <repo>`. Failure -> null (repo without git, unknown sha). */
function git(repo, args) {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

const isRepo = (dir) => existsSync(join(dir, '.git'))

/** Current HEAD (short sha + ISO) or null if not a git repo. */
export function headOf(repo) {
  const sha = git(repo, ['rev-parse', '--short', 'HEAD'])
  if (!sha) return null
  const iso = git(repo, ['show', '-s', '--format=%cI', 'HEAD'])
  return { sha, iso }
}

/**
 * The delta of ONE repo since the pointer `from` (sha). Without `from` (or an unknown sha) the repo
 * is treated as NEW: lists the knowledge commits of HEAD but warns that there is no base.
 * Returns { repo, head, from, novel, commits, files } — `novel` is the curation signal.
 */
export function deltaOf(repo, from) {
  const head = headOf(repo)
  if (!head) return { repo, head: null, from, novel: false, commits: [], files: [], reason: 'sem .git' }
  if (!from) {
    // New repo in the pointer: without a base, the delta cannot be measured — it hands over the HEAD of the
    // initial state (inventory §3) and lets the owner approve. It does not invent a delta.
    return { repo, head, from: null, novel: false, commits: [], files: [], reason: 'sem ponteiro (estado inicial)' }
  }
  if (from === head.sha) {
    return { repo, head, from, novel: false, commits: [], files: [], reason: 'sem commit novo' }
  }
  const exists = git(repo, ['cat-file', '-e', `${from}^{commit}`])
  if (exists === null) {
    return { repo, head, from, novel: true, commits: [], files: [], reason: `ponteiro '${from}' nao existe (force-push?)` }
  }
  const range = `${from}..HEAD`
  const commits = (git(repo, ['log', '--format=%h %cI %s', range, '--', ...KNOWLEDGE_PATHS]) ?? '')
    .split('\n')
    .filter(Boolean)
  const files = (git(repo, ['diff', '--name-only', range, '--', ...KNOWLEDGE_PATHS]) ?? '').split('\n').filter(Boolean)
  return { repo, head, from, novel: commits.length > 0 || files.length > 0, commits, files, reason: null }
}

/** Reads the state (`{ "<repo-name>": { "sha": ..., "iso": ... } }`); absent -> `{ repos: {} }`. */
export function readState(file) {
  if (!existsSync(file)) return { repos: {} }
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  return { repos: raw.repos ?? {} }
}

/** Discovers the neighbor repos (one folder per repo) in `reposDir`, SORTED by name. */
export function siblingRepos(reposDir) {
  if (!existsSync(reposDir) || !statSync(reposDir).isDirectory()) return []
  return readdirSync(reposDir)
    .filter((n) => !n.startsWith('.'))
    .map((n) => join(reposDir, n))
    .filter(isRepo)
    .sort()
}

/** The whole curation: measures every repo, optionally advances the pointer. */
export function curate({ reposDir, stateFile, advance = false, reviewed = [] }) {
  const state = readState(stateFile)
  const repos = siblingRepos(reposDir).map((dir) => {
    const name = dir.slice(dir.lastIndexOf('/') + 1)
    const from = state.repos[name]?.sha ?? null
    const d = deltaOf(dir, from)
    return { name, ...d }
  })
  const moved = repos.filter((r) => r.novel)
  // A PARTIAL read never advances (rule of the 13/10 round): only the repo that the
  // caller declared READ in full in `reviewed` advances. `*` = all that moved. Without
  // `reviewed`, `--advance` measures and warns — it does not write. Advancing over a sample would erase the
  // delta between the sample and the full read, and it would never come back.
  const wants = (name) => reviewed.includes('*') || reviewed.includes(name)
  const advanced = []
  let nextState = state
  if (advance) {
    nextState = { repos: { ...state.repos } }
    for (const r of repos) {
      if (!r.head) continue
      if (r.novel && wants(r.name)) {
        nextState.repos[r.name] = { sha: r.head.sha, iso: r.head.iso }
        advanced.push(r.name)
      } else if (!state.repos[r.name] && wants(r.name)) {
        // New repo in the pointer: gets the initial one — but only if declared read.
        nextState.repos[r.name] = { sha: r.head.sha, iso: r.head.iso }
        advanced.push(r.name)
      }
    }
    if (advanced.length > 0) writeState(stateFile, nextState)
  }
  return { repos, moved, stateFile, advance, reviewed, advanced }
}

/** Writes the state with SORTED keys (clean diff each round — visible idempotency). */
export function writeState(file, state) {
  const repos = {}
  for (const name of Object.keys(state.repos).sort()) repos[name] = state.repos[name]
  writeFileSync(file, JSON.stringify({ repos }, null, 2) + '\n')
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function arg(name) {
  const i = process.argv.indexOf(name)
  return i === -1 ? null : process.argv[i + 1]
}

export function report({ repos, moved, stateFile, advance, reviewed = [], advanced = [] }) {
  const tag = advance ? (advanced.length ? ` (avancado: ${advanced.join(', ')})` : ' (nada avancado)') : ''
  console.log(`# curadoria — ponteiro em ${stateFile}${tag}`)
  console.log(`# ${repos.length} repos, ${moved.length} andaram\n`)
  for (const r of repos) {
    if (r.novel) {
      console.log(`→ ${r.name}  ${r.from ?? '(novo)'}..${r.head.sha}  ${r.head.iso}`)
      if (r.reason) console.log(`   ! ${r.reason}`)
      for (const c of r.commits.slice(0, 20)) console.log(`   ${c}`)
      if (r.commits.length > 20) console.log(`   … +${r.commits.length - 20} commits`)
      for (const f of r.files.slice(0, 20)) console.log(`   M ${f}`)
      if (r.files.length > 20) console.log(`   … +${r.files.length - 20} arquivos`)
    } else {
      console.log(`· ${r.name}  (${r.reason ?? 'sem novidade'})`)
    }
  }
  if (advance && reviewed.length === 0) {
    console.log('\n# --advance sem --reviewed: nada foi avancado (leitura parcial nao avanca ponteiro).')
    console.log('# declare o que foi LIDO por inteiro: `--reviewed <repo,...>` (ou `--reviewed \'*\'`).')
  }
  console.log('\n# a proxima perna (julgamento, LLM): ler o delta, chamar `tars promote` e registrar')
  console.log('# a linha origem→destino→situacao em docs/CURATION.md — com "o que nao entra e por que".')
}

// `TARS_AS_MODULE` (set by `tars.mjs` BEFORE the owner modules, see `tars-as-module.mjs`):
// in `bun build --compile` the `import.meta.url` of EVERY embedded module becomes the entrypoint's,
// so this guard became true when `tars.mjs` merely IMPORTED the module — and the curation main
// ran on import (`tars --help` answered "nao achei a raiz do Tars").
// It is the same Incident that already had a guard in the other owners; this one was left out.
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    const tars = resolve(arg('--tars') ?? process.env.TARS_HOME ?? findTars())
    const reposDir = resolve(arg('--repos') ?? join(tars, '..'))
    const stateFile = resolve(arg('--state') ?? join(tars, '.ai', 'curation.json'))
    const reviewed = (arg('--reviewed') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    const r = curate({ reposDir, stateFile, reviewed, advance: process.argv.includes('--advance') })
    if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 2))
    else report(r)
  } catch (err) {
    console.error(`tars curation: ${err.message}`)
    process.exit(1)
  }
}

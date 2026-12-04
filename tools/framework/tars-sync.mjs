#!/usr/bin/env node
// `tars sync` — pulls from the Tars catalog ONLY what the consumer PROJECT declares in its
// `.ai/tars.toml`, into `.ai/base/`, and pins version+sha256 in `.ai/tars.lock` (docs/TARS.md
// §Manifesto, slices 2-3). Extends the `ai-skills-sync.mjs` format (same lockfileVersion,
// same flag names) instead of creating a third fetcher: here the source is Tars
// ITSELF on disk (not the GitHub API), because the consumer has the local base.
//
// What it does:
//   * reads `[tars]` (version/skills/rules/memory) and `[gates]` (pre-commit/commit-msg/pre-push/local) from
//     the consumer's `.ai/tars.toml`;
//   * copies each declared item from `<tars>/<area>/<item>` to `.ai/base/<area>/<item>`;
//   * writes `.ai/tars.lock` with the Tars version, the resolved commit and the sha256 of each
//     copied file (a CONTENT file, not a secret);
//   * a declared item that does not exist in Tars -> LOUD failure (exit 1, naming the item);
//   * a base edited by hand in the project -> drift is REPORTED and not silently overwritten (exit 1);
//   * running again without changes -> nothing changes (idempotent).
//
// ONLY the DECLARED gates come (slice 4): the catalog has several; the consumer pays the
// weight only of what it uses. The manifest's `local` belongs to the PROJECT (its own home, not in the
// lock) — the one that runs it is the `tars-hooks.mjs` engine, not sync.
//
// Usage (inside the consumer project):
//   node <tars>/tools/framework/tars-sync.mjs [--tars <dir>] [--project <dir>] [--check]
//   --tars     Tars root (default: $TARS_HOME, otherwise walks up from here looking for `.ai/VERSION`)
//   --project  consumer project root (default: cwd)
//   --check    only validates the base against the lock, writing nothing (it is the gate)
//
// No external TOML: `.ai/tars.toml` is our own file, with simple keys, and the parser
// here covers only what it uses (sections, string lists, scalars) — KISS, no dependency.

import { createHash } from 'node:crypto'
import { chmod, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// An ITEM path (lock key, drift, pruning) is an identifier: always `/`, never the
// platform separator — otherwise the Windows lock would diverge from Linux's (tars-paths.mjs).
import { joinPosix, posix } from './tars-paths.mjs'

export const HERE = dirname(fileURLToPath(import.meta.url))
export const AREAS = ['skills', 'rules', 'memory', 'gates', 'guards', 'governance', 'contracts']
/** Names the manifest may declare in `[gates]` (docs/TARS.md §Modelo). */
export const HOOKS = ['pre-commit', 'commit-msg', 'pre-push', 'post-commit', 'local']

// ---------------------------------------------------------------------------
// Minimal TOML parser: `[x]` sections, array of tables `[[x]]` (the doctor doctrines),
// `chave = valor` and string lists (single line or multiline with `[` ... `]`). A `#`
// comment outside a string is discarded.
// ---------------------------------------------------------------------------
export function parseToml(text) {
  const out = {}
  let section = out
  let key = null // key whose list is still open (multiline)
  let buffer = ''

  const flush = () => {
    const m = buffer.match(/^\[([\s\S]*)\]$/)
    if (!m) throw new Error(`lista TOML nao fechada: ${buffer}`)
    const vals = list(m[1])
    section[key] = key in section ? [...section[key], ...vals] : vals
    key = null
    buffer = ''
  }

  for (const raw of text.split('\n')) {
    const line = stripComment(raw)
    if (key) {
      // Inside a multiline list there is no key nor section: only more values and the `]`.
      buffer += ' ' + line.trim()
      if (!line.includes(']')) continue
      flush()
      continue
    }
    const trimmed = line.trim()
    if (!trimmed) continue
    const arr = trimmed.match(/^\[\[([^\]]+)\]\]$/)
    if (arr) {
      // Array of TABLES: each `[[doctrine]]` appends an object to the list. `doctor` reads the
      // catalog doctrines (`.ai/doctrines.toml`) and the project's through this section.
      const caminho = arr[1].split('.')
      let alvo = out
      for (const parte of caminho.slice(0, -1)) alvo = alvo[parte] ??= {}
      const lista = (alvo[caminho.at(-1)] ??= [])
      if (!Array.isArray(lista)) throw new Error(`'${arr[1]}' ja' existe como valor simples neste TOML`)
      section = {}
      lista.push(section)
      continue
    }
    const sec = trimmed.match(/^\[([^\]]+)\]$/)
    if (sec) {
      // A truly nested section (`[gates.params.g2]` creates the object along the path) — the
      // manifest uses this for the per-gate parameters.
      const caminho = sec[1].split('.')
      let alvo = out
      for (const parte of caminho.slice(0, -1)) alvo = alvo[parte] ??= {}
      section = alvo[caminho.at(-1)] ??= {}
      continue
    }
    // A QUOTED key (`"meu-guard" = "Edit|Write"`) is TOML's form for a key with
    // hyphen/dot; the basic parser only accepted `[A-Za-z_][\w.-]*`, which would block the
    // `[hooks.guard]` guard name (TARS-BUG-2).
    const kv = trimmed.match(/^(?:"([^"]+)"|([A-Za-z_][\w.-]*))\s*=\s*(.+)$/)
    if (!kv) throw new Error(`linha TOML nao entendida: ${trimmed}`)
    const k = kv[1] ?? kv[2]
    const rest = kv[3]
    if (rest.startsWith('[') && !rest.includes(']')) {
      key = k
      buffer = rest
      continue
    }
    section[k] = value(rest)
  }
  if (key) throw new Error(`lista TOML nao fechada: ${buffer}`)
  return out
}

const stripComment = (line) => {
  let inStr = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inStr = !inStr
    else if (c === '#' && !inStr) return line.slice(0, i)
  }
  return line
}

/** Undoes the basic TOML escapes inside a string (`\"`, `\\`, `\n`). */
const unescape = (s) => s.replace(/\\(["\\/nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c)

function value(rest) {
  const t = rest.trim()
  if (t.startsWith('[')) {
    const m = t.match(/^\[([\s\S]*)\]$/)
    if (!m) throw new Error(`lista TOML nao fechada: ${t}`)
    return list(m[1])
  }
  const s = t.match(/^"(.*)"$/)
  return s ? unescape(s[1]) : t
}

const list = (inner) =>
  inner
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^"(.*)"$/)
      return m ? unescape(m[1]) : s
    })

// ---------------------------------------------------------------------------
// Consumer manifest
// ---------------------------------------------------------------------------
export async function readManifest(project) {
  const file = join(project, '.ai', 'tars.toml')
  if (!existsSync(file)) throw new Error(`falta ${relative(project, file) || file} no projeto consumidor`)
  const cfg = parseToml(await readFile(file, 'utf8'))
  const tars = cfg.tars
  if (!tars) throw new Error('.ai/tars.toml sem secao [tars]')
  const gates = cfg.gates ?? {}
  // `local` is the manifest's only list that does NOT come from the catalog: a gate that lives in the project.
  // An unknown key in `[gates]` is a typo (e.g. `precommit`) and would silence the gate;
  // `params` is the per-gate configuration (docs/TARS.md: "os parametros vem do config do projeto").
  for (const key of Object.keys(gates)) {
    if (key !== 'params' && !HOOKS.includes(key)) {
      throw new Error(`[gates] do .ai/tars.toml tem chave desconhecida: '${key}' (use ${HOOKS.join(', ')})`)
    }
  }
  return {
    version: tars.version ?? null,
    skills: tars.skills ?? [],
    rules: tars.rules ?? [],
    // AGENT-ONLY gates (`PreToolUse` end), without a git hook: no-add-all, prod-guard, daneel-acoes.
    agentGates: tars.agent_gates ?? [],
    memory: tars.memory ?? [],
    guards: tars.guards ?? [],
    governance: tars.governance ?? [],
    // `[tars.contracts]` — the ADR-0002 contracts (e.g. `binary-manifest/v1`) that the consumer
    // pulls into `.ai/base/contracts/`. An area like the others: the catalog declares, the consumer chooses.
    contracts: tars.contracts ?? [],
    // `[tars.env]` — the agent's extra environment (sync always injects the NON-INTERACTIVE one).
    env: cfg.env ?? {},
    // `[hooks.guard]` — in WHICH tools each declared guard runs (default
    // `Bash|PowerShell`). A content guard declares its own matcher (TARS-BUG-2).
    hooks: cfg.hooks ?? {},
    gates,
  }
}

/**
 * IMPLICIT catalog dependency: a guard that `source`s a sibling (e.g. the `jget`'s
 * `lib-json.sh`) does not run in the consumer if the sibling does not come along — that is what the binary
 * proof caught on 07/10: the guard exited with `jget: command not found` and let the staged changes through.
 * Declaring the guard brings the dependency; the consumer does not need to know it exists.
 */
export const GUARD_DEPS = ['lib-json']

/** Guard siblings the catalog has and the consumer declared a guard that uses. */
const guardDeps = (manifest, tars) =>
  (manifest.guards ?? []).some((g) => existsSync(join(tars, '.ai', 'guards', g.replace(/\.sh$/, '') + '.sh')))
    ? GUARD_DEPS.filter((dep) => existsSync(join(tars, '.ai', 'guards', dep + '.sh')))
    : []

/**
 * The same hole in the GATES (isolated binary run, 14/10): a gate that imports a sibling lib
 * (`import ... from '../lib-staged.mjs'`) died in the consumer with `Cannot find module`,
 * because sync copied only the gate's folder. Here the dependency is not a fixed list: it comes from the
 * gate's own relative `import` in each declared gate's `.mjs` (R3 — whoever knows what is needed
 * is the gate). Only `../<nome>.mjs` (direct sibling in `.ai/gates/`); another path is not the catalog's.
 */
const IMPORT_IRMA = /from\s+['"]\.\.\/([\w.-]+\.mjs)['"]/g

export const gateDeps = (gates, tars) => {
  const deps = new Set()
  for (const g of gates) {
    const dir = join(tars, '.ai', 'gates', g)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(IMPORT_IRMA)) {
        if (existsSync(join(tars, '.ai', 'gates', m[1]))) deps.add(m[1])
      }
    }
  }
  return [...deps].sort()
}

/**
 * A guard TEST script (`test-*.sh`) is proof, not a hook: it runs in CI against the guard,
 * never in the agent's harness (item 1a). It IS COPIED (the consumer runs the local suite),
 * but does NOT become a PreToolUse command — otherwise every Bash would pay the whole test and the
 * consumer declares it only to have the proof close by.
 */
export const isGuardTest = (item) => /(^|\/)test-/.test(item)

/** A DECLARED guard that actually becomes a hook (the test stays out). */
/**
 * Only the TOOL guard goes in PreToolUse. Left out (seo-brain, 14/10: sync wired
 * everything into Bash and blocked every command):
 *   - lib (`lib-*`): it is `source`d by the guard, does not run alone;
 *   - a non-shell file (`ensure_memory_link.py`): it is called BY the `.sh` guard; the hook
 *     ran `bash x.py` and exited with "import: command not found";
 *   - a guard for another event (`BASE_HOOKS`: PreCompact, SessionStart and `stop-unfinished-work`
 *     on Stop), which in PreToolUse blocked the very commit it requested.
 */
const ehGuardDeFerramenta = (g) =>
  !g.startsWith('lib-') &&
  !/\.(py|mjs|js|ts)$/.test(g) &&
  !BASE_HOOKS.some((h) => h.file === `${g.replace(/\.sh$/, '')}.sh`)
const hookGuards = (manifest) => (manifest.guards ?? []).filter((g) => !isGuardTest(g) && ehGuardDeFerramenta(g))

/** Catalog items to copy (everything except `local`, which belongs to the project). */
export const declare = (manifest, { tars } = {}) =>
  AREAS.flatMap((area) => {
    if (area === 'gates') {
      const gates = [...new Set([...HOOKS.filter((h) => h !== 'local').flatMap((h) => manifest.gates[h] ?? []), ...(manifest.agentGates ?? [])])]
      const deps = tars ? gateDeps(gates, tars).filter((d) => !gates.includes(d)) : []
      return [...gates.map((item) => ({ area, item })), ...deps.map((item) => ({ area, item }))]
    }
    const items = manifest[area].map((item) => ({ area, item }))
    // Without `tars` resolved (pure declaration test), the dependencies do not come in: whoever
    // syncs ALWAYS passes the catalog.
    return area === 'guards' && tars ? [...items, ...guardDeps(manifest, tars).map((item) => ({ area, item }))] : items
  })

// ---------------------------------------------------------------------------
// Source Tars
// ---------------------------------------------------------------------------
function looksLikeTars(dir) {
  return existsSync(join(dir, '.ai', 'VERSION'))
}

export function findTars(start = HERE) {
  if (process.env.TARS_HOME && looksLikeTars(process.env.TARS_HOME)) return resolve(process.env.TARS_HOME)
  for (let dir = start; ; dir = dirname(dir)) {
    if (looksLikeTars(dir)) return dir
    if (dirname(dir) === dir) break
  }
  throw new Error('nao achei a raiz do Tars (use --tars <dir> ou TARS_HOME)')
}

/** `findTars` that does not blow up: returns `null` when there is no catalog above `start`. */
export function findTarsSafely(start = HERE) {
  try {
    return findTars(start)
  } catch {
    return null
  }
}

/**
 * Tars version: `.ai/VERSION` is the SOURCE (the `ai-layer-check` validates it as SemVer) and
 * `package.json` is the mirror. `tars --version`, the consumer's `tars.lock` and the upgrade
 * notes read from here — a single place (R3). Falls back to `package.json` when only it exists.
 */
export function readVersion(tars = findTars()) {
  const v = join(tars, '.ai', 'VERSION')
  if (existsSync(v)) return readFileSync(v, 'utf8').trim() || null
  try {
    return JSON.parse(readFileSync(join(tars, 'package.json'), 'utf8')).version ?? null
  } catch {
    return null
  }
}

function tarsCommit(tars) {
  try {
    return execFileSync('git', ['-C', tars, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------
export async function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)))
    else if (entry.isFile()) out.push(posix(relative(base, full)))
  }
  return out.sort((a, b) => a.localeCompare(b))
}

/** A catalog file that only tests the catalog: never copied to a consumer, never part of the catalog hash. */
export const isCatalogTest = (f) => /\.test\.mjs$/.test(f)

/** Content hash of what the catalog offers (the areas the sync copies). */
export async function catalogHash(tars) {
  const h = createHash('sha256')
  for (const area of AREAS) {
    const dir = join(tars, '.ai', area === 'memory' ? 'memory/agent' : area)
    for (const rel of (await listFiles(dir)).filter((f) => !isCatalogTest(f))) {
      h.update(`${area}/${rel}\0`)
      h.update(await readFile(join(dir, rel)))
    }
  }
  return h.digest('hex').slice(0, 16)
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

export async function hashSource(dest) {
  if (existsSync(dest) && statSync(dest).isFile()) return sha256(await readFile(dest))
  const h = createHash('sha256')
  const files = await listFiles(dest)
  // An EMPTY folder cannot be copied: `cp` of a directory without files creates nothing at the destination,
  // so the item would stay forever "nao copiado" and sync would rewrite the base every run.
  // The hash of the existing (empty) directory is the hash of nothing: it matches the lock and stops the loop.
  if (!files.length) return sha256(Buffer.alloc(0))
  for (const rel of files) {
    h.update(rel)
    h.update('\0')
    h.update(await readFile(join(dest, rel)))
    h.update('\0')
  }
  return 'sha256-' + h.digest('hex')
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------
// Catalog layout in Tars (`.ai/`): skill and gate are FOLDERS (`skills/<nome>/`,
// `gates/<nome>/`); rule and memory fact are FILES (`rules/<nome>.md`,
// `memory/agent/<nome>.md`). The manifest declares the NAME, without extension and without folder — whoever
// knows where the item lives is this map (SSOT).
const LAYOUT = {
  skills: (item) => ({ path: joinPosix('skills', item), ext: '' }),
  rules: (item) => ({ path: joinPosix('rules', item), ext: '.md' }),
  // Memory fact: the manifest declares the FILE name as it is (`db` -> `db.md`);
  // `.jsonl` already comes with the extension in the name (the manifest does not invent it).
  memory: (item) => ({ path: joinPosix('memory', 'agent', item), ext: item.endsWith('.jsonl') ? '' : '.md' }),
  gates: (item) => ({ path: joinPosix('gates', item), ext: '' }),
  // A guard is a FILE (`.ai/guards/<nome>.<ext>`): the manifest declares the name WITH the extension
  // when it is not `.sh` (`ensure_memory_link.py` is a real guard, not leftover); without
  // extension it assumes `.sh`. The executable mode comes along (`cp` preserves it) — a guard that does not
  // execute does not guard.
  guards: (item) => ({ path: joinPosix('guards', item), ext: /\.[a-z0-9]+$/.test(item) ? '' : '.sh' }),
  // Governance is a loose markdown FILE (`.ai/governance/<nome>.md`), same as a rule.
  governance: (item) => ({ path: joinPosix('governance', item), ext: '.md' }),
  // A contract (ADR-0002 D8.3) is a FOLDER with the version in the name (`contracts/binary-manifest/v1/`): the
  // item already carries the version in its own path, so the manifest declares `binary-manifest/v1`.
  contracts: (item) => ({ path: joinPosix('contracts', item), ext: '' }),
}

/** Item source in Tars, relative to `.ai/`. */
export const sourceOf = ({ area, item }) => {
  const { path: p, ext } = LAYOUT[area](item)
  return p + ext
}

/** Item destination in the project, relative to `.ai/base/`. */
export const destOf = ({ area, item }) => {
  const { path: p, ext } = LAYOUT[area](item)
  return p + ext
}

/**
 * Compares what is declared with what is on disk. Returns:
 *   missing  — a declared item Tars does not have (loud failure)
 *   stale    — copied with a hash different from the lock (base edited by hand = drift)
 *   absent   — declared, not copied yet
 *   copied   — copied and matching the lock
 */
export async function plan({ tars, project, manifest, lock }) {
  const missing = []
  const stale = []
  const absent = []
  const copied = []
  for (const entry of declare(manifest, { tars })) {
    const src = join(tars, '.ai', sourceOf(entry))
    const dest = join(project, '.ai', 'base', destOf(entry))
    if (!existsSync(src)) {
      missing.push(entry)
      continue
    }
    if (!existsSync(dest)) {
      absent.push(entry)
      continue
    }
    const locked = lock?.files?.[destOf(entry)]?.sha256
    const got = await hashSource(dest)
    if (locked && got !== locked) stale.push({ ...entry, want: locked, got })
    else copied.push(entry)
  }
  return { missing, stale, absent, copied, removed: removedFromBase(project, manifest, lock, { tars }) }
}

/**
 * Sync SYMMETRY (TARS-BUG-3 / END-SYNC-2): what LEAVES `.ai/base` leaves the consumer.
 * Until here sync only ADDED — a guard that stopped being declared (or left the
 * catalog) stayed alive in the consumer as a GHOST guard, running in PreToolUse without
 * anyone having declared it (Endurance, 14/10).
 *
 * The proof of ownership is the SAME as skill pruning: the name in the BEFORE lock. It only removes what
 * sync wrote one day (`lock.files`), never a file the consumer put into the copied base —
 * deleting what is not ours is the 07/10 incident waiting to happen again. Runs with the
 * BEFORE lock (the new one has already lost the removed item).
 */
export function removedFromBase(project, manifest, lock, { protegidos, tars = null } = {}) {
  // With the catalog, the implicit deps (guard/gate lib) count as declared: the copy brings
  // them, the pruner cannot take them away (Endurance, 14/10: `lib-json.sh` vanished on the 2nd sync).
  const declarados = new Set(declare(manifest, { tars }).map((e) => destOf(e)))
  const citados = protegidos ?? referenciadosNaBase(project, manifest)
  const out = []
  for (const key of Object.keys(lock?.files ?? {})) {
    if (declarados.has(key)) continue
    if (citados.has(key)) continue
    const abs = join(project, '.ai', 'base', key)
    if (existsSync(abs)) out.push(key)
  }
  return out.sort((a, b) => a.localeCompare(b))
}

/**
 * Base items a GUARD/GATE still CITES (TARS-BUG-5): `lib-json.sh` is not declared
 * in the manifest, but it is `source`d by four guards — deleting it leaves the guard broken in the
 * next session (`bash: no such file`). The guard's `source` COPIES the reference because it
 * points at the guard's OWN directory (`dirname "$0"`), never `.ai/base/`.
 *
 * Closes transitively: guard cites guard, which cites lib. The scan runs over the manifest
 * of NOW and over the base of now, before any removal.
 */
export function referenciadosNaBase(project, manifest) {
  const base = join(project, '.ai', 'base')
  const raizes = [
    ...new Set([
      ...declare(manifest, { tars: null }).map((e) => destOf(e)),
      ...declare(manifest, { tars: null }).map((e) => destOf(e)).filter((k) => k.endsWith('.sh')),
    ]),
  ]
  const citados = new Set()
  const fila = [...raizes]
  const vistos = new Set()
  while (fila.length) {
    const key = fila.pop()
    if (vistos.has(key)) continue
    vistos.add(key)
    const abs = join(base, key)
    if (!key.endsWith('.sh') || !existsSync(abs)) continue
    for (const ref of referenciasDe(abs, key)) {
      if (citados.has(ref)) continue
      citados.add(ref)
      fila.push(ref)
    }
  }
  return citados
}

/** `source`/`.` paths cited by a base shell file (`<algo>/nome.sh`). */
function referenciasDe(abs, key) {
  let txt
  try {
    txt = readFileSync(abs, 'utf8')
  } catch {
    return []
  }
  const dir = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : ''
  const out = new Set()
  for (const linha of txt.split('\n')) {
    if (!/^\s*(source|\.)\s+/.test(linha)) continue
    // `source "$(dirname "$0")/lib.sh"` (the catalog's form): sibling in the guard's directory.
    for (const m of linha.matchAll(/\$\(dirname [^)]*\)\/([\w.-]+\.sh)/g)) out.add(collapseSegments(posix(dir ? `${dir}/${m[1]}` : m[1])))
    for (const m of linha.matchAll(/[^\s"'`()$]+\/[\w.-]+\.sh/g)) {
      // `a/lib.sh` and `./a/lib.sh` are the SAME item — normalize before resolving.
      const limpo = m[0].replace(/^\.\//, '')
      const rel = dir && !limpo.includes('/') ? `${dir}/${limpo}` : limpo
      out.add(collapseSegments(posix(rel)))
    }
  }
  return [...out]
}

/** Collapses `a/./b` and `a/b/../c` without depending on a system path lib. */
function collapseSegments(p) {
  const out = []
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}

/**
 * A base-layer fact gets `source: "base"` in the copy (TARS-MEM-2): the consumer's `ai-memory`
 * reads base+project and without the mark does not distinguish where the fact came from — the boot
 * index would come out without provenance. The catalog (origin) stays intact: only the copy changes.
 * JSONL is one line per fact; any other form (agent/<name>.md) goes as it is.
 */
export async function stampSource(dest) {
  if (!dest.endsWith('.jsonl')) return
  const out = []
  for (const line of (await readFile(dest, 'utf8')).split('\n')) {
    if (!line.trim()) continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      out.push(line) // an unreadable line is not ours to fix (the ai-memory gate reports it)
      continue
    }
    out.push(JSON.stringify(e?.source ? e : { ...e, source: 'base' }))
  }
  await writeFile(dest, out.length ? out.join('\n') + '\n' : '')
}

async function copyItem(tars, project, entry) {
  const src = join(tars, '.ai', sourceOf(entry))
  const dest = join(project, '.ai', 'base', destOf(entry))
  await mkdir(dirname(dest), { recursive: true })
  await rm(dest, { recursive: true, force: true })
  // A gate's own tests stay in Tars (catalogHash already leaves them out): copied, they were judged by the
  // consumer's gates and failed its commit (docs-adr on its own fixture, SELD dev.31-rc.3, 04/12).
  await cp(src, dest, { recursive: true, filter: (f) => !isCatalogTest(f) })
  if (entry.area === 'memory') await stampSource(dest)
  return hashSource(dest)
}

/**
 * The project IS the catalog itself (Tars consuming itself). In that case there is nothing
 * to COPY: the base already is the catalog's `.ai/` — copying `.ai/gates/` to `.ai/base/`
 * would be the duplication R3 forbids. Sync in `self` mode only does the wiring and the git
 * hooks (Tars is its first consumer — the doctrine applies to it first).
 */
export const isSelf = (tars, project) => Boolean(tars) && resolve(tars) === resolve(project)

/**
 * The project is a CATALOG checkout (it has the engine next to `.ai/VERSION`). The binary uses the
 * EMBEDDED catalog (materialized in the cache) as `tars`, so `isSelf` never matched in the Tars
 * repo: sync treated it as a consumer, creating `.ai/base` and `.ai/tars.lock` (TARS-SELF-1, 14/10).
 * `.ai/VERSION` alone is not enough: segtools also versions its `.ai/`.
 */
export const isCatalog = (dir) => existsSync(join(dir, '.ai', 'VERSION')) && existsSync(join(dir, 'tools', 'framework', 'tars-sync.mjs'))

/** Swaps the `version` of the `[tars]` table in `.ai/tars.toml`; the rest of the file stays intact. */
export async function gravaVersaoDoManifesto(project, versao) {
  const file = join(project, '.ai', 'tars.toml')
  if (!existsSync(file)) return
  const txt = await readFile(file, 'utf8')
  const novo = txt.replace(/(\[tars\][^[]*?^version\s*=\s*)"[^"]*"/m, `$1"${versao}"`)
  if (novo !== txt) await writeFile(file, novo)
}

export async function sync({ tars = findTars(), project = process.cwd(), check = false, upgrade = false, adopt = [], log = console.log } = {}) {
  const manifest = await readManifest(project)
  const self = isSelf(tars, project) || isCatalog(project)
  const lockPath = join(project, '.ai', 'tars.lock')
  const lock = existsSync(lockPath) ? JSON.parse(await readFile(lockPath, 'utf8')) : null
  // REFUSAL on version divergence (TARS-BUG-4): the `tars` on PATH is not always the same one that
  // pinned the lock. Syncing with ANOTHER engine deleted this version's item and left a guard that
  // `source`d it without the file (seo-brain, 14/10). Two versions = stop everything, nothing written.
  const doLock = lock?.tars?.version ?? null
  const doMotor = readVersion(tars)
  const divergente = !self && doLock && doMotor && doLock !== doMotor
  // `--check` does NOT refuse: it only reads and reports. `--upgrade` is the DECLARED version swap: the
  // repo owner says "I want this engine", the base and the lock move to it. dev.19 pointed to a
  // `tars upgrade` that did not exist — no consumer could update (seo-brain, 14/10).
  if (divergente && !check && !upgrade) {
    throw new Error(
      `motor do Tars (${doMotor}) != versao travada no lock (${doLock}); nada foi escrito.\n` +
        `Para ATUALIZAR para ${doMotor}: \`tars sync --upgrade\` (reescreve .ai/base e .ai/tars.lock; ` +
        `depois \`tars upgrade-notes --from ${doLock}\`). Para manter ${doLock}: use o Tars dessa versao.`,
    )
  }
  if (divergente && upgrade) log(`upgrade declarado: Tars ${doLock} -> ${doMotor}.`)
  // The declared swap also applies to the manifest: without this `check` kept pointing at the old
  // version and told one to run `--upgrade` itself (Endurance and Kerr, 01/11).
  if (upgrade && !check && doMotor) await gravaVersaoDoManifesto(project, doMotor)
  const p = await plan({ tars, project, manifest, lock })
  // `self` mode: the base IS the catalog, there is no copy to be missing nor lock drift. Without this
  // `tars check` in the Tars repo itself always failed with "nao copiado" (dev.28 and dev.29).
  const { missing, copied } = p
  const [stale, absent, removed] = self ? [[], [], []] : [p.stale, p.absent, p.removed]
  // Family D: the orphaned generated output is computed HERE, with the manifest of now and the lock of
  // BEFORE the base is rewritten (the new lock has already lost the removed skill).
  const { orphan, foreign } = prunePlan(project, manifest, lock)

  if (check) {
    const travado = lock?.tars?.catalogo
    if (!self && travado && !divergente && travado !== (await catalogHash(tars))) {
      log(`AVISO: mesmo numero de versao (${doMotor}), catalogo diferente do que o lock travou: um dos dois nao e' a release`)
    }
    if (missing.length) for (const e of missing) log(`falta no tars: ${e.area}/${e.item}`)
    if (stale.length) for (const e of stale) log(`drift: ${e.area}/${e.item} (${e.got} != lock ${e.want})`)
    if (absent.length) for (const e of absent) log(`nao copiado: ${e.area}/${e.item}`)
    if (orphan.length) for (const o of orphan) log(`saida gerada orfa (rode \`tars sync\`): ${o}`)
    if (removed.length) for (const r of removed) log(`sobrou na base (rode \`tars sync\`): ${r}`)
    return { missing, stale, absent, copied, wrote: [], pruned: orphan, foreign, removed }
  }

  // LOUD failure before writing anything: a declared item that Tars does not have.
  if (missing.length) {
    const names = missing.map((e) => `  - ${e.area}: ${e.item}`).join('\n')
    throw new Error(`item declarado que nao existe no Tars:\n${names}`)
  }
  // Drift: the base was edited by hand in the project. Does not overwrite silently.
  if (stale.length) {
    const names = stale.map((e) => `  - .ai/base/${e.area}/${e.item} (${e.got} != lock ${e.want})`).join('\n')
    throw new Error(`base editada a mao no projeto (drift, nada sobrescrito):\n${names}\n` +
      `Reverta com git ou apague .ai/base/<area>/<item> para recopiar do Tars.`)
  }

  const files = {}
  const wrote = []
  // `self` mode: the base ALREADY is the catalog's `.ai/` — copying `.ai/gates/` to `.ai/base/`
  // would be the duplication R3 forbids. Sync only does wiring + hooks (below).
  for (const entry of self ? [] : declare(manifest, { tars })) {
    const key = destOf(entry)
    const locked = lock?.files?.[key]?.sha256
    const dest = join(project, '.ai', 'base', destOf(entry))
    const got = existsSync(dest) && locked ? await hashSource(dest) : null
    // Idempotent only when the base matches the lock AND the catalog did not change. Comparing only base x
    // lock left `--upgrade` without effect: an item already copied never got the new version
    // (Endurance, 14/10: the dev.21 fail-closed guards reached no consumer at all).
    // `origem` = hash of the item in the CATALOG (the copy may transform, e.g. JSONL gains `source`).
    const origem = await hashSource(join(tars, '.ai', sourceOf(entry)))
    if (got === locked && lock.files[key].origem === origem) {
      files[key] = lock.files[key]
      continue
    }
    files[key] = { area: entry.area, item: entry.item, sha256: await copyItem(tars, project, entry), origem }
    wrote.push(key)
    log(`copia ${key}  ${files[key].sha256}`)
  }
  // SYMMETRY: an item that left the declaration (or the catalog) leaves the copied base. After the
  // copy and BEFORE the new lock, which is born without it — the proof of ownership is the before lock.
  for (const key of removed) {
    await rm(join(project, '.ai', 'base', key), { recursive: true, force: true })
    log(`remove .ai/base/${key} (fora do manifesto)`)
  }
  await pruneEmptyDirs(join(project, '.ai', 'base'))

  const next = {
    lockfileVersion: 1,
    tars: {
      version: readVersion(tars),
      commit: tarsCommit(tars),
      // Same version string, different content (a checkout past the tag): the hash tells them apart.
      catalogo: await catalogHash(tars),
      // Where the last version swap came from: `upgrade-notes` after `--upgrade` reads from here
      // (without this the lock was already at the new version and the origin was lost; Endurance, 01/11).
      ...(lock?.tars?.version && lock.tars.version !== readVersion(tars)
        ? { de: lock.tars.version }
        : lock?.tars?.de ? { de: lock.tars.de } : {}),
    },
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))),
  }
  // In `self` mode the lock does not exist: there is no copied item to pin (the base is the catalog).
  const body = JSON.stringify(next, null, 2) + '\n'
  const before = existsSync(lockPath) ? await readFile(lockPath, 'utf8') : null
  if (!self && body !== before) await writeFile(lockPath, body)
  // The per-tool wiring is the end that makes the guard RUN: without it the base is only files.
  const wired = await writeWiring(project, manifest)
  if (wired.length) log(`gera ${wired.join(', ')} (wiring do harness)`)
  // The other end: the GIT hooks. Without them a commit passes through no gate at all.
  const hooksWrote = await writeGitHooks(project, manifest, undefined, adopt)
  if (hooksWrote.length) log(`gera ${hooksWrote.join(', ')} (hooks do git)`)
  // Family D: the generated output of a skill that left the manifest disappears (the generator does not remove it).
  await pruneOrphans(project, orphan)
  if (orphan.length) for (const o of orphan) log(`poda ${o} (skill fora do manifesto)`)
  // A skill folder sync NEVER declared belongs to the project: loud and clear, but never deleted.
  if (foreign.length) for (const f of foreign) log(`aviso: ${f} nao foi gerado por este sync (skill nao declarada) — nao podado`)
  // LOUD FAILURE (R4): a consumer that USES its own hooks and is left with NO live hook has
  // git swallowing commits silently — sync cannot exit 0 thinking all is well.
  const mortos = deadHooks(project, manifest)
  if (mortos) throw new Error(mortos)
  log(
    wrote.length
      ? `sync: ${wrote.length} item(ns), ${Object.keys(files).length} no lock (${relative(project, lockPath)}).`
      : `sync: nada mudou, ${Object.keys(files).length} item(ns) ja' em dia.`,
  )
  // The catalog version went up since last time: the consumer needs the notes, not to
  // decipher the diff (that is what cost seo-brain turns). One line, the detail stays there.
  const antes = lock?.tars?.version ?? null
  if (antes && antes !== next.tars.version) log(`Tars ${antes} -> ${next.tars.version}: rode \`tars upgrade-notes\` para as notas de upgrade.`)
  return { missing, stale, absent, copied, wrote, wired, hooks: hooksWrote, lock: next, fromVersion: antes, pruned: orphan, foreign }
}

// ---------------------------------------------------------------------------
// Per-tool wiring (slice 3a) — the source (`.ai/base/`) is not enough: without the harness
// config the guard does not RUN. Tars generates the MINIMAL output for Claude Code; the other
// tools (codex/opencode) and the full translation of rules/skills are left for the
// next slice — R4: the smallest case that proves the whole path first.
//
// Scope of what the wiring calls: ONLY the guards the consumer DECLARED (`[tars].guards`).
// Calling an uncopied guard would break the session; it is the same logic as sync — the consumer
// pays the weight of what it uses.
// ---------------------------------------------------------------------------
/** A DECLARED guard becomes the command the harness runs (relative to the project). */
const guardCommand = (item) => `bash "$CLAUDE_PROJECT_DIR/.ai/base/${destOf({ area: 'guards', item })}"`

/**
 * PreToolUse MATCHER: in WHICH tools the guard runs. The default (`Bash|PowerShell`)
 * applies to a SHELL guard, which judges command lines; a guard that judges CONTENT/file
 * declared by the project brings its own matcher in `.ai/tars.toml`:
 *
 *   [hooks.guard]
 *   "meu-guard" = "Edit|Write"
 *
 * Without this sync tied EVERY guard to Bash: a content guard (e.g. `daneel-acoes`,
 * which judges the WRITTEN text) only fired on a shell command — never on the tool that writes
 * (TARS-BUG-2, reported by the Endurance coord on 14/10). The matcher is DECLARED, never
 * inferred from the file name: guessing by prefix would break on the guard that changes scope.
 */
export const GUARD_MATCHERS = (manifest) => manifest.hooks?.guard ?? {}
export const DEFAULT_GUARD_MATCHER = 'Bash|PowerShell'
export const guardMatcher = (manifest, item) => GUARD_MATCHERS(manifest)[item] ?? DEFAULT_GUARD_MATCHER

/** Groups commands by matcher, preserving the declaration order (a hook is ORDER). */
function byMatcher(entries) {
  const grupos = new Map()
  for (const { matcher, command } of entries) {
    if (!grupos.has(matcher)) grupos.set(matcher, [])
    grupos.get(matcher).push({ type: 'command', command })
  }
  return [...grupos].map(([matcher, hooks]) => ({ matcher, hooks }))
}

/** PreToolUse: one command per declared guard, grouped by the declared matcher. */
export function preToolUseFor(manifest) {
  return byMatcher(hookGuards(manifest).map((item) => ({ matcher: guardMatcher(manifest, item), command: guardCommand(item) })))
}

/**
 * The agent's NON-INTERACTIVE environment: a command that opens a prompt (git password, ssh host
 * key) blocks without a TTY until the timeout — that was the 8-min `git fetch` on 07/10. `GIT_TERMINAL_PROMPT=0`
 * makes git FAIL LOUDLY instead of asking; `BatchMode` cuts the password in ssh; `GCM_INTERACTIVE=never`
 * likewise in the credential manager. One sync step closes the whole CLASS for every consumer.
 *
 * Care when extending: the KEY LIST here is the contract of the doctor's `wiring/settings`
 * (`tars-doctrines.mjs` checks exactly these). Anything that is not "do not hang waiting for a
 * prompt" goes in its own constant — that is the case of `ACTOR_ENV`.
 */
export const NONINTERACTIVE_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=15',
}

/**
 * WHO writes the commit. The agent's harness declares itself ACTOR ('agent'); the engine reads this env
 * (`tars-actor.mjs`) to decide whether to charge the lesson of the conditional gate `[gates.params.<g>].when`.
 * Without it the gate does not tell the agent's commit from the human commit — and an agent that does not
 * declare itself is treated as human by default, which is the wrong side of the error.
 */
export const ACTOR_ENV = { TARS_ACTOR: 'agent' }

/**
 * Hooks that do NOT depend on the manifest: the base ones. `guards` declares the PROJECT's and
 * `paths` says where the file ACTUALLY lives (the consumer may have its own `.ai/guards/`).
 * A hook whose file does not exist is OMITTED: pointing at a missing `.ai/guards/` made the
 * harness run a `bash: no such file` in every session (seo-brain defect, 07/10).
 */
export const BASE_HOOKS = [
  { event: 'PreCompact', matcher: 'manual|auto', file: 'precompact-persist-state.sh' },
  { event: 'SessionStart', matcher: 'startup|resume|clear|compact', file: 'sessionstart-context-digest.sh' },
  { event: 'SessionStart', matcher: 'startup|resume|clear|compact', file: 'ensure-memory-link.sh' },
  // Stop has no matcher. Before, nobody generated it: the hand-placed `Stop` kept pointing at the
  // old copy in the consumer's `.ai/guards/` (STOP-WIRING, segtools 14/10).
  { event: 'Stop', file: 'stop-unfinished-work.sh' },
]

/**
 * Finds the base file: in the COPIED base first, then in `.ai/guards/` (the catalog in `self` mode
 * has no base). With the project first, the local copy that nobody updates beat the
 * catalog's: segtools ran 02/10 guards without the fail-closed nor the git rules (SEG-SELF, 14/10).
 */
export function resolveGuardFile(project, file) {
  for (const rel of [join('base', 'guards'), 'guards']) {
    const full = join(project, '.ai', rel, file)
    if (existsSync(full)) return full
  }
  return null
}

/**
 * The path the hook MUST cite: the same one `resolveGuardFile` found, relative to the project
 * root (the command uses `$CLAUDE_PROJECT_DIR/.ai/...`). Emitting a fixed `.ai/guards/` while the
 * file lives in `.ai/base/guards/` made the harness run `bash: no such file` — and the project
 * that only uses the copied base has no `.ai/guards/` at all (seo-brain defect, 07/10).
 */
export function guardRelPath(project, file) {
  const full = resolveGuardFile(project, file)
  if (!full) return null
  const rel = posix(relative(join(project, '.ai'), full))
  return `.ai/${rel}`
}

/** Guard declared by the PROJECT (`[tars].guards`), in its own folder or in the copied base. */
export function projectGuardHooks(project, manifest) {
  const out = []
  // The catalog consuming itself keeps the guard in `.ai/guards/`, not in `.ai/base/guards/`.
  // Only the catalog checkout uses `.ai/guards/`; `.ai/VERSION` alone does not identify it (segtools
  // has one and ran its old copies — SEG-SELF). `isCatalog` covers the binary (TARS-SELF-1).
  const prefixo = isCatalog(project) ? '.ai' : '.ai/base'
  for (const item of hookGuards(manifest)) {
    const rel = destOf({ area: 'guards', item })
    if (!existsSync(join(project, prefixo, rel))) throw new Error(`guard '${item}' declarado mas ausente (${rel}) — rode \`tars sync\``)
    out.push({ matcher: guardMatcher(manifest, item), command: `bash "$CLAUDE_PROJECT_DIR/${prefixo}/${rel}"` })
  }
  return byMatcher(out)
}

/** Base hooks, grouped by event; without `project` (pure test) all of them come in. */
function baseHooks(project) {
  const eventos = { PreToolUse: [], PreCompact: [], SessionStart: [], Stop: [] }
  for (const h of BASE_HOOKS) {
    // The hook path is what `resolveGuardFile` FOUND (project or copied base); fixed to
    // `.ai/guards/` the harness would run a file that does not exist (seo-brain defect).
    const rel = project ? guardRelPath(project, h.file) : `.ai/guards/${h.file}`
    if (!rel) continue
    const entry = { ...(h.matcher && { matcher: h.matcher }), hooks: [{ type: 'command', command: `bash "$CLAUDE_PROJECT_DIR/${rel}"` }] }
    const slot = eventos[h.event] ??= []
    const same = slot.find((e) => e.matcher === h.matcher)
    if (same) same.hooks.push(...entry.hooks)
    else slot.push(entry)
  }
  return eventos
}

/**
 * `project` is optional: without it the settings come out complete (legacy/test usage). With it, a hook
 * whose file does not exist in the consumer is omitted — sync does the right thing by default.
 *
 * PRESERVES what is not sync's (merge over the current file): sync owns `$schema`,
 * `env` and the base events (PreToolUse/PreCompact/SessionStart); the rest — `permissions`,
 * an event the project keeps by hand (Stop, ...) — stays intact. Without this `tars sync`
 * WIPED the `Stop` (stop-unfinished-work) and the `permissions` block of Tars itself (07/10).
 */
/**
 * Sync ownership: only the command IT generates (`bash "$CLAUDE_PROJECT_DIR/.ai/[base/]guards/..."`).
 * An entry from another owner in the same event (Tars's `prod-guard`, a hook hand-placed in the consumer)
 * stays — rewriting the whole event took `prod-guard` down silently (SYNC-PRE-TOOL, 14/10).
 * A guard that left the manifest is still sync's: it disappears, as it should.
 */
const MANAGED = /^bash "\$CLAUDE_PROJECT_DIR\/\.ai\/((base\/)?guards|base\/gates)\//

/** Entries of `atual` whose command is not sync's, in `byMatcher` format. */
export function alheios(entries = []) {
  return byMatcher(entries.flatMap((e) => (e.hooks ?? [])
    .filter((h) => !MANAGED.test(h.command ?? ''))
    .map((h) => ({ matcher: e.matcher, command: h.command }))))
}

/** `PreToolUse` end of the `agent_gates` (BUG-11). The gate script declares its tools: `matcher: X)`; default is Bash. */
export function agentGateHooks(project, manifest) {
  const entries = (manifest.agentGates ?? []).flatMap((g) => {
    const file = project && join(project, '.ai', 'base', 'gates', g, `${g}.sh`)
    if (!file || !existsSync(file)) return []
    const matcher = /^# .*\(matcher: ([^)]+)\)/m.exec(readFileSync(file, 'utf8'))?.[1] ?? 'Bash'
    return [{ matcher, command: `bash "$CLAUDE_PROJECT_DIR/.ai/base/gates/${g}/${g}.sh"` }]
  })
  return byMatcher(entries)
}

export function claudeSettings(manifest, project = null, atual = null) {
  const base = baseHooks(project)
  const fora = (ev) => alheios(atual?.hooks?.[ev])
  return {
    ...(atual ?? {}),
    $schema: 'https://json.schemastore.org/claude-code-settings.json',
    // `ACTOR_ENV` por ULTIMO de proposito: o harness e' quem sabe que o comando vem de um
    // agente. Um `[env]` de consumidor que declare `TARS_ACTOR='human'` isentaria o commit
    // da licao — que e' exatamente o que o guard barra na linha de comando; aqui a mesma
    // classe fecha no arquivo.
    env: { ...NONINTERACTIVE_ENV, ...(manifest.env ?? {}), ...ACTOR_ENV },
    hooks: {
      ...(atual?.hooks ?? {}),
      PreToolUse: [...base.PreToolUse, ...(project ? projectGuardHooks(project, manifest) : preToolUseFor(manifest)), ...agentGateHooks(project, manifest), ...fora('PreToolUse')],
      PreCompact: [...base.PreCompact, ...fora('PreCompact')],
      SessionStart: [...base.SessionStart, ...fora('SessionStart')],
      Stop: [...base.Stop, ...fora('Stop')],
    },
  }
}

/** Writes `<project>/.claude/settings.json` — idempotent (same content, nothing changes). */
/** The nearest folder with `.ai/tars.toml`, from `start` up to the root of the git repo; null when there is none. */
export function nearestProject(start) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.ai', 'tars.toml'))) return dir
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return null
  }
}

const BOOT_INI = '<!-- tars:boot (gerado pelo tars sync; nao edite) -->'
const BOOT_FIM = '<!-- /tars:boot -->'

/** Puts the declared rules at the top of the boot file, between marks (BUG-9). Idempotent. */
export function blocoDeBoot(atual, regras) {
  const bloco = `${BOOT_INI}\n${regras.trim()}\n${BOOT_FIM}\n`
  const i = atual.indexOf(BOOT_INI)
  const f = atual.indexOf(BOOT_FIM)
  if (i !== -1 && f !== -1) return atual.slice(0, i) + bloco + atual.slice(f + BOOT_FIM.length + 1)
  return atual ? `${bloco}\n${atual}` : bloco
}

const BOOT_PATH = /(?<![\w./-])\.ai\/(?!base\/)([\w-]+\/[\w./-]*\w)/g

/** In a consumer the catalog lives in `.ai/base/`: the boot must cite the path that exists there (TARS-BUG-33). */
export function bootPaths(project, text) {
  return text.replace(BOOT_PATH, (cited, rest) =>
    !existsSync(join(project, cited)) && existsSync(join(project, '.ai', 'base', rest)) ? `.ai/base/${rest}` : cited,
  )
}

/** Catalog paths the boot block cites and the project does not have: an item not declared. */
export function missingBootPaths(project) {
  const file = join(project, 'CLAUDE.md')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const block = text.slice(Math.max(0, text.indexOf(BOOT_INI)), Math.max(0, text.indexOf(BOOT_FIM)))
  return [...new Set([...block.matchAll(BOOT_PATH)].map((m) => m[0]))].filter((p) => /\/(governance|gates|skills|guards|rules|contracts)\//.test(p) && !existsSync(join(project, p)))
}

async function writeBoot(project, manifest) {
  const textos = (manifest.rules ?? [])
    .map((r) => join(project, '.ai', 'base', 'rules', `${r}.md`))
    .filter(existsSync)
    .map((f) => readFileSync(f, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, ''))
  if (!textos.length) return
  for (const nome of ['CLAUDE.md', 'AGENTS.md']) {
    const file = join(project, nome)
    const atual = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const novo = blocoDeBoot(atual, bootPaths(project, textos.join('\n\n')))
    if (novo !== atual) await writeFile(file, novo)
  }
}

export async function writeWiring(project, manifest) {
  await writeBoot(project, manifest)
  const dir = join(project, '.claude')
  const file = join(dir, 'settings.json')
  let atual = null
  if (existsSync(file)) {
    try {
      atual = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      // Unreadable does NOT authorize rewriting from scratch (R4): the merge would become silent loss of the
      // owner's keys. Fails loudly naming the file — whoever broke the JSON fixes it.
      throw new Error(
        `.claude/settings.json ilegivel (JSON invalido, nada sobrescrito): ${file}\n` +
          `Conserte o JSON ou apague o arquivo para o Tars gerar do zero.`,
      )
    }
  }
  const body = JSON.stringify(claudeSettings(manifest, project, atual), null, 2) + '\n'
  if (existsSync(file) && (await readFile(file, 'utf8')) === body) return []
  await mkdir(dir, { recursive: true })
  await writeFile(file, body)
  return ['.claude/settings.json']
}

// ---------------------------------------------------------------------------
// GIT hooks (slice 3b): Tars generates `.githooks/{pre-commit,commit-msg,pre-push}`
// pointing at the manifest gates. Only when the consumer ALREADY uses its own hooks
// (`.githooks/` exists or `core.hooksPath` already points there): Tars does not swap the
// `core.hooksPath` of whoever did not ask — broken silent wiring is worse than absent.
// ---------------------------------------------------------------------------
export const GIT_HOOKS = ['pre-commit', 'commit-msg', 'pre-push', 'post-commit']
export const DEFAULT_HOOKS_PATH = '.githooks'

/** Where git hooks live: the consumer's `core.hooksPath`, or `null` if it did not declare it. */
export function hooksPathOf(project) {
  try {
    const p = execFileSync('git', ['-C', project, 'config', '--get', 'core.hooksPath'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return p || null
  } catch {
    return null
  }
}

/** The git hooks the manifest actually declares (`[gates].pre-commit`, etc.). */
export function declaredGitHooks(manifest) {
  return GIT_HOOKS.filter((h) => (manifest.gates?.[h] ?? []).length)
}

/**
 * Tars writes the git hooks when the consumer DECLARED a git-hook `[gates]` —
 * the manifest is the explicit request, and sync starts wiring `core.hooksPath` by itself.
 *
 * Before, the trigger was the `.githooks/` FOLDER already existing (or `core.hooksPath` already pointing
 * there): the new consumer declared `pre-commit` and was left with NO hook at all, silently
 * (TARS-BUG-4 / END-SYNC-3, Endurance 14/10). Asking for the gate in the manifest IS asking for the hook.
 *
 * Whoever does not declare a git-hook gate gets no new folder — the `core.hooksPath` of whoever
 * never asked stays untouched. Without `manifest` (pure probe) it falls back to the old folder signal.
 */
export function usesGitHooks(project, hooksPath = hooksPathOf(project), manifest = null) {
  if (manifest && declaredGitHooks(manifest).length) return true
  return hooksPath !== null || existsSync(join(project, DEFAULT_HOOKS_PATH))
}

/** The hooks' effective folder: the declared one, otherwise the project default. */
/**
 * What `check` and `doctor` report beyond the base (Endurance, 01/11): a manifest at a version different
 * from the lock, and a declared git-hook gate with `core.hooksPath` off, where nothing runs on commit.
 */
export function divergenciasDeAdocao(project, manifest, lock) {
  const out = []
  const lockV = lock?.tars?.version
  if (manifest?.version && lockV && manifest.version !== lockV) {
    out.push(`AVISO: .ai/tars.toml declara a versao ${manifest.version}, mas o lock esta em ${lockV} (rode \`tars sync --upgrade\` com o binario da versao que quer, ou acerte \`version\` no manifesto)`)
  }
  const cited = missingBootPaths(project)
  if (cited.length) out.push(`AVISO: the boot cites items this repo does not declare: ${cited.join(', ')}`)
  // What git itself reads, not what the sync would fix.
  const dead = hooksPathOf(project) && deadHooks(project, manifest ?? {}, hooksPathOf(project))
  if (dead) out.push(dead)
  if (declaredGitHooks(manifest ?? {}).length && hooksPathOf(project) === null) {
    out.push('gates de hook git declarados, mas core.hooksPath esta desligado: o commit nao roda gate nenhum (rode `tars sync`)')
  }
  // Doctrine `dados-do-projeto`: perennial data lives in `data/` (BUG-18).
  if (existsSync(join(project, 'var'))) out.push('AVISO: pasta var/ no repo; dado perene mora em data/ (doutrina dados-do-projeto)')
  const dados = join(project, 'data')
  const finalidades = ['runtime', 'dev', 'poc', 'bench']
  const soltos = existsSync(dados) ? readdirSync(dados).filter((d) => !d.startsWith('.') && !finalidades.includes(d)) : []
  if (soltos.length) out.push(`AVISO: data/ fora das finalidades: ${soltos.join(', ')} (doutrina dados-do-projeto)`)
  return out
}

export function effectiveHooksPath(project) {
  const declared = hooksPathOf(project) ?? DEFAULT_HOOKS_PATH
  // An absolute path from the other side of a mount (host x container) makes git skip every hook in silence (kerr, 27/11
  // and 03/12): when it does not exist here and the repo has the same folder, the folder of the repo is the one meant.
  const here = basename(declared)
  return isAbsolute(declared) && !existsSync(declared) && here.startsWith('.') && existsSync(join(project, here)) ? here : declared
}

// ---------------------------------------------------------------------------
// Pruning of orphaned generated output (family D). The generator (rulesync) writes the output of each
// DECLARED skill into `.claude/skills/<nome>`, `.agents/skills/<nome>` and
// `.opencode/skills/<nome>`, but does NOT know how to remove the one that ceased to be declared — a skill
// renamed in the catalog (`fabber-root-cause-debugging` -> `root-cause-debugging`, seo-brain
// 07/10) leaves BOTH in the consumer. Whoever has the memory of the output the generator created is
// sync, so the pruning lives here.
//
// The proof of ownership is the NAME: sync only removes the folder whose name it knows as a
// skill's (manifest NOW + lock of BEFORE), never a foreign folder. A folder with a name sync
// never declared belongs to the project and only goes into a WARNING — deleting what is not ours is the
// 07/10 incident waiting to happen again.
// ---------------------------------------------------------------------------
export const SKILL_TARGETS = ['.claude/skills', '.agents/skills', '.opencode/skills']

/** Skill names sync knows as its own: the manifest NOW + the lock of BEFORE. */
export function knownSkills(manifest, lock) {
  const nomes = new Set(declare(manifest, { tars: null }).filter((e) => e.area === 'skills').map((e) => e.item))
  for (const key of Object.keys(lock?.files ?? {})) {
    const m = key.match(/^skills\/(.+)$/)
    if (m) nomes.add(m[1])
  }
  return nomes
}

/**
 * Skill folders in each tool target. Returns { orphan, foreign }: `orphan` is the
 * output of a KNOWN skill that is no longer declared (prune), `foreign` is a folder whose
 * name sync never declared (the project's — never deleted, only warned). Looks only at the first
 * level: sync never goes into a folder to decide to delete it.
 */
export function prunePlan(project, manifest, lock) {
  const declaradas = new Set(declare(manifest, { tars: null }).filter((e) => e.area === 'skills').map((e) => e.item))
  const conhecidas = knownSkills(manifest, lock)
  const orphan = []
  const foreign = []
  for (const dir of SKILL_TARGETS) {
    const abs = join(project, dir)
    if (!existsSync(abs)) continue
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (!e.isDirectory() || declaradas.has(e.name)) continue
      const rel = `${dir}/${e.name}`
      if (conhecidas.has(e.name)) orphan.push(rel)
      else foreign.push(rel)
    }
  }
  return { orphan, foreign }
}

/** Removes the orphan folders; idempotent (no orphan = nothing deleted). */
export async function pruneOrphans(project, orphans) {
  for (const rel of orphans) await rm(join(project, rel), { recursive: true, force: true })
}

/**
 * Removes the EMPTY folders from the copied base, bottom-up: removing `.ai/base/guards/x.sh`
 * cannot leave `.ai/base/guards/` orphaned, otherwise the consumer piles up dead directories for each
 * withdrawn item. Only deletes an EMPTY folder — project content never counts.
 */
export async function pruneEmptyDirs(root) {
  if (!existsSync(root)) return
  const sub = async (dir) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return false
    }
    for (const e of entries) if (e.isDirectory()) await sub(join(dir, e.name))
    const restantes = await readdir(dir)
    if (!restantes.length && resolve(dir) !== resolve(root)) {
      await rm(dir, { recursive: true, force: true })
      return true
    }
    return false
  }
  await sub(root)
}

/**
 * Hook body: calls the `tars hooks <hook>` engine with `$@` (git passes the message
 * file on commit-msg). The four sources, in order — the most portable first:
 *
 *   1. `$TARS_HOME/dist/tars` — the catalog binary. It is the only path that does NOT depend
 *      on PATH nor Node in the consumer, and `TARS_HOME` already is Tars's contract variable
 *      (tars.mjs reads it first). Before, the body cited `$root/dist/tars` — the CONSUMER's
 *      own binary, which does not exist in whoever only consumes the catalog.
 *   2. `tars` on PATH — global install, also without Node.
 *   3. `$TARS_HOME/tools/framework/tars.mjs` — the engine source IN THE CATALOG. The consumer
 *      does NOT have `tools/framework/`: only what `sync` copied (`.githooks/`, `.ai/`). Without
 *      this source the hook only worked in whoever has the Tars source (incident 11/10: segtools's
 *      `prepare-commit-msg` died with exit 1 and broke EVERY commit).
 *   4. `node "$root/tools/framework/tars.mjs"` — the catalog itself (self mode) and the
 *      consumer that happens to have the source.
 *
 * `TARS_HOME` falls back to `/projects/tars` (the same default as `.githooks/pre-commit`): that is
 * where the hook finds the catalog when git does not export the variable.
 *
 * LOUD failure naming the four: a hook that exits 0 silently is the commit without gate that R4 forbids.
 */
export function hookBody(hook) {
  return (
    '#!/usr/bin/env sh\n' +
    `# Gerado por \`tars sync\` (${hook}) — nao edite a mao: o proximo sync sobrescreve.\n` +
    '# Os gates vem de `[gates]` do .ai/tars.toml (catalogo em .ai/base/gates/, locais do projeto).\n' +
    'set -e\n' +
    'root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"\n' +
    // The commit is judged at THIS worktree's top level (TARS-BUG: kerr, 08/11): TARS_PROJECT
    // inherited from the shell, or exported to point at another checkout, made the gates read
    // that checkout's (empty) index and judge a tree the commit does not touch. The assignment
    // is one-shot (not exported), so the pre-commit body's `exec tars ...` sees it as a command
    // variable and hands it to the engine, and it dies with this hook.
    'TARS_PROJECT="$root"\n' +
    // The default lives in a variable because the error message cites the SOUGHT path:
    // with raw `$TARS_HOME` it would come out empty exactly when the variable does not exist.
    'tars_home="${TARS_HOME:-/projects/tars}"\n' +
    'if [ -x "$tars_home/dist/tars" ]; then exec "$tars_home/dist/tars" hooks ' + hook + ' "$@"; fi\n' +
    'if command -v tars >/dev/null 2>&1; then exec tars hooks ' + hook + ' "$@"; fi\n' +
    'if [ -f "$root/tools/framework/tars.mjs" ]; then exec node "$root/tools/framework/tars.mjs" hooks ' + hook + ' "$@"; fi\n' +
    // SINGLE quotes in the cited text: a backtick inside `"..."` is command substitution —
    // `sh` would EXECUTE `tars sync` while merely BUILDING the error message (Incident: hook mudo).
    'echo "hook ' + hook + ': nao achei o binario do Tars — ponha \'tars\' no PATH deste shell; procurei $tars_home/dist/tars, \'tars\' no PATH e $root/tools/framework/tars.mjs" >&2\n' +
    'exit 1\n'
  )
}

/**
 * The authorship mark: the body sync generates carries this line. A file WITHOUT it belongs to the owner —
 * sync never overwrites it (incident 07/10: segtools's 319-line `.githooks/pre-commit`
 * was swapped for the generic body, silently). Ownership is declared in the file itself,
 * never inferred from the folder's existence.
 */
export const OWNED = '# Gerado por `tars sync`'

/**
 * Ensures the hook's execution bit ALSO in the git INDEX (`100755`), when the file is already
 * versioned. Git decides whether to run the hook by the INDEX mode, not the disk's: a
 * consumer that committed `.githooks/prepare-commit-msg` as `100644` keeps the commit
 * swallowed silently ("was ignored because it's not set as executable") even after sync
 * rewrites the content and the disk becomes executable — `checkout` restores `100644`.
 *
 * Outside a git repository, or with the hook not tracked yet, there is nothing to fix (the
 * disk is enough): silence, not failure — `git ls-files` returns empty in those cases.
 */
async function writeGitHookMode(project, hooksPath, hook, file) {
  const rel = posix(join(hooksPath, hook))
  let tracked = ''
  try {
    tracked = execFileSync('git', ['-C', project, 'ls-files', '-s', '--', rel], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'], // outside a repo: git yells on stderr; here it is only the probe
    })
  } catch {
    return // outside a git repo: the disk is the only witness
  }
  if (!tracked.trim()) return // not tracked: whoever versions it decides the mode later
  if (tracked.trim().split(/\s+/)[0] === '100755') return // already right
  try {
    execFileSync('git', ['-C', project, 'update-index', '--chmod=+x', '--', rel], { stdio: 'ignore' })
  } catch {
    // Read-only index or git missing from PATH: the disk is already executable and
    // `deadHooks` (POSIX) does not fail. We do not turn it into an error so as not to break the whole sync.
    await chmod(file, 0o755)
  }
}

/**
 * Wires `core.hooksPath` to the hooks directory when the consumer DECLARED a git-hook gate
 * and `core.hooksPath` does not point there yet. Without this sync generates the files and
 * git keeps running the empty `.git/hooks` — hook on disk, commit without gate (TARS-BUG-4).
 *
 * Only touches it when: (a) there is a declared git gate, (b) the consumer does NOT have its own
 * `core.hooksPath` pointing elsewhere (idempotent: if it already points there, nothing changes), and (c) the target
 * dir is THIS project's (`.git` present). Outside a git repo, silence: there is nothing
 * to wire.
 */
async function wireHooksPath(project, hooksPath) {
  if (hooksPathOf(project) === hooksPath) return false // already points there (idempotent)
  if (!existsSync(join(project, '.git'))) return false // outside a git repo: nothing to wire
  try {
    execFileSync('git', ['-C', project, 'config', 'core.hooksPath', hooksPath], { stdio: 'ignore' })
    return true
  } catch {
    return false // git missing/read-only index: the disk already has the hooks
  }
}

/** Generates the declared git hooks; idempotent (same content, nothing changes). */
export async function writeGitHooks(
  project,
  manifest,
  hooksPath = effectiveHooksPath(project),
  adopt = [],
) {
  if (!usesGitHooks(project, hooksPathOf(project), manifest)) return []
  const dir = resolve(project, hooksPath)
  const wrote = []
  await mkdir(dir, { recursive: true })
  // Declaring the gate IS asking for the hook: `core.hooksPath` starts pointing here without the
  // consumer having to configure git by hand (that was the TARS-BUG-4 hole).
  if (await wireHooksPath(project, hooksPath)) wrote.push(`git config core.hooksPath=${hooksPath}`)
  // `prepare-commit-msg` accompanies `commit-msg`: it is who INJECTS the type emoji (the
  // `validate-commit.mjs --inject`), without which `commit-msg` fails a message written
  // by hand without an emoji. Declaring `commit-msg` brings both — the pair is a single thing.
  const alvos = declaredGitHooks(manifest)
  if (alvos.includes('commit-msg')) alvos.push('prepare-commit-msg')
  const alheios = []
  for (const hook of alvos) {
    const file = join(dir, hook)
    const body = hookBody(hook)
    const existe = existsSync(file)
    const atual = existe ? await readFile(file, 'utf8') : null
    if (existe && atual === body) {
      // Idempotent in CONTENT — but the execution bit may be wrong (the consumer
      // committed the hook as 644, or the disk lost the bit). Without fixing it HERE, the `continue`
      // leaves the hook dead and `deadHooks` fails right below; and git swallows the commit
      // silently ("was ignored because it's not set as executable"). Fixes the disk AND the
      // index: two witnesses, and git only looks at the index one.
      if (!hookVivo(file)) await chmod(file, 0o755)
      await writeGitHookMode(project, hooksPath, hook, file)
      continue
    }
    if (existe && !atual.includes(OWNED)) {
      // Owner's file: only writes with `--adopt` (and keeps the original in `.bak`).
      if (!adopt.includes(hook)) {
        alheios.push(`${hooksPath}/${hook}`)
        continue
      }
      await writeFile(file + '.bak', atual)
    }
    await writeFile(file, body, { mode: 0o755 })
    // `writeFile` with `mode` does NOT change the bit of one that ALREADY exists: adopting a project hook
    // (0644) without chmod would leave the hook dead and `deadHooks` would fail the sync right below.
    await chmod(file, 0o755)
    await writeGitHookMode(project, hooksPath, hook, file)
    wrote.push(`${hooksPath}/${hook}`)
  }
  // R4: loud failure naming each file and the two ways out — adopt, or declare the gate as local.
  if (alheios.length) {
    const names = alheios.map((f) => `  - ${f}`).join('\n')
    throw new Error(
      `hook do projeto sem a marca de autoria (nada sobrescrito):\n${names}\n` +
        `Adote com \`tars sync --adopt <hook>\` (o original fica em <hook>.bak) ou declare o gate como local.`,
    )
  }
  return wrote
}

/**
 * Is the hook ALIVE — can git execute it? The execution bit is the proof on POSIX.
 *
 * On win32 it does NOT EXIST: NTFS keeps only the read-only attribute, and `statSync().mode`
 * returns 0666 for everyone — requiring `0o111` failed EVERY hook of the Windows consumer
 * saying "nao executavel" and `tars sync` died right after writing the correct hooks
 * (Incident: `HOOKS MORTOS` with the hook in place). There, what runs the hook is the `sh` of
 * Git for Windows, and what makes the file a script — not just any binary — is the
 * shebang. Same coverage, another witness: exists + `#!`.
 */
export function hookVivo(file, { win32 = process.platform === 'win32' } = {}) {
  if (!existsSync(file) || !statSync(file).isFile()) return false
  if (!win32) return Boolean(statSync(file).mode & 0o111)
  try {
    return readFileSync(file, 'utf8').startsWith('#!')
  } catch {
    return false
  }
}

/**
 * The consumer USES its own hooks but no manifest hook is ALIVE on disk: git
 * swallows the commit silently (it was Tars's own failure, 07/10 — `.githooks` pointed at but
 * nonexistent). Returns the error message (R4) or `null` when all is well.
 */
export function deadHooks(project, manifest, hooksPath = effectiveHooksPath(project)) {
  if (!usesGitHooks(project, hooksPathOf(project), manifest)) return null
  const esperados = declaredGitHooks(manifest)
  if (!esperados.length) return null
  const dir = resolve(project, hooksPath)
  if (!existsSync(dir)) return `HOOKS MORTOS: core.hooksPath=${hooksPath} nao existe — nenhum gate roda (rode \`tars sync\`)`
  const faltando = esperados.filter((h) => !hookVivo(join(dir, h)))
  return faltando.length
    ? `HOOKS MORTOS: ${faltando.map((h) => `${hooksPath}/${h}`).join('; ')} ausente/nao executavel — nenhum gate roda (rode \`tars sync\`)`
    : null
}

// ---------------------------------------------------------------------------
// init — the consumer's entry door (docs/TARS.md §Catalogo-alvo: "the entry
// door is `tars init`"). Creates the minimal manifest and the empty memory, and already runs
// sync: a project that consumes nothing does not need `tars.toml`.
// ---------------------------------------------------------------------------
export const MANIFEST_TEMPLATE = `# Manifesto do consumidor do Tars (docs/TARS.md §Modelo). So' o DECLARADO vem.
# As listas abaixo estao vazias de proposito: descomente e preencha o que este projeto
# usa. O MOTOR vem sempre (ai-memory, ai-layer-check, o sync e os hooks), sem declarar.
[tars]
version = "\${version}"
skills  = ["tars-adoption"]                         # roteiro de adoção; ex. de outras: "agent-coordination", "segtools-sdd"
rules   = []                                        # ex.: ["base"]
memory  = []                                        # fatias da memoria base por tema, ex.: ["git", "db"]
guards  = []                                        # ex.: ["block-secret-dump", "sessionstart-context-digest"]
governance = []                                     # ex.: ["EVOLUTION", "source-of-truth"]

# Matcher do PreToolUse por guard (opcional). Default: "Bash|PowerShell" (guard de shell).
# Guard que julga CONTEUDO/arquivo roda na ferramenta que escreve, nao no Bash:
# [hooks.guard]
# "daneel-acoes" = "Edit|Write"

# Ambiente extra do agente (opcional). O sync SEMPRE injeta o nao interativo
# (GIT_TERMINAL_PROMPT=0, GCM_INTERACTIVE=never, GIT_SSH_COMMAND com BatchMode).
# Descomente so' o que este projeto acrescenta:
# [env]
# MINHA_CHAVE = "valor"

# Identidade de automacao do projeto (opcional; comando: tars identity). O campo bot e' a
# REF no cofre (o mesmo 1Password do tars secrets), nunca o valor da chave:
# [identity]
# actor = "daneel"
# bot = "op://secrets/daneel-bot/homelab/auth-ssh-key"
# key_file = "/home/daneel/.ssh/id_daneel"
# hosts = ["hermes", "nuc"]
# known_hosts = "/home/daneel/.ssh/known_hosts"

[gates]
pre-commit = []                                     # do catalogo: commit-msg, gitleaks, no-add-all, layout-check, ds-gate
pre-push   = []                                     # do catalogo: full-check
local      = []                                     # do PROJETO (moradia propria, nao entra no lock): ex.: ["tools/gates/meu.sh"]
`

/** Creates the minimal manifest and the empty memory, and syncs. */
export async function init({ tars = findTars(), project = process.cwd(), log = console.log } = {}) {
  const manifestPath = join(project, '.ai', 'tars.toml')
  // LOUD failure before writing: a project that already has a manifest is not initialized
  // over it (`init` never guesses what belonged to the project).
  if (existsSync(manifestPath)) throw new Error(`ja' existe ${relative(project, manifestPath)} — projeto ja' inicializado (edite a mao)`)
  const version = readVersion(tars) ?? 'v0.0'
  await mkdir(join(project, '.ai', 'memory'), { recursive: true })
  await writeFile(manifestPath, MANIFEST_TEMPLATE.replace('${version}', version))
  const r = await sync({ tars, project, log })
  log(`init: ${relative(project, manifestPath)} + .ai/memory/ criados (Tars ${version}); rode \`tars sync\` apos declarar itens.`)
  // `init` did NOT warn that without a git-hook gate there is no commit-msg/pre-commit: the
  // new consumer committed with no gate at all thinking it was covered (TARS-BUG-4).
  const manifest2 = await readManifest(project)
  if (!declaredGitHooks(manifest2).length)
    log('init: nenhum gate de hook git declarado — sem `[gates].commit-msg`/`pre-commit` o repo comita SEM GATE (declare e rode `tars sync`).')
  return { manifest: manifestPath, version, wrote: r.wrote }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function arg(name) {
  const i = process.argv.indexOf(name)
  return i === -1 ? null : process.argv[i + 1]
}

// `bun build --compile`: in EVERY embedded module `import.meta.url` becomes the entrypoint's
// (`/$bunfs/root/tars`), so this guard would also become true when
// `tars.mjs` merely imports the module — `dist/tars --help` answered with the main from here.
// `tars` marked in argv disables the auto-run (tars.mjs) without removing the file's direct use.
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const [cmd = 'sync'] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const check = process.argv.includes('--check')
  try {
    const opts = {
      tars: resolve(arg('--tars') ?? findTars()),
      project: resolve(arg('--project') ?? process.cwd()),
    }
    if (cmd === 'init') {
      await init(opts)
    } else if (cmd === 'sync') {
      const r = await sync({ ...opts, check })
      const bad = check && (r.missing.length || r.stale.length || r.absent.length)
      if (bad) {
        console.error('\nbase do Tars inconsistente (rode `tars sync`).')
        process.exit(1)
      }
      if (check) console.log('base do Tars ok.')
    } else {
      throw new Error(`comando desconhecido: '${cmd}' (use sync | init)`)
    }
  } catch (err) {
    console.error(`tars ${cmd}: ${err.message}`)
    process.exit(1)
  }
}

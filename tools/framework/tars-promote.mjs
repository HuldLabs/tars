#!/usr/bin/env node
// `tars promote` — raises ONE item proven in a consumer project to the Tars
// CATALOG (docs/TARS.md §Memoria em duas camadas / §Fatias 5). It is the reverse path of
// `tars-sync.mjs` (which PULLS from the catalog): here the origin is the project and the destination is
// Tars. It lives in the Tars repo because it writes to its catalog — the consumer project
// only points here.
//
// Scope of this slice (what the issue asks):
//   * SLICE 1 — memory fact and skill. A fact BECOMES the file `memory/agent/<name>.md`
//     (the base layer's shape, TARS-MEM-2): derived from the project's `statement`/`description`,
//     with minimal frontmatter. The project is the source of the TEXT, not of the file.
//   * SLICE 2 — local gate (`[gates].local` of the manifest), which becomes `gates/<nome>/`
//     with a minimal `GATE.md` for the owner to complete (see the header of `promote`).
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findTars, readManifest } from './tars-sync.mjs'

// ---------------------------------------------------------------------------
// Memory: the TWO formats of the repo (the same neutral source as `ai-memory.mjs`)
// ---------------------------------------------------------------------------
// 1. `agent/<name>.md` — `name`/`description` frontmatter (the shape of curated facts).
// 2. `operational-memory.jsonl` — one entry per line, with `id` (`mem-<slug>`).
export async function loadMemory(project, item) {
  const dir = join(project, '.ai', 'memory')
  const agentFile = join(dir, 'agent', item.endsWith('.md') ? item : `${item}.md`)
  if (existsSync(agentFile)) {
    const raw = await readFile(agentFile, 'utf8')
    const { meta, body } = splitFrontmatter(raw)
    return { kind: 'agent', name: meta.name ?? basename(agentFile, '.md'), description: meta.description ?? '', body }
  }
  // Without the explicit `mem-` the search is by the whole `id`: `pendencia-ortografica` would not
  // find `mem-pendencia-ortografica-...` if the prefix were implicit.
  const id = /^mem-/.test(item) ? item : `mem-${item}`
  const jsonl = join(dir, 'operational-memory.jsonl')
  if (existsSync(jsonl)) {
    for (const line of (await readFile(jsonl, 'utf8')).split('\n')) {
      if (!line.trim()) continue
      const e = JSON.parse(line)
      if (e.id === item || e.id === id) {
        return { kind: 'jsonl', name: id, description: e.statement ?? '', body: entryBody(e) }
      }
    }
  }
  throw new Error(
    `item de memoria '${item}' nao existe em ${relative(project, dir)}: ` +
      `procurado em agent/${item}.md e como '${id}' em operational-memory.jsonl`,
  )
}

/** Simple YAML frontmatter (`name`/`description`; the rest is ignored) + body. */
export function splitFrontmatter(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!m) return { meta: {}, body: raw }
  const meta = {}
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+)\s*:\s*(.*)$/)
    if (kv) meta[kv[1]] = kv[2].trim()
  }
  return { meta, body: m[2] }
}

/** Body of the fact from the JSONL entry (what is useful without being the raw line). */
function entryBody(e) {
  return [
    e.statement ?? '',
    '',
    `**Why:** promovido da memoria operacional de \`scope: ${e.scope}\` (${e.ts}).`,
    `**How to apply:** ${e.durability === 'durable' ? 'fato durável' : 'fato efêmero'} — confirme a prova em \`source_refs\` antes de aplicar.`,
  ].join('\n')
}

/** Namespace of the fact in the catalog: without `id` the origin id carries its repo. */
const slug = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

/** File of the fact in the catalog: `memory/agent/<name>.md` (tars-sync LAYOUT). */
export const memoryDest = (tars, fact) => join(tars, '.ai', 'memory', 'agent', `${fact.name}.md`)

export function renderMemory(fact) {
  return `---\nname: ${fact.name}\ndescription: ${fact.description.replace(/\s+/g, ' ').trim()}\n---\n\n${fact.body.trim()}\n`
}

/**
 * Fact (memory) of the project -> Tars catalog.
 *
 * File format (decision of this slice, reviewable by the owner): `memory/agent/<name>.md`
 * with minimal `name`/`description` frontmatter — the SAME shape that `tars sync` copies
 * to `.ai/base/memory/agent/`, so the base already comes ready for `ai-memory` to read.
 * It differs from `ai-memory.mjs`'s `seed-agent` (JSONL with statement+source_refs and fixed
 * prose of "the memory index"): here the promoted item is a curated FACT, not a seed.
 */
export async function promoteMemory({ project, tars, item, log = console.log }) {
  const fact = await loadMemory(project, item)
  const dest = memoryDest(tars, fact)
  if (existsSync(dest)) throw new Error(`ja' existe no Tars: ${relative(tars, dest)} (promocao nao sobrescreve; revise a mao)`)
  await mkdir(dirname(dest), { recursive: true })
  await writeFile(dest, renderMemory(fact))
  log(`promove memoria/${fact.name}: ${relative(project, join(project, '.ai', 'memory'))} -> ${relative(tars, dest)}`)
  return { area: 'memory', item: fact.name, dest }
}

// ---------------------------------------------------------------------------
// Skill: the whole folder goes up as it is
// ---------------------------------------------------------------------------
export const skillSrc = (project, name) => join(project, '.ai', 'skills', name)

export async function promoteSkill({ project, tars, item, log = console.log }) {
  const src = skillSrc(project, item)
  if (!existsSync(src)) throw new Error(`skill '${item}' nao existe em ${relative(project, src)}`)
  const dest = join(tars, '.ai', 'skills', item)
  if (existsSync(dest)) throw new Error(`ja' existe no Tars: ${relative(tars, dest)} (promocao nao sobrescreve; revise a mao)`)
  await mkdir(dirname(dest), { recursive: true })
  await cp(src, dest, { recursive: true })
  log(`promove skills/${item}: ${relative(project, src)} -> ${relative(tars, dest)}`)
  return { area: 'skills', item, dest }
}

// ---------------------------------------------------------------------------
// Local gate: manifest's `[gates].local` -> `gates/<nome>/` with a minimal GATE.md
// ---------------------------------------------------------------------------
/**
 * A project that does NOT declare `[gates].local` has no local gate: promoting it is a mistake
 * (the item is not in use there). A declared path that does not exist also fails — the
 * same LOUD failure as sync when the declared item is not there.
 */
export async function resolveLocalGate(project, manifest, name) {
  const declared = (manifest?.gates?.local ?? []).map((p) => String(p).replace(/^\.\//, ''))
  const wanted = declared.find((p) => basename(p, extname(p)) === name)
  if (!wanted) {
    throw new Error(
      `gate local '${name}' nao esta' em [gates].local do .ai/tars.toml` +
        (declared.length ? ` (declarados: ${declared.join(', ')})` : ' (nenhum gate local declarado)'),
    )
  }
  const src = join(project, wanted)
  if (!existsSync(src)) throw new Error(`gate local '${name}' declarado como '${wanted}' e' inexistente em ${relative(project, src)}`)
  return { src, declared: wanted }
}

const extname = (p) => {
  const b = basename(p)
  const i = b.lastIndexOf('.')
  return i > 0 ? b.slice(i) : ''
}

/** Name of the gate in the catalog: the declared file WITHOUT extension (the folder is the item). */
export const gateName = (declared) => basename(declared, extname(declared))

export function renderGateDoc(name, declared) {
  return [
    `# gate: ${name}`,
    '',
    'Promovido de um projeto consumidor (`[gates].local`). A FICHA abaixo e´ o contrato do',
    'catalogo — o dono completa o que ficou em branco antes do gate entrar em uso.',
    '',
    '## O que cobra',
    '',
    'TODO (dono): descreva em uma frase o que este gate impede.',
    '',
    '## Em que hook',
    '',
    `TODO (dono): declare em \`[gates]\` do \`.ai/tars.toml\` dos consumidores (\`pre-commit\` | \`pre-push\`).`,
    '',
    '## Stacks',
    '',
    '`any` TODO (dono): ajuste para `any` | `ts` | `python`.',
    '',
    '## Parametros',
    '',
    `TODO (dono): os parametros vem do config do projeto (\`[gates.params.${name}]\`).`,
    '',
    '## Adaptador no projeto',
    '',
    `Vestigio da declaracao de origem: \`${declared}\`.`,
    '',
  ].join('\n')
}

export async function promoteGate({ project, tars, item, log = console.log }) {
  const manifest = await readManifest(project)
  const { src, declared } = await resolveLocalGate(project, manifest, item)
  const name = gateName(declared)
  const dest = join(tars, '.ai', 'gates', name)
  if (existsSync(dest)) throw new Error(`ja' existe no Tars: ${relative(tars, dest)} (promocao nao sobrescreve; revise a mao)`)
  await mkdir(dest, { recursive: true })
  await cp(src, join(dest, basename(src)))
  await writeFile(join(dest, 'GATE.md'), renderGateDoc(name, declared))
  log(`promove gates/${name}: ${declared} -> ${relative(tars, dest)} (GATE.md a completar)`)
  return { area: 'gates', item: name, dest }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const AREA = { memory: promoteMemory, skill: promoteSkill, gate: promoteGate }

function arg(name) {
  const i = process.argv.indexOf(name)
  return i === -1 ? null : process.argv[i + 1]
}

// `TARS_AS_MODULE` turns off auto-run when `tars.mjs` imports the module in
// `bun build --compile` mode (there the import.meta.url of every embedded module becomes the entrypoint's).
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const area = arg('--area')
  const item = arg('--item')
  try {
    if (!AREA[area]) throw new Error(`use --area <${Object.keys(AREA).join('|')}> e --item <nome>`)
    if (!item) throw new Error('falta --item <nome>')
    await AREA[area]({
      tars: resolve(arg('--tars') ?? findTars()),
      project: resolve(arg('--project') ?? process.cwd()),
      item,
    })
    console.log('promocao escrita no working tree do Tars (nao commitada: revise antes).')
  } catch (err) {
    console.error(`tars promote: ${err.message}`)
    process.exit(1)
  }
}

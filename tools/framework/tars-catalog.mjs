// `tars catalog`: the available catalog and, in a repo, what has not yet been ASSESSED. Read-only.
//
// `adopt` says whether the installation is up; `sync` only brings what is declared. Nobody answered
// "what of the catalog serves this repo?", and a new item of a new version went by unseen.
// Each item ends up declared, refused (with the why, in `.ai/catalog-decisions.json`) or pending.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const md = (f) => (f.endsWith('.md') && f !== 'MEMORY.md' ? f.replace(/\.md$/, '') : null)
/** Every area the sync copies is evaluated here; a test compares the two lists. */
export const AREAS = [
  { area: 'gates', ficha: (n) => `${n}/GATE.md`, nome: (f) => (/\.(mjs|md)$/.test(f) ? null : f) },
  { area: 'skills', ficha: (n) => `${n}/SKILL.md`, nome: (f) => f },
  { area: 'guards', ficha: () => null, nome: (f) => (/^(test-|lib-)/.test(f) || !f.endsWith('.sh') ? null : f.replace(/\.sh$/, '')) },
  { area: 'governance', ficha: (n) => `${n}.md`, nome: (f) => (f.endsWith('.md') ? f.replace(/\.md$/, '') : null) },
  { area: 'rules', ficha: (n) => `${n}.md`, nome: md },
  { area: 'memory', pasta: 'memory/agent', ficha: (n) => `${n}.md`, nome: md },
  { area: 'contracts', ficha: (n) => `${n}/CONTRATO.md`, nome: (f, dir) => (existsSync(join(dir, f, 'v1')) ? `${f}/v1` : null) },
]

/** The line that describes the item: frontmatter `description:`, `O que cobra` or the 1st text. */
export function resumo(txt = '') {
  const d = /^description:\s*(.+)$/m.exec(txt)
  const c = /\*\*O que cobra\*\*\s*[—-]\s*(.+)/.exec(txt)
  const t = txt.split(/\r?\n/).find((l) => l.trim() && !/^(---|#|root:)/.test(l))
  return (d?.[1] ?? c?.[1] ?? t ?? '').replace(/^["']|["']$/g, '').slice(0, 160)
}

/** What a guard does: the first sentence of the comment at the top of its script (B4). */
export function guardSummary(script) {
  const lines = script.split('\n').slice(1)
  const end = lines.findIndex((l) => !l.startsWith('#'))
  const text = lines.slice(0, end === -1 ? undefined : end).map((l) => l.replace(/^#\s?/, '')).join(' ')
  return (/^.*?[.:](?=\s|$)/.exec(text)?.[0] ?? text).replace(/:$/, '.').slice(0, 160)
}

/** Short hash of the card: a refusal is valid only for the text it was decided on. */
export const fichaHash = (txt) => createHash('sha256').update(txt.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12)

/** Why a recorded refusal does not count, or null. */
export function recusaInvalida(item, d) {
  if (String(d?.because ?? '').trim().length < 20) return 'motivo com menos de 20 caracteres'
  if (item.ficha && !d.card) return 'recusa sem o hash da ficha lida'
  if (item.ficha && d.card !== item.ficha) return 'a ficha mudou desde a recusa'
  return null
}

export function listar(tars) {
  return AREAS.flatMap(({ area, pasta, ficha, nome }) => {
    const dir = join(tars, '.ai', pasta ?? area)
    if (!existsSync(dir)) return []
    return readdirSync(dir).map((f) => nome(f, dir)).filter(Boolean).sort().map((item) => {
      const f = ficha(item) && join(dir, ficha(item))
      const txt = f && existsSync(f) ? readFileSync(f, 'utf8') : ''
      const summary = area === 'guards' ? guardSummary(readFileSync(join(dir, `${item}.sh`), 'utf8')) : txt ? resumo(txt) : ''
      return { area, item, resumo: summary, ficha: txt ? fichaHash(txt) : null }
    })
  })
}

/** Joins catalog, manifest and decisions. Declared in any hook of `[gates]` counts. */
export function avaliar(itens, manifest = {}, decisoes = {}) {
  // `agent_gates` is adoption too: sync copies it and wires the gate (Endurance, 01/11).
  const gates = [...Object.values(manifest.gates ?? {}).flat(), ...(manifest.agentGates ?? [])]
  const declarados = (area) => (area === 'gates' ? gates : (manifest[area] ?? []))
  return itens.map((i) => {
    const d = decisoes[`${i.area}/${i.item}`]
    if (declarados(i.area).some((x) => String(x).replace(/\.sh$/, '') === i.item)) return { ...i, estado: 'adotado', porque: null }
    const invalida = d ? recusaInvalida(i, d) : null
    if (d && !invalida) return { ...i, estado: 'recusado', porque: d.because }
    return { ...i, estado: 'pendente', porque: invalida }
  })
}

export function markdown(itens) {
  const linhas = ['# Catálogo do Tars', '', 'Gerado por `tars catalog --md`; não edite à mão.', '']
  for (const { area } of AREAS) {
    linhas.push(`## ${area}`, '', '| Item | O que é |', '|---|---|')
    for (const i of itens.filter((x) => x.area === area)) linhas.push(`| \`${i.item}\` | ${i.resumo.replace(/\|/g, '\\|')} |`)
    linhas.push('')
  }
  return linhas.join('\n')
}

const DECISIONS = '.ai/catalog-decisions.json'
const OLD_DECISIONS = '.ai/catalogo-decisoes.json'
const OLD_KEYS = { porque: 'because', evidencia: 'evidence', ficha: 'card' }

/** The decisions of the repo. Portuguese keys or file name are refused: `tars catalog --migrate` renames them. */
export function lerDecisoes(project) {
  const old = join(project, OLD_DECISIONS)
  const f = join(project, DECISIONS)
  if (existsSync(old)) throw new Error(`${OLD_DECISIONS} is the old name with Portuguese keys; run \`tars catalog --migrate\``)
  if (!existsSync(f)) return {}
  const decisions = JSON.parse(readFileSync(f, 'utf8'))
  const bad = Object.entries(decisions).filter(([, d]) => Object.keys(OLD_KEYS).some((k) => k in (d ?? {}))).map(([id]) => id)
  if (bad.length) throw new Error(`${DECISIONS}: Portuguese keys (porque, evidencia, ficha) in ${bad.join(', ')}; run \`tars catalog --migrate\``)
  return decisions
}

/** Renames the old file and its keys, keeping every value. Idempotent. */
export function migrateDecisions(project) {
  const old = join(project, OLD_DECISIONS)
  const f = join(project, DECISIONS)
  const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {})
  const before = read(f)
  const previous = read(old)
  const clash = Object.keys(previous).filter((id) => id in before)
  if (clash.length) throw new Error(`the same decision in both files: ${clash.join(', ')}; keep one by hand`)
  const entries = Object.entries({ ...previous, ...before })
  if (!entries.length) return 0
  const rename = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [OLD_KEYS[k] ?? k, v]))
  writeFileSync(f, `${JSON.stringify(Object.fromEntries(entries.map(([id, d]) => [id, rename(d)])), null, 2)}\n`)
  if (existsSync(old)) rmSync(old)
  return entries.length
}

/** `catalog --refuse <area/item> --because <text>`: records the reason and the hash of the card. */
export function recusar(project, itens, alvo, porque) {
  const i = itens.find((x) => `${x.area}/${x.item}` === alvo)
  if (!i) throw new Error(`item fora do catalogo: ${alvo}`)
  const d = { because: porque, ...(i.ficha ? { card: i.ficha } : {}) }
  const invalida = recusaInvalida(i, d)
  if (invalida) throw new Error(`recusa de ${alvo}: ${invalida}`)
  const todas = { ...lerDecisoes(project), [alvo]: d }
  writeFileSync(join(project, '.ai', 'catalog-decisions.json'), JSON.stringify(todas, null, 2) + '\n')
}

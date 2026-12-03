// `tars catalog`: o catalogo disponivel e, num repo, o que ainda nao foi AVALIADO. So' le.
//
// O `adopt` diz se a instalacao esta' de pe; o `sync` so' traz o declarado. Ninguem respondia
// "o que do catalogo serve a este repo?", e item novo de versao nova passava sem ser visto.
// Cada item fica declarado, recusado (com o porque, em `.ai/catalogo-decisoes.json`) ou pendente.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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

/** A linha que descreve o item: `description:` do frontmatter, `O que cobra` ou o 1o texto. */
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
  if (String(d?.porque ?? '').trim().length < 20) return 'motivo com menos de 20 caracteres'
  if (item.ficha && !d.ficha) return 'recusa sem o hash da ficha lida'
  if (item.ficha && d.ficha !== item.ficha) return 'a ficha mudou desde a recusa'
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

/** Junta catalogo, manifesto e decisoes. Declarado em qualquer hook de `[gates]` conta. */
export function avaliar(itens, manifest = {}, decisoes = {}) {
  // `agent_gates` tambem e' adocao: o sync copia e liga o gate (Endurance, 01/11).
  const gates = [...Object.values(manifest.gates ?? {}).flat(), ...(manifest.agentGates ?? [])]
  const declarados = (area) => (area === 'gates' ? gates : (manifest[area] ?? []))
  return itens.map((i) => {
    const d = decisoes[`${i.area}/${i.item}`]
    if (declarados(i.area).some((x) => String(x).replace(/\.sh$/, '') === i.item)) return { ...i, estado: 'adotado', porque: null }
    const invalida = d ? recusaInvalida(i, d) : null
    if (d && !invalida) return { ...i, estado: 'recusado', porque: d.porque }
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

export function lerDecisoes(project) {
  const f = join(project, '.ai', 'catalogo-decisoes.json')
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
}

/** `catalog --refuse <area/item> --because <text>`: records the reason and the hash of the card. */
export function recusar(project, itens, alvo, porque) {
  const i = itens.find((x) => `${x.area}/${x.item}` === alvo)
  if (!i) throw new Error(`item fora do catalogo: ${alvo}`)
  const d = { porque, ...(i.ficha ? { ficha: i.ficha } : {}) }
  const invalida = recusaInvalida(i, d)
  if (invalida) throw new Error(`recusa de ${alvo}: ${invalida}`)
  const todas = { ...lerDecisoes(project), [alvo]: d }
  writeFileSync(join(project, '.ai', 'catalogo-decisoes.json'), JSON.stringify(todas, null, 2) + '\n')
}

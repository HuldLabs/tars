#!/usr/bin/env node
// `tars handoff check [HANDOFF.md]` — the handoff becomes a CHECKABLE contract. TARS-CONSUME slice 4,
// item 3 (sources: `/workspace/.cache/tars-research/RELATORIO.md` Tema 2 — "nao ha' tars handoff
// check: nothing verifies that the HANDOFF has state+next+session and matches git"; and the
// intention taxonomy of farmega.v2 `.ai/agents/_shared/handoff-taxonomy.toml`, HEAD 617239d).
//
// WHY IT EXISTS: the HANDOFF is the cursor the next agent reads first, but nothing enforced that
// it were ALIVE. A HANDOFF from three days ago, with a branch that was already deleted, costs a whole
// session of rework. The check judges the TOP SECTION (the cursor, not the history):
//   1. "Proximo passo" present (without it the successor does not know where to start);
//   2. each cited sha exists in the repo;
//   3. recent date (<= MAX_DIAS);
//   4. the cited branch exists in git (the state matches the tree).
//
// INTENTION TAXONOMY (optional): when the top brings `Intencao: <id>`, the id must be one of the
// 6 (port of farmega.v2, reduced). Absent field = does not fail (the old handoff comes in little by
// little); present and invalid = fails.
//
// Usage:
//   node tools/framework/tars-handoff.mjs check [HANDOFF.md] [--cwd <dir>] [--json] [--dias N]
//   tars handoff check [HANDOFF.md]
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, resolve } from 'node:path'

/** The 6 handoff intentions (reduced port of `handoff-taxonomy.toml`, 8 -> 6). */
export const INTENTS = ['clarify-scope', 'implement-change', 'review-change', 'validate-risk', 'shape-runtime', 'escalate-conflict']
/** Maximum age of the cursor, in days. Above that the state has probably changed already. */
export const MAX_DIAS = 7
/** `## ` header (level-2 section). */
const SECAO = /^##\s/
/** The STATE section is the cursor: the title names state/status/session. */
const SECAO_ESTADO = /^##\s+.*\b(estado|status|sess[ãa]o|agora)\b/i

/**
 * The CURSOR section: the `## Estado em ...` header (or the first `##`, if none names
 * state) up to the next `##`. The top of the file (header + the `>` block) is an index, not
 * a cursor; cutting at the FIRST `##` read the index and never found the "Proximo passo".
 */
export function topoDoHandoff(md) {
  const linhas = String(md).split(/\r?\n/)
  let inicio = linhas.findIndex((l) => SECAO_ESTADO.test(l))
  if (inicio === -1) inicio = linhas.findIndex((l) => SECAO.test(l))
  if (inicio === -1) return String(md)
  let fim = linhas.length
  for (let i = inicio + 1; i < linhas.length; i++) {
    if (SECAO.test(linhas[i])) { fim = i; break }
  }
  return linhas.slice(inicio, fim).join('\n')
}

/** "Proximo passo" present? Accepts "Próximo passo:", "Proximo passo", "*Proximo passo*". */
export function temProximoPasso(topo) {
  return /pr[oó]ximo\s+passo/i.test(topo)
}

/** Most recent date of the top: `DD/MM/YYYY`, `DD/MM` (current year) or `YYYY-MM-DD`. */
export function dataDoTopo(topo, hoje = new Date()) {
  let melhor = null
  const guarda = (d) => { if (d && (!melhor || d > melhor)) melhor = d }
  for (const m of String(topo).matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) guarda(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])))
  for (const m of String(topo).matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)) {
    const ano = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : hoje.getUTCFullYear()
    guarda(new Date(Date.UTC(ano, +m[2] - 1, +m[1])))
  }
  return melhor
}

/** The intention declared in the top (`Intencao: <id>`), or null if there is no field. */
export function intentDoTopo(topo) {
  const m = /inten[cç][aã]o\s*:\s*([a-z-]+)/i.exec(topo)
  return m ? m[1].toLowerCase() : null
}

/**
 * Judges the handoff. `git` injectable; `hoje` injectable (the test does not depend on the clock).
 * Returns `{ ok, erros, avisos, data, branch, shas }`.
 */
export function checkHandoff(file, { cwd = process.cwd(), git, hoje = new Date(), dias = MAX_DIAS } = {}) {
  const corre = git ?? ((args) => spawnSync('git', args, { cwd, encoding: 'utf8' }))
  const erros = []
  const avisos = []
  if (!existsSync(file)) return { ok: false, erros: [`HANDOFF nao encontrado: ${file}`], avisos, data: null, branch: null, shas: [] }
  const topo = topoDoHandoff(readFileSync(file, 'utf8'))

  if (!temProximoPasso(topo)) erros.push("secao do topo sem 'Proximo passo' (o sucessor nao sabe por onde comecar)")

  // SHAs cited in the top: each must exist in the repo (ancestor OR just known).
  const shas = [...new Set([...topo.matchAll(/(?<![0-9a-zA-Z])[0-9a-f]{7,40}(?![0-9a-zA-Z])/gi)]
    .map((m) => m[0]).filter((s) => /[0-9]/.test(s) && /[a-f]/i.test(s) && new Set(s).size > 1))]
  for (const sha of shas) {
    if (corre(['cat-file', '-e', `${sha}^{commit}`]).status !== 0) erros.push(`sha citado nao existe no repo: '${sha}'`)
  }

  // Cited branch: the top's text must name a branch that exists.
  const branch = branchCitada(topo)
  if (branch === null) avisos.push('nenhuma branch citada no topo (nao da para bater o estado com o git)')
  else if (!existeBranch(branch, corre)) erros.push(`branch citada nao existe no git: '${branch}'`)

  // Recent date.
  const data = dataDoTopo(topo, hoje)
  if (!data) avisos.push('nenhuma data no topo (nao da para medir a idade do cursor)')
  else {
    const idade = Math.floor((hoje.getTime() - data.getTime()) / 86400000)
    if (idade > dias) erros.push(`cursor velho: ${idade} dia(s) (max ${dias}) — o estado provavelmente ja' mudou`)
  }

  // Intention taxonomy: optional; when declared, it must be valid.
  const intent = intentDoTopo(topo)
  if (intent && !INTENTS.includes(intent)) erros.push(`intencao invalida: '${intent}' (use ${INTENTS.join('|')})`)

  return { ok: erros.length === 0, erros, avisos, data, branch, shas, intent }
}

/**
 * The branch DECLARED in the top. The field `**Branch:** <nome>` is the source; without it, it accepts the
 * first `tipo/slug` token of the text. The name comes from the TEXT (not from git): a cited name that
 * does not exist is exactly the defect the check exists to catch — hiding it as a "warning"
 * would let through the case "the cursor points to a branch that was already deleted".
 */
function branchCitada(topo) {
  const campo = /\bbranch\s*:?\s*\**\s*`?([A-Za-z0-9][A-Za-z0-9._/-]*)`?/i.exec(topo)
  if (campo && campo[1] === 'main') return 'main'
  if (campo && campo[1].includes('/')) return campo[1]
  for (const m of String(topo).matchAll(/\b([a-z][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*)\b/gi)) {
    if (existeNomeDeBranch(m[1])) return m[1]
  }
  return null
}

/**
 * A `tipo/slug` token that looks like a branch name. The prefix list is what separates
 * `chore/ecossistema` (branch) from `docs/PRECOMPACT.md` (file path, which is also
 * `word/word`) — without it the check accused "branch does not exist" on a cited doc.
 * `main` enters without a prefix: a main-only project is legitimate and the main branch has no `tipo/`.
 */
function existeNomeDeBranch(nome) {
  if (nome === 'main') return true
  return /^(feat|fix|chore|docs|refactor|test|perf|ci|build|revert|hotfix)\/[A-Za-z0-9]/.test(nome)
    && !/\.[a-z]{2,4}$/i.test(nome)
}

/** Does the branch exist (local or remote)? */
function existeBranch(nome, corre) {
  return corre(['rev-parse', '--verify', '--quiet', `refs/heads/${nome}`]).status === 0
    || corre(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${nome}`]).status === 0
}

/** Short text of the report. */
export function format(r) {
  const l = [`tars handoff check: ${r.ok ? 'ok' : `${r.erros.length} problema(s)`} (branch ${r.branch ?? '-'}; data ${r.data ? r.data.toISOString().slice(0, 10) : '-'}; ${r.shas.length} sha)${r.intent ? `; intencao ${r.intent}` : ''}`]
  for (const e of r.erros) l.push(`  ERRO: ${e}`)
  for (const a of r.avisos) l.push(`  aviso: ${a}`)
  return l.join('\n')
}

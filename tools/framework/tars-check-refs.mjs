#!/usr/bin/env node
// `tars check-refs <prompt.md>` — the DECISION cited in the dispatch must exist in the worker's
// tree. TARS-CONSUME slice 4, item 2 (source `/workspace/.cache/tars-fabber/RELATORIO.md`
// item 10, measured incident: the DNS rule lived only in commit `4f8ad582` of a feature
// branch; `git merge-base --is-ancestor 4f8ad582 HEAD` failed; the worker dispatched from `main`
// produced the WRONG rename map because the rule was unreachable).
//
// WHY IT EXISTS: `precollect.py` finds FILES, but nothing checks whether the DECISION that rules the
// slice is visible to whoever will run it. The prompt cites a sha or a path; if the sha
// is not an ancestor of the worker's HEAD (or the path does not exist in the tree), the worker will
// decide in the dark — and the defect only shows up at delivery.
//
// WHAT IT CHECKS (each citation becomes a judged line):
//   sha7+     — `git merge-base --is-ancestor <sha> HEAD` (ancestor = visible in the tree);
//   path      — does it exist? (`docs/a.md`, `src/x.mjs`); outside the tree = not visible.
// FAILS (exit != 0) when ANY citation is not visible — the dispatch must carry the
// decision BEFORE the worker starts.
//
// Usage:
//   node tools/framework/tars-check-refs.mjs <prompt.md|-> [--cwd <dir>] [--json]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

/**
 * A sha cited in the text: 7+ hex chars between boundaries that are not a letter/digit. It also requires
 * a DIGIT together with a hex LETTER (a..f) — without that `20261007` (date) and `1234567` (number)
 * would come in as a sha. A real sha is indistinguishable from a pure number by 7+ digits alone.
 */
const SHA_RE = /(?<![0-9a-zA-Z])[0-9a-f]{7,40}(?![0-9a-zA-Z])/gi
/** Tokens of a text where a path can start (the `:` of `arquivo:12` does NOT cut). */
const TOKEN_RE = /[\w.@/~-]+/g
/** Extensions that make a token be read as a file (without `/`). */
const EXT_RE = /\.(?:md|mjs|cjs|js|ts|tsx|json|jsonl|toml|yaml|yml|py|sh|sql|css|html|txt)$/i
/** Noise that LOOKS like a path but is not a target (url, version, package). */
const IGNORA = [/^https?$/i, /^www\./i, /^node_modules\//, /^\d+\.\d+/, /\.min\.(js|css)$/]

/** Top-level directories of `cwd` (not recursive; absent = empty list). */
function dirsDeTopo(cwd) {
  try {
    return readdirSync(cwd, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name)
  } catch { return [] }
}

/** Unique SHAs cited in the text (with the source line, so the report points where). */
export function achaShas(texto) {
  const out = new Map()
  for (const m of String(texto).matchAll(SHA_RE)) {
    const s = m[0]
    if (!/[0-9]/.test(s) || !/[a-f]/i.test(s)) continue // so' digitos ou so' letras = nao e' sha (data/numero/palavra)
    if (new Set(s).size === 1) continue // `0000000`/`1111111` = placeholder
    const linha = String(texto).slice(0, m.index).split('\n').length
    if (!out.has(s)) out.set(s, linha)
  }
  return [...out].map(([sha, linha]) => ({ sha, linha }))
}

/**
 * Unique paths cited in the text. Tokenizes per line (the `:` of `arquivo.md:12` stays OUTSIDE the
 * token, so the path comes out whole) and accepts only what LOOKS like a repo path:
 *   (a) it has a slash (`docs/a.md`, `tools/x/y.mjs`) AND the FIRST segment is a
 *       real directory of the tree (`docs/`, `tools/`, `apps/`...), or
 *   (b) it has a known file extension and is NOT the case above (it stays as a possible file).
 * Requiring the real root is what separates the target from the noise: without it, prose comes in as a path
 * (`credenciais/bancos/dados/infra`, `P0/P1`, `26/09`) and a loose name (`principles.md`) becomes
 * a citation of a file the prompt never pointed to. The dispatch prompt cites repo paths,
 * not a standalone file name.
 * `dirs` is the list of top-level directories of the repo (read once per `checkRefs`).
 */
export function achaCaminhos(texto, dirs = []) {
  const tops = new Set(dirs)
  const out = new Map()
  String(texto).split(/\r?\n/).forEach((linha, i) => {
    if (/^\s*[|>]/.test(linha)) return // tabela markdown / quote: nao e' citacao
    if (/https?:\/\//.test(linha)) return // a linha inteira e' url (nenhum alvo)
    for (const m of linha.matchAll(TOKEN_RE)) {
      const p = m[0].replace(/[.,;)]+$/, '')
      const raiz = p.split('/')[0]
      if (!tops.has(raiz)) continue // so' caminho com raiz real do repo
      if (p.startsWith('/') || p.includes('*') || p.includes('<') || p.includes('{') || p.includes('~')) continue
      if (IGNORA.some((r) => r.test(p))) continue
      if (!out.has(p)) out.set(p, i + 1)
    }
  })
  return [...out].map(([caminho, linha]) => ({ caminho, linha }))
}

/**
 * Judges the citations against the tree. `git` injectable (the test does not depend on a real repo).
 * Returns `{ citacoes, naoVisiveis, ok }` — each citation with `tipo`, `alvo`, `linha`, `status`, `motivo`.
 */
export function checkRefs(texto, { cwd = process.cwd(), git } = {}) {
  const corre = git ?? ((args) => spawnSync('git', args, { cwd, encoding: 'utf8' }))
  const head = corre(['rev-parse', 'HEAD'])
  // Outside a git repo (or a repo with no commit): `sha` cannot be judged — path still can.
  const temRepo = head.status === 0
  // Top-level directories of the repo: it is what tells `docs/a.md` (path) from `P0/P1` (prose).
  const dirs = dirsDeTopo(cwd)
  const citacoes = []
  for (const { sha, linha } of achaShas(texto)) {
    if (!temRepo) {
      citacoes.push({ tipo: 'sha', alvo: sha, linha, status: 'ignorada', motivo: 'sem repo git (HEAD indisponivel)' })
      continue
    }
    const r = corre(['merge-base', '--is-ancestor', sha, 'HEAD'])
    // exit 0 = ancestor (visible); 1 = not an ancestor (UNREACHABLE); other = unknown sha.
    if (r.status === 0) citacoes.push({ tipo: 'sha', alvo: sha, linha, status: 'ok' })
    else if (r.status === 1) citacoes.push({ tipo: 'sha', alvo: sha, linha, status: 'inalcancavel', motivo: `'${sha}' nao e' ancestral de HEAD (regra inalcancavel do branch do worker)` })
    else citacoes.push({ tipo: 'sha', alvo: sha, linha, status: 'inexistente', motivo: `'${sha}' nao existe neste repo` })
  }
  for (const { caminho, linha } of achaCaminhos(texto, dirs)) {
    const abs = resolve(cwd, caminho)
    citacoes.push(existsSync(abs)
      ? { tipo: 'caminho', alvo: caminho, linha, status: 'ok' }
      : { tipo: 'caminho', alvo: caminho, linha, status: 'inexistente', motivo: `caminho ausente na arvore: '${caminho}'` })
  }
  const naoVisiveis = citacoes.filter((c) => ['inalcancavel', 'inexistente'].includes(c.status))
  return { citacoes, naoVisiveis, ok: naoVisiveis.length === 0, temRepo }
}

/** Short text: how many citations, how many invisible, and each of them. */
export function format(r) {
  const l = [`tars check-refs: ${r.citacoes.length} citacao(oes) — ${r.ok ? 'todas visiveis' : `${r.naoVisiveis.length} NAO visivel(is)`}`]
  if (!r.ok) for (const c of r.naoVisiveis) l.push(`  ${c.status.toUpperCase()} linha ${c.linha} (${c.tipo} ${c.alvo}): ${c.motivo}`)
  return l.join('\n')
}

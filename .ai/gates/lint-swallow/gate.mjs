#!/usr/bin/env node
// gate lint-swallow — SWALLOWED error in what is going to be committed.
//
// An empty `catch {}` (JS/TS) or `except: pass` (Python) hides the failure: the program
// goes on as if nothing had happened and the error only reappears far from where it was born.
// The gate reads the STAGED FILES (what goes into the commit, not the whole tree) and fails
// with `file:line` — naming the place is what makes the fix possible.
//
// Port of the IDEA of INV-FAIL-1 from seo-brain (a failure is not swallowed); the implementation is
// ours. Comments do not count: the line is tested against the code, without the text after `//`.
//
// Parameters (optional, in `[gates.params.lint-swallow]` of `.ai/tars.toml`):
//   allow = list of exempt path fragments (e.g. ["vendor/"])
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aplicarBase } from '../lib-baseline.mjs'
import { isTracked, stagedPaths, trackedPaths } from '../lib-staged.mjs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = Array.isArray(params.allow) ? params.allow : []

const JS = /\.(mjs|cjs|js|jsx|ts|tsx)$/i
const PY = /\.py$/i
const SH = /\.(sh|bash)$/i
const RS = /\.rs$/i
// Shell: piped or nulled `git commit` output hides the gate's failure (BUG-7, Kerr).
const SWALLOW_SH = /\bgit\s+commit\b.*(?:\|\s*(?:grep|tail|head)\b|\|\|\s*true\b)/
// Rust: `Result` thrown away without handling.
// Only the discard as a whole statement: `let x = f().ok();` uses the value and passes. A reason in
// a `//` comment on the same line exempts (a deliberate discard is legitimate, but written).
const SWALLOW_RS = /(?:^|[{;])\s*let\s+_\s*=|^(?!\s*(?:let\b|return\b|\.))[^=]*\.ok\(\);\s*$/

// JS/TS: `catch` with an empty body — `catch {}`, `catch (e) {}`, `catch (e) { /* nothing */ }`.
// Matches the code ALREADY without comments (the comment goes out first), so an empty `{ }` is truly empty.
const SWALLOW_JS = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/
// Python: `except` (with or without a type) whose body is only `pass`/`...` — on the same
// line (`except: pass`) or in the block (`except:` + `pass` indented right below).
const SWALLOW_PY = /^\s*except\b[^:]*:\s*(?:pass|\.\.\.)\s*$/
const PY_EXCEPT = /^\s*except\b[^:]*:\s*$/

// What to judge comes from the single owner (`.ai/gates/lib-staged.mjs`): the commit INDEX, never the
// tree, and only what git TRACKS (R3 — the answer to "what the commit carries" lives in one place).
const staged = stagedPaths(project)
if (staged === null) { console.error('gate lint-swallow: sem git — nao foi possivel listar o staged.'); process.exit(0) }
const tracked = trackedPaths(project)
// A merge that resolves to HEAD stages nothing: there is no new code to judge, and proof mode would judge old debt (TARS-BUG-32).
const merging = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: project }).status === 0
if (merging && staged.length === 0 && !process.argv.includes('--findings')) process.exit(0)
// Nothing staged = PROOF MODE (the `prova` of the `fail/erro-nao-se-engole` doctrine, run by `tars
// doctor` on a clean tree): judges the TRACKED tree, so the proof stays falsifiable — a mute
// `exit 0` there would be PHANTOM. Absence of staged is NOT approval, and the gate says so.
// The baseline (`--findings`) is of the TREE: with something staged it only recorded the staged (Kerr, 01/11).
const modoProva = staged.length === 0 || process.argv.includes('--findings')
if (modoProva) console.error('gate lint-swallow: nada staged — julgando a ARVORE RASTREADA (modo prova); sem staged NAO significa aprovado.')
const candidatos = modoProva ? [...(tracked ?? [])] : staged.filter((f) => isTracked(tracked, f))
const arquivos = candidatos.filter((f) => (JS.test(f) || PY.test(f) || SH.test(f) || RS.test(f)) && !f.includes('/vendor/') && !allow.some((a) => f.includes(a)))

/** The COLLECTION (shared with `tars gates baseline`): the findings `<file>:<line>`. Pure
 *  as to the exit — the caller is the judge. `lerLinha` ties the baseline's snippet hash. */
export function colher({ cwd = project } = {}) {
  const achados = []
  for (const f of arquivos) {
    let txt
    try { txt = readFileSync(join(cwd, f), 'utf8') } catch { continue } // gone from disk: nothing to judge
    const re = JS.test(f) ? SWALLOW_JS : SH.test(f) ? SWALLOW_SH : RS.test(f) ? SWALLOW_RS : SWALLOW_PY
    const crus = txt.split(/\r?\n/)
    const linhas = crus.map((l) => l.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/, '').replace(/#.*$/, ''))
    linhas.forEach((codigo, i) => {
      if (RS.test(f) && crus[i].includes('//')) return
      if (re.test(codigo)) return achados.push(`${f}:${i + 1}`)
      // `except:` sozinho e o `pass` na linha de baixo = o mesmo erro engolido.
      if (PY.test(f) && PY_EXCEPT.test(codigo) && /^\s*(?:pass|\.\.\.)\s*$/.test(linhas[i + 1] ?? '')) achados.push(`${f}:${i + 1}`)
    })
  }
  return achados
}

// `--findings` (used by the baseline): prints the findings one per line, WITHOUT judging — the
// exit is 0 even with findings. It is the mode that lets `tars gates baseline` separate exempt from new.
if (process.argv.includes('--findings')) {
  const lista = colher()
  process.stdout.write(lista.length ? lista.join('\n') + '\n' : '')
  process.exit(0)
}

const achados = colher()

// BASELINE (B3.3): what the project ALREADY adopted as debt stays EXEMPT — the exit is decided
// only by what is NEW. `trechoDe` ties the snippet hash: the line changed, the exemption drops.
const { novos, isentos } = aplicarBase(achados, {
  project,
  gate: process.env.TARS_GATE ?? 'lint-swallow',
  trechoDe: (key) => {
    const m = /^(.*?):(\d+)$/.exec(key)
    if (!m) return ''
    try { return readFileSync(join(project, m[1]), 'utf8').split(/\r?\n/)[Number(m[2]) - 1] ?? '' } catch { return '' }
  },
})

if (novos.length) {
  console.error('\ngate lint-swallow: erro ENGOLIDO (falha silenciosa) no que vai ser commitado:')
  for (const a of novos) console.error(`  ${a}`)
  if (isentos.length) console.error(`\n  (+${isentos.length} na linha de base — divida adotada, nao reprova)`)
  console.error('\n  `catch` com corpo vazio e `except: pass` escondem a falha — trate, propague ou registre o porque')
  console.error('  (com um erro nomeado). Se for mesmo intencional, deixe o motivo escrito no corpo.')
  process.exit(1)
}
process.exit(0)

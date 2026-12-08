#!/usr/bin/env node
// gate action-idempotent — an ACTION trigger built by hand in what is going to be committed.
//
// Rule (principles, "Ações na tela"; Kerr docs/frontend/ACTIONS.md, owner 17/10/2026): every button, menu item, icon or
// shortcut that EXECUTES something goes through the ONE action primitive of the project (React `useAction` /
// `<Button onAction>`; plain HTML pages: the vanilla `tmAction()` of the Tomo). The primitive ignores the second trigger while the
// first runs (lock by reference), sets `disabled` + `aria-busy`, shows the pending state and never swallows the error.
// A handler written by hand forgets one of those: four SELD `id` pages had async click handlers with no lock, outside the
// primitive the Admin of the same repo already uses (sweep of 07/12/2026).
//
// What fails, with `file:line`, in the STAGED files:
//   - JSX: an inline async handler on a native trigger, `onClick={async …}` / `onSubmit={async …}`;
//   - JSX: a pending state toggled by hand, `setBusy(true)`, `setPending(true)`, `setLoading(true)`, `setSaving(true)`,
//     `setSubmitting(true)` (the primitive owns that state);
//   - plain JS: `addEventListener('click' | 'submit', async …)`.
// The files of the primitive itself are exempt by parameter. Static heuristic by line: a sync handler that calls an
// async function elsewhere escapes it; the double-click sweep in the PR (GATE.md) is the behavioral proof.
//
// Parameters (`[gates.params.action-idempotent]` in `.ai/tars.toml`):
//   primitive = path fragments of the action primitive files (exempt), e.g. ["components/action-button.tsx"]
//   allow     = other exempt path fragments (e.g. ["vendor/"])
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aplicarBase } from '../lib-baseline.mjs'
import { isTracked, stagedPaths, trackedPaths } from '../lib-staged.mjs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = [...(Array.isArray(params.allow) ? params.allow : []), ...(Array.isArray(params.primitive) ? params.primitive : [])]

const JSX = /\.(jsx|tsx)$/i
const JS = /\.(mjs|cjs|js|ts)$/i
// only the NATIVE trigger events: `onAction={async …}` is the primitive's own prop, the right usage
const INLINE_ASYNC = /\bon(?:Click|Submit)\s*=\s*\{\s*async\b/
const HAND_PENDING = /\bset(?:Busy|Pending|Loading|Saving|Submitting|Running|Sending)\s*\(\s*true\s*\)/
const LISTENER_ASYNC = /\baddEventListener\s*\(\s*['"`](?:click|submit)['"`]\s*,\s*async\b/

const staged = stagedPaths(project)
if (staged === null) { console.error('gate action-idempotent: sem git — nao foi possivel listar o staged.'); process.exit(0) }
const tracked = trackedPaths(project)
const merging = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: project }).status === 0
if (merging && staged.length === 0 && !process.argv.includes('--findings')) process.exit(0)
// Nothing staged = PROOF MODE (doctrine `ui/acao-idempotente`, run by `tars doctor`): judges the tracked tree.
const modoProva = staged.length === 0 || process.argv.includes('--findings')
if (modoProva) console.error('gate action-idempotent: nada staged — julgando a ARVORE RASTREADA (modo prova); sem staged NAO significa aprovado.')
const candidatos = modoProva ? [...(tracked ?? [])] : staged.filter((f) => isTracked(tracked, f))
const arquivos = candidatos.filter((f) => (JSX.test(f) || JS.test(f)) && !f.includes('node_modules/') && !f.includes('/vendor/')
  && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(f) && !allow.some((a) => f.includes(a)))

/** The COLLECTION (shared with `tars gates baseline`): findings `<file>:<line>`; the caller judges. */
export function colher({ cwd = project } = {}) {
  const achados = []
  for (const f of arquivos) {
    let txt
    try { txt = readFileSync(join(cwd, f), 'utf8') } catch { continue } // gone from disk: nothing to judge
    const linhas = txt.split(/\r?\n/).map((l) => l.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/, ''))
    linhas.forEach((codigo, i) => {
      const hit = JSX.test(f) ? INLINE_ASYNC.test(codigo) || HAND_PENDING.test(codigo) || LISTENER_ASYNC.test(codigo)
        : HAND_PENDING.test(codigo) || LISTENER_ASYNC.test(codigo)
      if (hit) achados.push(`${f}:${i + 1}`)
    })
  }
  return achados
}

if (process.argv.includes('--findings')) {
  const lista = colher()
  process.stdout.write(lista.length ? lista.join('\n') + '\n' : '')
  process.exit(0)
}

const { novos, isentos } = aplicarBase(colher(), {
  project,
  gate: process.env.TARS_GATE ?? 'action-idempotent',
  trechoDe: (key) => {
    const m = /^(.*?):(\d+)$/.exec(key)
    if (!m) return ''
    try { return readFileSync(join(project, m[1]), 'utf8').split(/\r?\n/)[Number(m[2]) - 1] ?? '' } catch { return '' }
  },
})

if (novos.length) {
  console.error('\ngate action-idempotent: acionador de ACAO feito a mao (sem trava de clique duplo nem estado de processamento):')
  for (const a of novos) console.error(`  ${a}`)
  if (isentos.length) console.error(`\n  (+${isentos.length} na linha de base — divida adotada, nao reprova)`)
  console.error('\n  Use a primitiva unica de acao: React `<Button onAction>`/`useAction`; HTML puro `tmAction()` do Tomo.')
  console.error('  Ela ignora o segundo disparo, poe `disabled` + `aria-busy`, mostra o processando e nunca cala o erro.')
  console.error('  Regra: .ai/rules/principles.md ("Acoes na tela"). Primitiva fora do padrao: declare em `primitive`.')
  process.exit(1)
}
process.exit(0)

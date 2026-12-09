#!/usr/bin/env node
// gate button-native-link — a Base UI `<Button>` rendered as a link without `nativeButton={false}`.
//
// Rule (DS, Base UI `useButton`): a Button whose `render` is a `<Link>` or an `<a>` is not a native <button>; without
// `nativeButton={false}` the Base UI raises an error in dev and wires button semantics onto a link (SELD Admin,
// 08/12/2026: the "Conferir no produto" link). The fix is one prop on the same <Button>.
//
// What fails, with `file:line`, in the STAGED .jsx/.tsx files: an opening `<Button ... render={<Link|<a ...>` tag that
// does not carry `nativeButton={false}`. The tag is read across lines (up to its closing `>`). Tests and comments are
// not judged. Parameters (`[gates.params.button-native-link]`): `allow` = exempt path fragments.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aplicarBase } from '../lib-baseline.mjs'
import { isTracked, stagedPaths, trackedPaths } from '../lib-staged.mjs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = Array.isArray(params.allow) ? params.allow : []

const JSX = /\.(jsx|tsx)$/i
const staged = stagedPaths(project)
if (staged === null) { console.error('gate button-native-link: sem git — nao foi possivel listar o staged.'); process.exit(0) }
const tracked = trackedPaths(project)
const modoProva = staged.length === 0 || process.argv.includes('--findings')
if (modoProva) console.error('gate button-native-link: nada staged — julgando a ARVORE RASTREADA (modo prova).')
const candidatos = modoProva ? [...(tracked ?? [])] : staged.filter((f) => isTracked(tracked, f))
const arquivos = candidatos.filter((f) => JSX.test(f) && !f.includes('node_modules/') && !f.includes('/vendor/')
  && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(f) && !allow.some((a) => f.includes(a)))

/** Findings `<file>:<line>` of each offending opening tag. */
export function colher({ cwd = project } = {}) {
  const achados = []
  for (const f of arquivos) {
    let txt
    try { txt = readFileSync(join(cwd, f), 'utf8') } catch { continue } // gone from disk: nothing to judge
    const limpo = txt.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    // the opening tag of a Button up to the `>` that closes it (a nested `render={<X />}` is skipped by balance)
    const re = /<Button\b/g
    let m
    while ((m = re.exec(limpo))) {
      let i = m.index + 7, depth = 0
      for (; i < limpo.length; i++) {
        const c = limpo[i]
        if (c === '{') depth++
        else if (c === '}') depth--
        else if (c === '>' && depth === 0) break
      }
      const tag = limpo.slice(m.index, i + 1)
      if (/\brender\s*=\s*\{\s*<(?:Link|a)\b/.test(tag) && !/\bnativeButton\s*=\s*\{\s*false\s*\}/.test(tag)) {
        achados.push(`${f}:${limpo.slice(0, m.index).split('\n').length}`)
      }
    }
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
  gate: process.env.TARS_GATE ?? 'button-native-link',
  trechoDe: (key) => {
    const m = /^(.*?):(\d+)$/.exec(key)
    if (!m) return ''
    try { return readFileSync(join(project, m[1]), 'utf8').split(/\r?\n/)[Number(m[2]) - 1] ?? '' } catch { return '' }
  },
})

if (novos.length) {
  console.error('\ngate button-native-link: <Button> renderizado como link (render={<Link|a>}) sem nativeButton={false}:')
  for (const a of novos) console.error(`  ${a}`)
  if (isentos.length) console.error(`\n  (+${isentos.length} na linha de base — divida adotada, nao reprova)`)
  console.error('\n  Ponha nativeButton={false} no mesmo <Button>: o Base UI acusa erro no dev e o link perde a semantica.')
  process.exit(1)
}
process.exit(0)

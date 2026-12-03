// fail-closed — the absence of a lock FAILS; never a silent "return ok".
// 
// B2.3 (14/10 release plan): "Fail-closed: absence of lock/gates FAILS, never a
// silent return". The source is a real incident in kipp (seg-agentmem-2 #7): the code
// charged the lock when it EXISTED and, when it did not, returned green — the hole
// exactly where the protection had to apply. "Nothing to check" became "all is well".
// 
// This gate covers the SHAPE of the defect in the project code: everything that judges a lock must
// declare what it does when the lock is NOT in place. An early exit that answers with
// APPROVAL without naming the ABSENCE / the NOTHING / the reason for the exemption is failed with
// file:line — naming the place is what makes the fix possible.
// 
// REAL LINT, over the TREE: the file goes to the parser (acorn, which travels in vendor/ with the
// gate — R1: ready parser, not written here) and the judgment walks over IfStatement /
// alternate / consequent, so a comment, string and regex in the code itself do not confuse it.
// .ts goes through stripTypeScriptTypes first; what the parser does not accept is NOT judged — and
// that is SAID, never passes silently.
// 
// Parameters (optional, in [gates.params.fail-closed] of .ai/tars.toml):
//   allow = list of exempt path fragments (e.g. ["tools/framework/tars-ai-"])

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
// Namespace import: the named one broke the whole gate in the binary (Bun without the function, BUG-27).
import * as nodeModule from 'node:module'
// In the binary (Bun) the Node function does not exist; the Bun transpiler plays the same role.
const stripTypeScriptTypes =
  nodeModule.stripTypeScriptTypes ??
  (globalThis.Bun ? (t) => new globalThis.Bun.Transpiler({ loader: 'ts' }).transformSync(t) : null)

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = Array.isArray(params.allow) ? params.allow : []

const JS = /[.](mjs|cjs|js|ts)$/i

// The parser travels WITH the gate (acorn 8.14.0, MIT, in vendor/): before it came from the
// consumer's vitest, and a repo without Node failed every commit (Kerr, 01/11).
import { parse as parseAcorn } from './vendor/acorn.mjs'

/** What a node carries as TEXT: literal, template, identifier, object key. */
function textos(node, achados = []) {
  if (!node || typeof node !== 'object') return achados
  if (node.type === 'Literal') achados.push(String(node.value))
  else if (node.type === 'Identifier') achados.push(node.name)
  else if (node.type === 'TemplateLiteral') for (const q of node.quasis) achados.push(q.value?.cooked ?? q.value?.raw ?? '')
  else if (node.type === 'Property' && node.key) {
    // The key and the VALUE together, as in the code: "ok: true" is the shape APPROVA looks for.
    const chave = node.key.name ?? node.key.value ?? ''
    achados.push(chave + ': ' + textos(node.value).join(' '))
  }
  for (const [chave, valor] of Object.entries(node)) {
    if (chave === 'loc' || chave === 'start' || chave === 'end' || chave === 'range') continue
    if (Array.isArray(valor)) for (const v of valor) textos(v, achados)
    else if (valor && typeof valor === 'object') textos(valor, achados)
  }
  return achados
}

// Early exit that APPROVES without saying why: { ok: true }, return true or return 'ok'.
// Same family as the "return { ok: true, detail: ... }" that gitHooksCheck had before
// getting the DEAD HOOKS of B2.3.
const APROVA = /\bok\s*:\s*true\b|\breturn\s+true\b|\breturn\s+['"]ok['"]/

/** Names that SHOUT the absence (the missing lock, the "nothing to check", the exemption reason). */
const GRITA = /\b(motivo|detail|detalhe|erro|error|reason|falh|alert|aviso|warn|missing|falt|ausent|nada|none|vazio|empty|indefin|skipped|orphan)\b/i

const temGrito = (node) => textos(node).some((t) => GRITA.test(t))

/** The innermost return below node — so as not to cross a nested function. */
function achaReturn(node) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'ReturnStatement') return node
  for (const [chave, valor] of Object.entries(node)) {
    if (chave === 'loc' || chave === 'start' || chave === 'end' || chave === 'range') continue
    if (Array.isArray(valor)) { for (const v of valor) { const a = achaReturn(v); if (a) return a } }
    else if (valor && typeof valor === 'object') { const a = achaReturn(valor); if (a) return a }
  }
  return null
}

/**
 * Judges the exit of an if. Returns null (nothing to charge) or the finding type.
 *
 * The DEFECT is the EARLY exit that answers APPROVAL without naming the absence: it is the
 * if (semTrava) return { ok: true } — the one from the kipp incident; the exit of the guarded branch,
 * not the test's shape, is what decides. What matters is the SHAPE of the branch's return.
 */
export function julgaIf(no) {
  const alt = no.alternate
  // else if: the alternate itself is another branch; deciding here is deciding the whole tree.
  if (alt && alt.type === 'IfStatement') return null
  // The TRUE branch (the guarded one): if it already answers silent approval, it is the defect.
  const ret = achaReturn(no.consequent)
  if (ret && APROVA.test(textos(ret.argument).join(' ')) && !temGrito(ret.argument)) return 'aprova-sem-motivo'
  // The FALSE branch, when it exists and is not another if: same charge.
  if (alt && alt.type !== 'IfStatement') {
    const retAlt = achaReturn(alt)
    if (retAlt && APROVA.test(textos(retAlt.argument).join(' ')) && !temGrito(retAlt.argument)) return 'else-aprova-sem-motivo'
  }
  return null
}

/** Every IfStatement of the tree (recursive). */
function todosIfs(node, achados = []) {
  if (!node || typeof node !== 'object') return achados
  if (node.type === 'IfStatement') achados.push(node)
  for (const [chave, valor] of Object.entries(node)) {
    if (chave === 'loc' || chave === 'start' || chave === 'end' || chave === 'range') continue
    if (Array.isArray(valor)) for (const v of valor) todosIfs(v, achados)
    else if (valor && typeof valor === 'object') todosIfs(valor, achados)
  }
  return achados
}

/**
 * Judges ONE file: "file:line — type" per silent exit. null = not judged (the
 * parser refused); the caller decides whether to shout.
 */
export function julgaArquivo(arquivo, texto) {
  let js = texto
  if (/[.]ts$/i.test(arquivo)) {
    if (typeof stripTypeScriptTypes !== 'function') return null
    try { js = stripTypeScriptTypes(texto) } catch { return null }
  }
  let ast
  try { ast = parseAcorn(js, { ecmaVersion: 'latest', sourceType: 'module', locations: true }) } catch { return null }
  const achados = []
  for (const no of todosIfs(ast)) {
    const tipo = julgaIf(no)
    if (tipo) achados.push(arquivo + ':' + no.loc.start.line + ' — ' + tipo)
  }
  return achados
}

const mensagem = (achados) => [
  'FAIL-CLOSED: a AUSENCIA de trava virou APROVACAO silenciosa (B2.3).',
  '',
  ...achados.map((a) => '  ' + a),
  '',
  '  O ramo de ausencia tem de nomear o que faltou —',
  '  "return { ok: false, motivo: ... }" ou, se isento, ok: true com o motivo escrito.',
  '  Ver .ai/gates/fail-closed/GATE.md.',
  '',
].join('\n')

// --- CLI (pre-commit) -------------------------------------------------------
if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACM'], { cwd: project, encoding: 'utf8' })
  if (r.status !== 0 || typeof r.stdout !== 'string') {
    console.error('gate fail-closed: sem git — NAO julguei o staged.')
    process.exit(1)
  }
  const arquivos = r.stdout.split('\0').filter(Boolean).filter((f) => JS.test(f) && !f.includes('/vendor/') && !allow.some((x) => f.includes(x)))
  const achados = []
  for (const f of arquivos) {
    let texto
    try { texto = readFileSync(project + '/' + f, 'utf8') } catch { continue } // sumiu do disco: nada a julgar
    const julgado = julgaArquivo(f, texto)
    if (julgado === null) { console.error('gate fail-closed: ' + f + ' — o parser nao aceitou; NAO julguei.'); continue }
    achados.push(...julgado)
  }
  if (achados.length) { console.error('\n' + mensagem(achados)); process.exit(1) }
  process.exit(0)
}

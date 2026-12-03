// no-foreign-runtime — the copied `.ai/` cannot require a runtime the consumer does not use.
//
// B1.5 (Tars release plan, 14/10): "nothing in the ecosystem requires the runtime of whoever does not use it
// (transversal = single binary)". The source is ego.md 2.2 (Endurance's R4: "Runtime is a feature,
// never a base") and coleta-eco 5.6. The catalog speaks Node; a rule/skill that orders `python3
// script.py` makes the consumer install Python to FOLLOW the doctrine — the exact defect.
//
// Judges the STAGED (git diff --cached) and only what sync COPIES to the consumer. The engine
// (tools/, bin/, .githooks/) stays out: Tars is the owner's and runs whatever it needs. The catalog's
// method folders (docs/) too: what sync throws away does not reach whoever consumes.
//
// What PASSES through the rule cannot be silence:
//   - `runtimes = ["python"]` in .ai/tars.toml is the PROOF that whoever copies declared the runtime;
//   - the line with `tars:runtime-ok — <reason>` is a NAMED exemption;
//   - the block fenced by ```tars:nao-copia``` is a recipe the reader adapts, not a command that runs.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = Array.isArray(params.allow) ? params.allow : []

// --- what sync COPIES to the consumer ------------------------------------
// The criterion is the folder that exists in the consumer after sync; `.ai/base` is the
// destination itself. `.ai/tars.toml` stays out: it is the PROJECT manifest, it DECLARES the runtime.
const COPIADO = ['.ai/rules/', '.ai/skills/', '.ai/governance/', '.ai/base/', 'templates/']

// --- the catalog's language: Node. The rest is foreign. -------------------
// Each pattern requires a command boundary so as not to catch prose, an identifier or a URL
// (the example's `nosso.py`, the `python` inside `cpython`, the `.php` of a file name).
const ESTRANGEIRO = [
  ['python', /\bpython(3(\.\d+)?)?\b\s+(?!do\b|de\b|no\b|na\b|em\b|da\b|para\b|e\b|ou\b|como\b|aqui\b|puro\b|nosso\b|instalad)[-\w./]/i],
  ['python', /\bpy\s+-3\b/i],
  ['python', /\b(uv\s+run|pip3?|poetry|pdm|pipenv|pytest)\b\s+[-\w./]/i],
  ['ruby', /\b(ruby|gem|bundle\s+exec)\b\s+[-\w./]/i],
  ['php', /\b(php|composer)\b\s+[-\w./]/i],
  ['perl', /\bperl\b\s+[-\w./]/i],
  ['powershell', /\b(pwsh|powershell)(\.exe)?\b\s+[-\w./]/i],
  ['R', /\bRscript\b\s+/],
]

// The NAMED escape: the line says WHY the foreign runtime stays. Without the reason the gate
// fails — "it is an exception" is not a reason, and the gate charges the same it charges for `return ok`.
// The motive is what FOLLOWS the marker: two 3+ letter words there (the rest of the line may
// be any prose, e.g. a closing `-->`). A marker alone, a letter or a filename does not count.
// Counted, not matched by one pattern: a single regex for two 3+ letter words needs them
// adjacent and fails on prose with short words in between ("PHP e o alvo"), so the words after
// the marker are collected and counted. The unit test pins the behaviour.
const ESCAPE = /\btars:runtime-ok\b[^A-Za-z0-9]*([^\n]*)/i
const PALAVRA = /[A-Za-zÀ-ÿ]{3,}/g
const temMotivo = (linha) => {
  const m = String(linha).match(ESCAPE)
  return Boolean(m) && [...m[1].matchAll(PALAVRA)].length >= 2
}

// Recipe the reader adapts (the `tars:nao-copia` block), not a command Tars runs.
// Any fence line opens or closes; the info string (`md`, `tars:nao-copia`) rides on the
// opener. The old code only toggled on a ` ````tars:nao-copia ` opener and a bare closer, so
// a closing ` ```md ` never closed the exempt block and the rest of the file passed silently.
const CERCA = /^\s{0,3}(`{3,}|~{3,})(.*)$/
const TAG_ISENTO = /tars:nao-copia/i

/** Lines quoted as non-executable: exempt block and the escape line. */
function isento(linhas) {
  const isentas = new Set()
  let dentroIsento = false
  for (let i = 0; i < linhas.length; i++) {
    const cerca = linhas[i].match(CERCA)
    if (cerca) {
      const fechamento = cerca[2].trim() === ''
      if (!fechamento) dentroIsento = TAG_ISENTO.test(cerca[2])
      if (dentroIsento) isentas.add(i)
      if (fechamento) dentroIsento = false
      continue
    }
    if (dentroIsento) { isentas.add(i); continue }
    if (temMotivo(linhas[i])) isentas.add(i)
  }
  return isentas
}

/** Judges ONE text: "file:line — runtime" per foreign invocation. */
export function julgaTexto(arquivo, texto) {
  const linhas = String(texto).split('\n')
  const isentas = isento(linhas)
  const achados = []
  for (let i = 0; i < linhas.length; i++) {
    if (isentas.has(i)) continue
    for (const [nome, padrao] of ESTRANGEIRO) {
      if (padrao.test(linhas[i])) { achados.push(arquivo + ':' + (i + 1) + ' — ' + nome); break }
    }
  }
  return achados
}

/** The runtimes the consumer DECLARED (the proof that it chose to carry them). */
export function runtimesDeclarados(textoToml) {
  const declarados = []
  for (const m of String(textoToml).matchAll(/^\s*runtimes\s*=\s*\[([^\]]*)\]/gim)) {
    for (const item of m[1].split(',')) {
      const nome = item.trim().replace(/^["']|["']$/g, '').toLowerCase()
      if (nome) declarados.push(nome)
    }
  }
  return declarados
}

/** Lines the commit adds to `file`: old prose in a touched file is not this commit's. */
function addedLines(file) {
  const r = spawnSync('git', ['diff', '--cached', '-U0', '--no-ext-diff', '--no-color', '--', file], { cwd: project, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git diff did not run: ${r.stderr}`)
  const lines = new Set()
  for (const [, from, count] of r.stdout.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm))
    for (let i = 0; i < Number(count ?? 1); i++) lines.add(Number(from) + i)
  return lines
}

const mensagem = (achados) => [
  'NO-FOREIGN-RUNTIME: o `.ai/` copiado exige runtime que o consumidor nao usa (B1.5).',
  '',
  ...achados.map((a) => '  ' + a),
  '',
  '  O catalogo fala Node. Se o runtime for mesmo necessario, DECLARE-O em',
  '  `.ai/tars.toml` (`runtimes = ["python"]`) — o manifesto e a prova — ou',
  '  marque a linha com `tars:runtime-ok — <motivo>`. Ver',
  '  .ai/gates/no-foreign-runtime/GATE.md.',
  '',
].join('\n')

// --- CLI (pre-commit) -------------------------------------------------------
if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACM'], { cwd: project, encoding: 'utf8' })
  if (r.status !== 0 || typeof r.stdout !== 'string') {
    console.error('gate no-foreign-runtime: sem git — NAO julguei o staged.')
    process.exit(1)
  }
  const arquivos = r.stdout
    .split('\0')
    .filter(Boolean)
    .filter((f) => COPIADO.some((p) => f.startsWith(p)) && !allow.some((x) => f.includes(x)))

  let declarados = []
  const manifesto = path.join(project, '.ai/tars.toml')
  if (existsSync(manifesto)) declarados = runtimesDeclarados(readFileSync(manifesto, 'utf8'))

  const achados = []
  for (const f of arquivos) {
    let texto
    try { texto = readFileSync(path.join(project, f), 'utf8') } catch { continue } // gone from disk: nothing to judge
    const added = addedLines(f)
    for (const a of julgaTexto(f, texto)) {
      if (!added.has(Number(/:(\d+) — /.exec(a)[1]))) continue
      if (declarados.some((d) => /\bpython/.test(d) && a.endsWith('— python'))) continue
      if (declarados.some((d) => /\b(ruby|php|perl|powershell|rscript)/.test(d) && a.toLowerCase().endsWith('— ' + d))) continue
      achados.push(a)
    }
  }
  if (achados.length) { console.error('\n' + mensagem(achados)); process.exit(1) }
  process.exit(0)
}

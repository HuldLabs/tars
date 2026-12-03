#!/usr/bin/env node
// gate lint-swallow — erro ENGOLIDO no que vai ser commitado.
//
// Um `catch {}` vazio (JS/TS) ou `except: pass` (Python) esconde a falha: o programa
// segue como se nada tivesse acontecido e o erro so' reaparece longe de onde nasceu.
// O gate le' os ARQUIVOS STAGED (o que entra no commit, nao a arvore inteira) e reprova
// com `arquivo:linha` — nomear o lugar e' o que torna o conserto possivel.
//
// Porte da IDEIA do INV-FAIL-1 do seo-brain (falha nao se engole); a implementacao e'
// nossa. Comentario nao conta: a linha e' teste do codigo, sem o texto apos `//`.
//
// Parametros (opcionais, no `[gates.params.lint-swallow]` do `.ai/tars.toml`):
//   allow = lista de trechos de caminho isentos (ex.: ["vendor/"])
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
// Shell: saida de `git commit` filtrada ou anulada esconde a reprovacao do gate (BUG-7, Kerr).
const SWALLOW_SH = /\bgit\s+commit\b.*(?:\|\s*(?:grep|tail|head)\b|\|\|\s*true\b)/
// Rust: `Result` jogado fora sem tratar.
// So' o descarte como instrucao inteira: `let x = f().ok();` usa o valor e passa. Motivo em
// comentario `//` na mesma linha isenta (descarte de proposito e' legitimo, mas escrito).
const SWALLOW_RS = /(?:^|[{;])\s*let\s+_\s*=|^(?!\s*(?:let\b|return\b|\.))[^=]*\.ok\(\);\s*$/

// JS/TS: `catch` com corpo vazio — `catch {}`, `catch (e) {}`, `catch (e) { /* nada */ }`.
// Casa no codigo JA' sem comentario (o comentario sai antes), entao `{ }` vazio e' vazio de verdade.
const SWALLOW_JS = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/
// Python: `except` (com ou sem tipo) cujo corpo e' apenas `pass`/`...` — na mesma
// linha (`except: pass`) ou no bloco (`except:` + `pass` indentado logo abaixo).
const SWALLOW_PY = /^\s*except\b[^:]*:\s*(?:pass|\.\.\.)\s*$/
const PY_EXCEPT = /^\s*except\b[^:]*:\s*$/

// O que julgar sai do dono unico (`.ai/gates/lib-staged.mjs`): o INDICE do commit, nunca a
// arvore, e so' o que o git RASTREIA (R3 — a resposta a "o que o commit leva" mora num lugar).
const staged = stagedPaths(project)
if (staged === null) { console.error('gate lint-swallow: sem git — nao foi possivel listar o staged.'); process.exit(0) }
const tracked = trackedPaths(project)
// A merge that resolves to HEAD stages nothing: there is no new code to judge, and proof mode would judge old debt (TARS-BUG-32).
const merging = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: project }).status === 0
if (merging && staged.length === 0 && !process.argv.includes('--findings')) process.exit(0)
// Nada staged = MODO PROVA (a `prova` da doutrina `fail/erro-nao-se-engole`, rodada por `tars
// doctor` numa arvore limpa): julga a arvore RASTREADA, para a prova seguir falsificavel — um
// `exit 0` mudo ali seria PHANTOM. Ausencia de staged NAO e' aprovacao, e o gate diz isso.
// A linha de base (`--findings`) e' da ARVORE: com algo staged ela gravava so' o staged (Kerr, 01/11).
const modoProva = staged.length === 0 || process.argv.includes('--findings')
if (modoProva) console.error('gate lint-swallow: nada staged — julgando a ARVORE RASTREADA (modo prova); sem staged NAO significa aprovado.')
const candidatos = modoProva ? [...(tracked ?? [])] : staged.filter((f) => isTracked(tracked, f))
const arquivos = candidatos.filter((f) => (JS.test(f) || PY.test(f) || SH.test(f) || RS.test(f)) && !f.includes('/vendor/') && !allow.some((a) => f.includes(a)))

/** A COLETA (compartilhada com `tars gates baseline`): os achados `<arquivo>:<linha>`. Pura
 *  quanto ao exit — quem julga e' o chamador. `lerLinha` amarra o hash do trecho da base. */
export function colher({ cwd = project } = {}) {
  const achados = []
  for (const f of arquivos) {
    let txt
    try { txt = readFileSync(join(cwd, f), 'utf8') } catch { continue } // sumiu do disco: nada a julgar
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

// `--findings` (usado pela linha de base): imprime os achados um por linha, SEM julgar — o
// exit e' 0 mesmo com achados. E' o modo que deixa `tars gates baseline` separar isento de novo.
if (process.argv.includes('--findings')) {
  const lista = colher()
  process.stdout.write(lista.length ? lista.join('\n') + '\n' : '')
  process.exit(0)
}

const achados = colher()

// LINHA DE BASE (B3.3): o que o projeto JA' adotou como divida fica ISENTO — o exit e' decidido
// so' pelo que e' NOVO. `trechoDe` amarra o hash do trecho: mudou a linha, a isencao cai.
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

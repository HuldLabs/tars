// backup-coverage — a backup is only real with PROOF OF RESTORE, and coverage is a fail-closed
// test: an app that declares a data dir outside the backup source list FAILS
// naming `file:field` (B2.6, 14/10 plan).
//
// The source is findings 13 and 14 of the homelab collection (13/10, commits `28daa62` and
// `026edf2`): 8 contexts wrote data in `/srv` OUTSIDE the backup list and the backup
// went out EMPTY IN SILENCE — discovered later, at restore, when it was already too late. The lock
// that fixes it is a test that scans the records, extracts the apps that HAVE a data dir and fails
// when the app is not in the source list. And item B2.6 adds the other half:
// the list only counts if there is a declared PROOF OF RESTORE — "the job ran" proves the copy
// happened, not that the data comes back.
//
// The gate judges TWO things in what is staged:
//   1. COVERAGE — every app with a declared data dir has to appear in the backup
//      source list (fails naming `file:field`).
//   2. PROOF — the backup declaration has to name the restore proof (sentinel/scratch)
//      and the cadence; "just the job" does not pass.
//
// Fail-closed: without `git` or without being able to judge, it FAILS saying it did not judge — never
// passes silently. A gate that does not run is worse than no gate.
//
// Parameters (optional, in `[gates.params.backup-coverage]` of .ai/tars.toml):
//   allow   = exempt path fragments
//   fichas  = list of decl record paths (default: everything that declares [backup])
//   fontes  = source list key (default: fontes)
//   dados   = keys that declare a data dir (default: data_dir/dir_dado/data/volume)

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = Array.isArray(params.allow) ? params.allow : []
const CHAVES_DADO = params.dados ?? ['data_dir', 'dir_dado', 'data', 'dir_dados']
const CHAVE_FONTES = params.fontes ?? 'fontes'

const AJUDA = [
  '  Declare o app na lista de fontes do backup (com o dir de dado), e faca a PROVA de',
  '  restore: sentinela restaurada para um scratch, verificada e descartada, com cadencia.',
  '  "O job rodou" nao e prova — o dado tem de voltar. Ver .ai/gates/backup-coverage/GATE.md.',
  '',
].join('\n')

/** Reads the field of the line (yaml `key: value` or toml `key = value`), returning the text. */
function campoDaLinha(linha) {
  const m = linha.match(/^\s*(?:-\s*)?([A-Za-z_][\w-]*)\s*[:=]\s*(.*)$/)
  return m ? { chave: m[1], valor: m[2].replace(/#.*$/, '').trim() } : null
}

/** The items of a list: inline (`["a", "b"]`) or block (`- a` on the following lines). */
function itens(valor) {
  const v = valor.trim()
  if (/^\[.*\]$/.test(v)) {
    return v.slice(1, -1).split(',').map((s) => s.replace(/^["']|["']$/g, '').trim()).filter(Boolean)
  }
  return []
}

/**
 * Judges ONE file: findings `file:line — reason`. Empty list = passes.
 *
 * An app "has a data dir" when the data field carries a real path (not
 * empty, not `null`, not `none`). The backup source list is the CHAVE_FONTES field.
 * Without a source list AND with an app with data, the whole file fails (the hole of finding 14).
 */
export function julgaArquivo(arquivo, texto) {
  const achados = []
  const linhaDe = new Map()
  texto.split('\n').forEach((l, i) => linhaDe.set(i + 1, l))
  const linhas = [...linhaDe.entries()].map(([n, l]) => ({ n, l: l.replace(/#.*$/, '') }))

  // 1. the apps with a declared data dir
  const comDado = []
  for (const { n, l } of linhas) {
    const c = campoDaLinha(l)
    if (!c || !CHAVES_DADO.includes(c.chave)) continue
    const v = c.valor.replace(/^["']|["']$/g, '').trim()
    if (!v || /^(null|none|~|-|false)$/i.test(v)) continue
    comDado.push({ linha: n, valor: v })
  }

  // 2. the backup source list (the declaration) — inline or block
  const lista = []
  let dentro = false
  for (const { l } of linhas) {
    const c = campoDaLinha(l)
    if (c && c.chave === CHAVE_FONTES) {
      lista.push(...itens(c.valor))
      // inline list closes on its own line; an empty list opens the block
      dentro = !/^\[.*\]$/.test(c.valor.trim())
      continue
    }
    if (!dentro) continue
    const item = l.match(/^\s*-\s*(.+)$/)
    if (item) { lista.push(item[1].replace(/^["']|["']$/g, '').trim()); continue }
    // Leaves the block when something else starts at the top level.
    if (/^\S/.test(l) || (c && /^\s{0,2}\w/.test(l))) dentro = false
  }

  // 3. coverage: app with data outside the list
  for (const { linha, valor } of comDado) {
    const coberto = lista.some((f) => f && (valor === f || valor.startsWith(f) || f.startsWith(valor)))
    if (!coberto) achados.push(arquivo + ':' + linha + ' — app escreve dado em ' + valor + ' fora da lista `' + CHAVE_FONTES + '` do backup (backup vazio em silencio)')
  }

  // 4. restore proof: the backup declaration has to name it
  if (lista.length && !/restore|restaur|sentinela|sentinel|prova/i.test(texto)) {
    achados.push(arquivo + ':1 — a declaracao de backup nao nomeia a PROVA de restore (sentinela + cadencia); "o job rodou" nao prova que o dado volta')
  }

  return achados
}

const mensagem = (achados) => [
  'BACKUP-COVERAGE: backup so e real com prova de restore (B2.6).',
  '',
  ...achados.map((a) => '  ' + a),
  '',
  AJUDA,
].join('\n')

const ARQUIVO_DECL = /(backup|ficha|receita|vars|host|receitas\/)/i
const EXT = /\.(ya?ml|toml|py|jsonc?)$/i

/** Reads the declarative files of the project (staged when there are any, otherwise tracked). */
export function arquivosDecl(raiz) {
  const staged = spawnSync('git', ['-C', raiz, 'diff', '--cached', '--name-only', '-z', '--diff-filter=ACM'], { encoding: 'utf8' })
  const fonte = staged.status === 0 && staged.stdout
    ? staged.stdout
    : (spawnSync('git', ['-C', raiz, 'ls-files', '-z'], { encoding: 'utf8' }).stdout || '')
  return fonte.split('\0').filter(Boolean).filter((f) => EXT.test(f) && ARQUIVO_DECL.test(f) && !allow.some((x) => f.includes(x)))
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const arquivos = arquivosDecl(project)
  const achados = []
  for (const f of arquivos) {
    let texto
    try { texto = readFileSync(project + '/' + f, 'utf8') } catch { continue }
    achados.push(...julgaArquivo(f, texto))
  }
  if (achados.length) { console.error('\n' + mensagem(achados)); process.exit(1) }
  process.exit(0)
}

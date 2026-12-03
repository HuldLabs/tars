#!/usr/bin/env node
// Gera `tars-embedded.mjs` — o CATALOGO embutido no binario (`bun build --compile`).
//
// PORQUE EXISTE (fatia 2a, item 2 — "binario sem checkout"): o `dist/tars` e publicado
// como asset da release e como imagem OCI `FROM scratch` com SO' `/tars`. Nesse ambiente
// NAO ha' repo do Tars nem `TARS_HOME`: `findTars()` (que sobe do binario ate' achar
// `.ai/VERSION`) nao acha nada e `--version`/`doctor`/`sync --check` morriam com "nao achei
// a raiz do Tars". A saida e' EMBUTIR o catalogo no binario em tempo de build: o runtime o
// MATERIALIZA num diretorio de cache e passa a usa-lo como `TARS_HOME`.
//
// R3 (um lugar so'): o catalogo e' lido de `.ai/` + `templates/` — a MESMA fonte que o
// `sync` copia. Nada e' mantido em paralelo; este gerador so' SERIALIZA o que ja' existe.
//
// Uso:  node tools/framework/tars-embed-catalog.mjs [--tars <dir>] [--out <arquivo>]
//       (rodado por `task build:embed` / pelo workflow antes do `bun build --compile`)
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const arg = (nome, def) => {
  const i = process.argv.indexOf(nome)
  return i === -1 ? def : process.argv[i + 1]
}

/** Areas do catalogo que o binario precisa para `sync`/`doctor`/`hooks`. Tudo, menos lixo.
 *  O `CHANGELOG.md` e' area tambem: sem ele o `tars upgrade-notes` do binario publicado
 *  falhava com "CHANGELOG.md ausente no catalogo" (Kipp, 14/10). */
const AREAS = ['.ai', 'templates', 'CHANGELOG.md']
/** Nunca embutir: cache, lock e saida de build (nao sao asset; alguns sao do ambiente). */
const EXCLUI = [/^\.ai\/memory\/operational-memory\.jsonl$/, /\.sops$/, /(^|\/)\.DS_Store$/, /(^|\/)\.cache\//, /(^|\/)__pycache__\//]

/** Varre uma arvore devolvendo `caminho/relativo -> conteudo`, sempre com `/` (tars-paths). */
function varrer(raiz, base = raiz, out = {}) {
  for (const nome of readdirSync(join(raiz)).sort()) {
    const abs = join(raiz, nome)
    const rel = relative(base, abs).replace(/\\/g, '/')
    if (EXCLUI.some((re) => re.test(rel))) continue
    const st = statSync(abs)
    if (st.isDirectory()) varrer(abs, base, out)
    else if (st.isFile()) out[rel] = readFileSync(abs, 'utf8')
  }
  return out
}

export function gerar({ tars, out }) {
  const arquivos = {}
  for (const area of AREAS) {
    try {
      const st = statSync(join(tars, area))
      if (st.isDirectory()) varrer(join(tars, area), tars, arquivos)
      else if (st.isFile()) arquivos[area] = readFileSync(join(tars, area), 'utf8')
    } catch {
      /* area ausente: segue (o catalogo pode nao ter `templates/`) */
    }
  }
  const version = readVersion(tars)
  const modulo = render(version, arquivos)
  writeFileSync(out, modulo)
  return { version, total: Object.keys(arquivos).length, bytes: modulo.length }
}

/**
 * Where the generated module lives: sibling of this generator. Generated, gitignored.
 */
export const embeddedPath = (here = HERE) => join(here, 'tars-embedded.mjs')

/**
 * Why this exists: the module is generated at build time and never committed, so a fresh
 * clone (or worktree) made `tars.mjs` and its tests fail on a missing import. The runtime
 * now regenerates it (see `ensureEmbedded`); tests call this directly in `beforeAll`.
 * Returns `{ created: boolean }`.
 */
export function ensureEmbedded({ tars, here = HERE } = {}) {
  const out = embeddedPath(here)
  if (existsSync(out)) return { created: false }
  const raiz = resolve(tars ?? process.env.TARS_HOME ?? join(here, '..', '..'))
  gerar({ tars: raiz, out })
  return { created: true }
}

function readVersion(tars) {
  return readFileSync(join(tars, '.ai', 'VERSION'), 'utf8').trim()
}

function render(version, arquivos) {
  return `// GERADO por tars-embed-catalog.mjs — NAO edite a mao (rode \`task build:embed\`).
// O catalogo \`${version}\` embutido no binario (\`bun build --compile\`). O runtime o
// materializa num cache e passa a usa-lo como \`TARS_HOME\` quando nao ha' checkout.
export const VERSION = ${JSON.stringify(version)}
export const ARQUIVOS = ${JSON.stringify(arquivos, null, 0)}
`
}

// --- CLI -------------------------------------------------------------------
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const tars = resolve(arg('--tars', process.env.TARS_HOME ?? join(HERE, '..', '..')))
  const out = resolve(arg('--out', join(HERE, 'tars-embedded.mjs')))
  const r = gerar({ tars, out })
  console.log(`embed: catalogo ${r.version} · ${r.total} arquivo(s) · ${(r.bytes / 1024).toFixed(0)} KiB -> ${out}`)
}

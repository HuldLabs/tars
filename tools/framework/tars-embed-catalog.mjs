#!/usr/bin/env node
// Generates `tars-embedded.mjs` — the CATALOG embedded in the binary (`bun build --compile`).
//
// WHY IT EXISTS (slice 2a, item 2 — "binary without checkout"): `dist/tars` is published
// as a release asset and as an OCI image `FROM scratch` with ONLY `/tars`. In that environment
// there is NO Tars repo nor `TARS_HOME`: `findTars()` (which climbs from the binary until it finds
// `.ai/VERSION`) finds nothing and `--version`/`doctor`/`sync --check` died with "nao achei
// a raiz do Tars". The way out is to EMBED the catalog in the binary at build time: the runtime
// MATERIALIZES it into a cache directory and starts using it as `TARS_HOME`.
//
// R3 (a single place): the catalog is read from `.ai/` + `templates/` — the SAME source that
// `sync` copies. Nothing is kept in parallel; this generator only SERIALIZES what already exists.
//
// Usage:  node tools/framework/tars-embed-catalog.mjs [--tars <dir>] [--out <arquivo>]
//       (run by `task build:embed` / by the workflow before `bun build --compile`)
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const arg = (nome, def) => {
  const i = process.argv.indexOf(nome)
  return i === -1 ? def : process.argv[i + 1]
}

/** Catalog areas the binary needs for `sync`/`doctor`/`hooks`. Everything, minus junk.
 *  `CHANGELOG.md` is an area too: without it the published binary's `tars upgrade-notes`
 *  failed with "CHANGELOG.md ausente no catalogo" (Kipp, 14/10). */
const AREAS = ['.ai', 'templates', 'CHANGELOG.md']
/** Never embed: cache, lock and build output (they are not assets; some belong to the environment). */
const EXCLUI = [/^\.ai\/memory\/operational-memory\.jsonl$/, /\.sops$/, /(^|\/)\.DS_Store$/, /(^|\/)\.cache\//, /(^|\/)__pycache__\//]

/** Text stays a string; a file that does not round-trip as UTF-8 (PNG) is `{ b64 }`: `readFileSync(.., 'utf8')` corrupted
 *  `shadcn-small.png` in the dev.31 binary (dev.32-rc.1, 08/12). */
export function lerArquivo(abs) {
  const buf = readFileSync(abs)
  const txt = buf.toString('utf8')
  return Buffer.from(txt, 'utf8').equals(buf) ? txt : { b64: buf.toString('base64') }
}

/** Scans a tree returning `relative/path -> content`, always with `/` (tars-paths). */
function varrer(raiz, base = raiz, out = {}) {
  for (const nome of readdirSync(join(raiz)).sort()) {
    const abs = join(raiz, nome)
    const rel = relative(base, abs).replace(/\\/g, '/')
    if (EXCLUI.some((re) => re.test(rel))) continue
    const st = statSync(abs)
    if (st.isDirectory()) varrer(abs, base, out)
    else if (st.isFile()) out[rel] = lerArquivo(abs)
  }
  return out
}

export function gerar({ tars, out }) {
  const arquivos = {}
  for (const area of AREAS) {
    try {
      const st = statSync(join(tars, area))
      if (st.isDirectory()) varrer(join(tars, area), tars, arquivos)
      else if (st.isFile()) arquivos[area] = lerArquivo(join(tars, area))
    } catch {
      /* area absent: continue (the catalog may not have `templates/`) */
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

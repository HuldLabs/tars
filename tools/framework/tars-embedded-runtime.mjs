// Materializes the embedded CATALOG and returns its root — the standalone binary's `TARS_HOME`.
//
// WHY (slice 2a, item 2): the published binary (asset / `FROM scratch` image) runs in an
// environment WITHOUT a Tars checkout and WITHOUT `TARS_HOME`. `tars-embedded.mjs` (generated at build) brings
// version + files; here they are written to a CACHE directory (once per version) and the
// resulting root becomes `TARS_HOME` — so `sync`, `doctor` and `hooks` find the catalog.
//
// IDEMPOTENT (mantra): the folder carries the version in its name; if the sentinel exists, it does not rewrite.
// The cache belongs to the USER (`~/.cache/tars/...`), never to the repo — the binary cannot write
// next to itself (`FROM scratch` image is read-only).
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// The module is generated at build time. A fresh checkout does not have it and does not need it:
// only the compiled binary materializes the catalog. Any other import failure stays loud.
/** Bytes of an embedded entry: a string (text) or `{ b64 }` (binary, see `lerArquivo`). */
export const bytes = (v) => (typeof v === 'string' ? Buffer.from(v) : Buffer.from(v.b64, 'base64'))

let ARQUIVOS = {}
let VERSION = null
try {
  ;({ ARQUIVOS, VERSION } = await import('./tars-embedded.mjs'))
} catch (e) {
  if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e
}

/** Content hash of the embedded catalog (12 hex): two builds of the same version with different files differ. */
export function catalogHash(files = ARQUIVOS) {
  const h = createHash('sha256')
  for (const rel of Object.keys(files).sort()) h.update(rel).update('\0').update(bytes(files[rel])).update('\0')
  return h.digest('hex').slice(0, 12)
}

/**
 * Root of the embedded catalogs cache. `TARS_EMBED_CACHE` allows isolation in tests.
 * Keyed by version AND content: keyed by version alone, a candidate rebuilt at the same version reused the
 * catalog of an older build in silence (dev.31-rc.2, 04/12: the round tested the 03/12 catalog).
 */
export function raizCache(env = process.env) {
  const base = env.TARS_EMBED_CACHE ?? join(env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'tars', 'catalog')
  return join(base, VERSION ? `${VERSION}-${catalogHash()}` : 'sem-catalogo')
}

/** First embedded file whose copy under `dir` is missing or different; `null` when `dir` holds the same catalog. */
export function firstDifference(dir, files = ARQUIVOS) {
  for (const [rel, conteudo] of Object.entries(files)) {
    const p = join(dir, rel)
    if (!existsSync(p) || !readFileSync(p).equals(bytes(conteudo))) return rel
  }
  return null
}

/**
 * Writes the embedded catalog to the cache (if not already there) and returns the root.
 * Returns `null` when the generated module is empty (build without `task build:embed`).
 */
export function materializar({ env = process.env } = {}) {
  const nomes = Object.keys(ARQUIVOS)
  if (!nomes.length) return null
  const raiz = raizCache(env)
  const sentinela = join(raiz, '.ai', 'VERSION')
  if (existsSync(sentinela)) return raiz
  // ATOMIC write per file: the cache is only considered ready when the sentinel
  // (`.ai/VERSION`, the catalog marker) exists. Two concurrent runs write the
  // same content — idempotent by construction.
  for (const [rel, conteudo] of Object.entries(ARQUIVOS)) {
    const dest = join(raiz, rel)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, bytes(conteudo))
    // Guards and git hooks must be executable (sync's `cp` preserves the mode).
    if (/\.(sh|mjs)$/.test(rel) || rel.includes('/guards/') || rel.startsWith('tools/')) {
      try { chmodSync(dest, 0o755) } catch { /* melhor esforco: FS sem modo */ }
    }
  }
  return raiz
}

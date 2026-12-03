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
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// The module is generated at build time. A fresh checkout does not have it and does not need it:
// only the compiled binary materializes the catalog. Any other import failure stays loud.
let ARQUIVOS = {}
let VERSION = null
try {
  ;({ ARQUIVOS, VERSION } = await import('./tars-embedded.mjs'))
} catch (e) {
  if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e
}

/** Root of the embedded catalogs cache. `TARS_EMBED_CACHE` allows isolation in tests. */
export function raizCache(env = process.env) {
  const base = env.TARS_EMBED_CACHE ?? join(env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'tars', 'catalog')
  return join(base, VERSION ?? 'sem-catalogo')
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
    writeFileSync(dest, conteudo)
    // Guards and git hooks must be executable (sync's `cp` preserves the mode).
    if (/\.(sh|mjs)$/.test(rel) || rel.includes('/guards/') || rel.startsWith('tools/')) {
      try { chmodSync(dest, 0o755) } catch { /* melhor esforco: FS sem modo */ }
    }
  }
  return raiz
}

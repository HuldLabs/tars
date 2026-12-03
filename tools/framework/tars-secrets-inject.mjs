// Helper for `tars secrets refresh` (port of segtools' `secrets-inject.mjs`). NOT an entry
// point: whoever runs it is the `op run --env-file=<template>` of tars-secrets.mjs, which already
// resolved the template references in the ENVIRONMENT of this process. Here we only materialize the
// NAMES of the template as JSON — never one name more (the cache has exactly the template's
// list).
//
// Why `op run` and not `op inject`: the signing key is MULTILINE, and in both formats
// of `op inject` it breaks — JSON template comes in RAW (invalid JSON) and dotenv template truncates
// at the first \n SILENTLY. `op run` delivers the value INTACT in the child's environment, and
// `JSON.stringify` here escapes the line break — the only way for the cache to load this
// key. Nothing is printed beyond the name count.
//
// Usage (only via op run): node tars-secrets-inject.mjs <template> <out.json>
import fs from 'node:fs'

/** In the compiled binary it runs as `tars __secrets-inject`: this file does not exist on disk there. */
export function injetar(tpl, out) {
  if (!tpl || !out) {
    console.error('uso: node tars-secrets-inject.mjs <template> <saida.json>')
    process.exit(2)
  }

  const nomes = fs
    .readFileSync(tpl, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('=')[0].trim())
    .filter(Boolean)

  if (!nomes.length) {
    console.error(`[secrets] FATAL: template sem nenhum nome: ${tpl}`)
    process.exit(1)
  }

  const obj = {}
  const faltando = []
  for (const n of nomes) {
    const v = process.env[n]
    if (v === undefined || v === '') faltando.push(n)
    else obj[n] = v
  }
  if (faltando.length) {
    // NOISY failure: an unresolved reference (nonexistent field, vault without access) must not
    // become a missing key in the cache. Only the NAMES: a value never goes into a message.
    console.error(`[secrets] FATAL: referencia nao resolvida para: ${faltando.join(', ')}`)
    process.exit(1)
  }

  fs.writeFileSync(out, JSON.stringify(obj, null, 2) + '\n', { mode: 0o600 })
  console.log(`[secrets] ${nomes.length} nome(s) resolvido(s): ${nomes.join(' ')}`)
}

if (process.argv[1]?.endsWith('tars-secrets-inject.mjs')) injetar(...process.argv.slice(2))

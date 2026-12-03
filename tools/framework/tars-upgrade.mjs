#!/usr/bin/env node
// `tars upgrade-notes` — the UPGRADE NOTES between the consumer's version and the current one.
//
// Why it exists: the seo-brain agent spent turns deciphering what changed in Tars
// (07/10). The consumer needs ACTIONABLE notes: what changed, why, which files
// in the project are touched and the exact command to run. The source is the catalog's `CHANGELOG.md`:
//   `## 0.0.1-dev.N` + the 4 fixed subsections (`O que mudou` / `Por que` / `Arquivos
//   impactados no consumidor` / `O que o consumidor faz`).
//
// Usage (inside the consumer project):
//   tars upgrade-notes [--tars <dir>] [--project <dir>] [--from <versao>] [--json]
//
// Without `--from`, it compares the consumer's `.ai/tars.lock` with the catalog's current version and
// prints ONLY the notes of the versions strictly between the two. `tars sync` calls this at
// the end when the version went up (a line pointing to `tars upgrade-notes`).
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findTars, readVersion } from './tars-sync.mjs'

/** Version `0.0.1-dev.N` -> comparable by N; `0.0.1` (release) comes after every dev. */
export function versionKey(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-dev\.(\d+)(?:-rc\.(\d+))?)?$/.exec(String(v ?? '').trim())
  if (!m) return null
  const [, major, minor, patch, dev, rc] = m
  // Without the `-dev` suffix = final release: dev N stays just below (fractional sum). The candidate
  // `dev.N-rc.M` stays between dev.(N-1) and dev.N.
  const devPart = dev === undefined ? 1 : rc === undefined ? Number(dev) / 1000 : (Number(dev) - 1 + Number(rc) / 1000) / 1000
  return Number(major) * 1e6 + Number(minor) * 1e3 + Number(patch) + devPart
}

export const compareVersions = (a, b) => {
  const ka = versionKey(a)
  const kb = versionKey(b)
  if (ka === null || kb === null) return null // versao ilegivel: nao se compara
  return ka - kb
}

/**
 * Reads the CHANGELOG and splits it by version. Each block goes from the `## <version>` line to the next
 * `## `. Order preserved from the file (newest at the top, Keep a Changelog convention).
 */
export function parseChangelog(text) {
  const blocos = []
  let atual = null
  for (const linha of text.split('\n')) {
    const m = /^##\s+(\S+)\s*$/.exec(linha)
    if (m) {
      atual = { version: m[1], corpo: [] }
      blocos.push(atual)
      continue
    }
    if (atual) atual.corpo.push(linha)
  }
  return blocos.map((b) => ({ version: b.version, corpo: b.corpo.join('\n').trim() }))
}

/** Notes between `from` (exclusive) and `to` (inclusive), newest first. */
export function notesBetween(blocos, from, to) {
  const kf = from ? versionKey(from) : null
  const out = []
  for (const b of blocos) {
    const kv = versionKey(b.version)
    if (kv === null) continue // cabecalho sem versao (ex.: `## [Unreleased]`)
    // Candidate `dev.N-rc.M` brings the dev.N notes, which it anticipates.
    if (compareVersions(b.version, String(to).replace(/-rc\.\d+$/, '')) > 0) continue
    if (kf !== null && compareVersions(b.version, from) <= 0) continue
    out.push(b)
  }
  return out.sort((a, b) => compareVersions(b.version, a.version))
}

/** Reads the version locked in the consumer's `.ai/tars.lock` (null when there is no lock). */
export function lockVersion(project) {
  const file = join(project, '.ai', 'tars.lock')
  if (!existsSync(file)) return null
  try {
    const t = JSON.parse(readFileSync(file, 'utf8'))?.tars
    return t?.de ?? t?.version ?? null
  } catch {
    return null
  }
}

/** Joins everything: the origin version, the current one and the notes between them. */
export function upgradeNotes({ tars, project, from } = {}) {
  const catalogo = resolve(tars ?? findTars())
  const root = resolve(project ?? process.cwd())
  const changelogPath = join(catalogo, 'CHANGELOG.md')
  const version = readVersion(catalogo)
  const origem = from ?? lockVersion(root)
  if (!existsSync(changelogPath)) return { version, from: origem, notas: [], faltando: 'CHANGELOG.md ausente no catalogo' }
  const blocos = parseChangelog(readFileSync(changelogPath, 'utf8'))
  if (origem && compareVersions(origem, version) === null)
    return { version, from: origem, notas: [], faltando: `versao do lock ilegivel: '${origem}' (esperado X.Y.Z[-dev.N[-rc.M]])` }
  // Lock version the CHANGELOG does not know (old scheme, e.g.: `1.0.0` before
  // `0.0.1-dev.N`): comparing would say "already up to date" and hide everything (seo-brain, 14/10). Without
  // a known starting point, it shows ALL the notes up to the current one and says why.
  if (origem && !blocos.some((b) => b.version === origem))
    return { version, from: origem, notas: notesBetween(blocos, null, version), faltando: null, aviso: `versao do lock '${origem}' nao consta do CHANGELOG (esquema antigo?) — mostrando todas as notas ate' ${version}` }
  const notas = notesBetween(blocos, origem, version)
  return { version, from: origem, notas, faltando: null }
}

/** Prints the notes: one block per version, in newest -> oldest order. */
export function format(r, log = console.log) {
  if (r.faltando) {
    log(`tars upgrade-notes: ${r.faltando}`)
    return
  }
  if (r.aviso) log(`tars upgrade-notes — ${r.aviso}:`)
  else if (!r.from) log(`tars upgrade-notes — sem lock no consumidor; notas ate' ${r.version}:`)
  else if (!r.notas.length) log(`tars upgrade-notes — nada entre ${r.from} e ${r.version} (ja' em dia).`)
  else log(`tars upgrade-notes — de ${r.from} para ${r.version}:`)
  for (const n of r.notas) {
    log(`\n## ${n.version}\n${n.corpo}`)
  }
}

// --- CLI -------------------------------------------------------------------
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const arg = (name) => {
    const i = process.argv.indexOf(name)
    return i === -1 ? null : process.argv[i + 1]
  }
  try {
    const r = upgradeNotes({
      tars: resolve(arg('--tars') ?? findTars()),
      project: resolve(arg('--project') ?? process.cwd()),
      from: arg('--from'),
    })
    if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 2))
    else format(r)
    if (r.faltando) process.exit(1)
  } catch (err) {
    console.error(`tars upgrade-notes: ${err.message}`)
    process.exit(1)
  }
}

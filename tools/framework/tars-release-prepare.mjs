#!/usr/bin/env node
// `tars release prepare` — prints the body of the FINAL version PR (doctrine
// `.ai/governance/release.md`, step 1), built from `templates/PR-RELEASE.tpl.md` plus the
// top section of `CHANGELOG.md`. It ONLY prints: no file, no tag, no push.
//
//   tars release prepare [--project <dir>] [--tars <dir>]
//
// Fails loudly (R4) when the version source of the project is not the top of the CHANGELOG,
// or when that section lacks one of the 4 fixed subsections the consumer reads.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseChangelog } from './tars-upgrade.mjs'
import { findTars } from './tars-sync.mjs'

/** The 4 fixed subsections; a section without any of them is not upgrade notes. */
export const SUBSECTIONS = ['O que mudou', 'Por que', 'Arquivos impactados', 'O que o consumidor faz']

/** The version source of the project: `VERSION`, `.ai/VERSION` (the catalog's own source),
 *  `pyproject.toml` or `package.json`. `null` when none exists. */
export function versionSource(project) {
  const cands = ['VERSION', '.ai/VERSION'].map((rel) => [rel, project])
  for (const [rel, root] of cands) {
    const f = join(root, rel)
    if (existsSync(f)) return { fonte: rel, versao: readFileSync(f, 'utf8').trim() }
  }
  const py = join(project, 'pyproject.toml')
  if (existsSync(py)) {
    const m = /^\s*version\s*=\s*["']([^"']+)["']/m.exec(readFileSync(py, 'utf8'))
    return { fonte: 'pyproject.toml', versao: m ? m[1] : null }
  }
  const pkg = join(project, 'package.json')
  if (existsSync(pkg)) return { fonte: 'package.json', versao: JSON.parse(readFileSync(pkg, 'utf8')).version ?? null }
  return { fonte: null, versao: null }
}

/** The PR body for `version`: template filled with the version source and its CHANGELOG
 *  section. Throws naming what is missing instead of printing a half-made PR. */
export function prepare({ project = process.cwd(), tars = findTars() } = {}) {
  const src = versionSource(project)
  if (!src.versao) throw new Error('sem fonte de versao no projeto (VERSION, pyproject.toml ou package.json)')
  const changelog = readFileSync(join(project, 'CHANGELOG.md'), 'utf8')
  const blocks = parseChangelog(changelog)
  const top = blocks.find((b) => /^\d+\.\d+\.\d+/.test(b.version))
  if (!top) throw new Error('CHANGELOG.md sem nenhuma secao "## X.Y.Z[-dev.N]"')
  if (top.version !== src.versao)
    throw new Error(`fonte da versao (${src.fonte} = ${src.versao}) != topo do CHANGELOG (${top.version})`)
  const missing = SUBSECTIONS.filter((s) => !new RegExp(`^###\\s+${s}`, 'm').test(top.corpo))
  if (missing.length) throw new Error(`secao ${top.version} do CHANGELOG sem as subsecoes: ${missing.join(', ')}`)
  const tplFile = join(tars, 'templates/PR-RELEASE.tpl.md')
  if (!existsSync(tplFile)) throw new Error(`template ausente: ${tplFile}`)
  const tpl = readFileSync(tplFile, 'utf8')
  const body = tpl
    .replace(/^<!--[\s\S]*?-->\n\n?/, '')
    .replaceAll('v<X.Y.Z[-dev.N]>', `v${src.versao}`)
    .replace('<package.json | pyproject.toml | VERSION>', src.fonte)
    .replace('`<versão>`', `\`${src.versao}\``)
  // The "O que entra" bullets are the section's "O que mudou": one source (R3). The
  // checklist heading spells the version with an accent (`<versão>`), so the last replace
  // covers that placeholder too — every version in the body comes from the single source.
  const what = /^###\s+O que mudou\s*\n([\s\S]*?)(?=^###\s|\s*$)/m.exec(top.corpo)?.[1].trim() ?? ''
  const marker = '### O que entra\n'
  const at = body.indexOf(marker)
  const next = body.indexOf('\n### ', at + marker.length)
  const filled = body.slice(0, at + marker.length) + what + '\n' + body.slice(next)
  return filled.replaceAll('<versão>', src.versao)
}

export function cli(rest, { cwd = process.cwd(), log = console.log } = {}) {
  const i = rest.indexOf('--project')
  const j = rest.indexOf('--tars')
  const project = resolve(i === -1 ? cwd : rest[i + 1])
  const tars = resolve(j === -1 ? findTars() : rest[j + 1])
  log(prepare({ project, tars }))
}

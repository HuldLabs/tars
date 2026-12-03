import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { prepare, SUBSECTIONS } from './tars-release-prepare.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TARS = path.join(HERE, '..', '..')

const SECTION = (v, body = '') =>
  `## ${v}\n\n` +
  (body ||
    `${SUBSECTIONS.map((s) => `### ${s}\n- item ${s}\n\n`).join('')}`)

function project({ version = '0.0.3', changelog } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tars-release-prepare-'))
  fs.writeFileSync(path.join(dir, 'VERSION'), `${version}\n`)
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog ?? `# CHANGELOG\n\n${SECTION(version)}`)
  return dir
}

describe('tars release prepare', () => {
  it('prints the PR body from the template + the top CHANGELOG section', () => {
    const md = prepare({ project: project(), tars: TARS })
    expect(md).toMatch(/^## Versão `v0\.0\.3`/)
    expect(md).toContain('**Fonte da versão:** `VERSION` = `0.0.3`')
    expect(md).toContain('- item O que mudou')
    expect(md).not.toContain('<X.Y.Z[-dev.N]>')
    expect(md).toContain('tag `v0.0.3`')
  })

  it('does NOT write anything (prints only)', () => {
    const dir = project()
    const before = fs.readdirSync(dir).sort()
    prepare({ project: dir, tars: TARS })
    expect(fs.readdirSync(dir).sort()).toEqual(before)
    expect(execFileSync('git', ['-C', TARS, 'status', '--short', 'templates'], { encoding: 'utf8' })).toBe('')
  })

  it('fails when the version source is not the CHANGELOG top', () => {
    const dir = project({ version: '0.0.3', changelog: `# C\n\n${SECTION('0.0.4')}` })
    expect(() => prepare({ project: dir, tars: TARS })).toThrow(/!= topo do CHANGELOG/)
  })

  it.each(SUBSECTIONS)('fails when the top section lacks "%s"', (missing) => {
    const body = SUBSECTIONS.filter((s) => s !== missing).map((s) => `### ${s}\n- x\n\n`).join('')
    const dir = project({ changelog: `# C\n\n${SECTION('0.0.3', body)}` })
    expect(() => prepare({ project: dir, tars: TARS })).toThrow(new RegExp(`sem as subsecoes:.*${missing}`))
  })

  it('accepts a catalog whose only source is .ai/VERSION', () => {
    const dir = project()
    fs.unlinkSync(path.join(dir, 'VERSION'))
    fs.mkdirSync(path.join(dir, '.ai'))
    fs.writeFileSync(path.join(dir, '.ai/VERSION'), '0.0.3\n')
    expect(prepare({ project: dir, tars: TARS })).toContain('**Fonte da versão:** `.ai/VERSION` = `0.0.3`')
  })

  it('CLI fails loudly with a non-zero exit on a mismatch', () => {
    const dir = project({ version: '0.0.3', changelog: `# C\n\n${SECTION('0.0.9')}` })
    expect(() => execFileSync(process.execPath, [path.join(HERE, 'tars.mjs'), 'release', 'prepare', '--project', dir, '--tars', TARS], { stdio: 'pipe' })).toThrow(/Command failed/)
  })
})

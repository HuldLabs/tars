import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { estadoDaVersao, julgar, levelChanges } from './gate.mjs'

describe('release-guard levels', () => {
  it.each([
    ['0.0.1-dev.31', '0.0.1-dev.32', []],
    ['0.0.1-dev.31', '1.0.0-dev.32', ['major', 'patch']],
    ['0.0.1-dev.31', '0.0.2-dev.1', ['patch']],
    ['0.0.1-dev.31', '0.0.1-dev.33', ['skipping N']],
    ['0.0.1-dev.31', '0.0.1', ['dropping -dev']],
  ])('%s to %s', (a, b, kinds) => expect(levelChanges(a, b)).toEqual(kinds))
  it('judges the version even when the commit touches nothing else', () => {
    expect(julgar('/', { arquivos: ['.ai/VERSION'], head: '0.0.1-dev.31', atual: '1.0.0-dev.32', mensagem: 'x' }).ok).toBe(false)
  })
})

describe('release-guard open version (owner 04/12: the owner cuts; untagged work joins it)', () => {
  const engine = ['.ai/gates/source-doc/gate.mjs', 'CHANGELOG.md']
  it('accepts a note in the open version without a bump (Tars #121 case)', () => {
    expect(julgar('/', { arquivos: engine, head: '0.0.1-dev.31', atual: '0.0.1-dev.31', mensagem: 'x', estado: 'open' }).ok).toBe(true)
  })
  it('refuses opening the next version while the current one has no tag (Tars #120 case)', () => {
    const r = julgar('/', { arquivos: [...engine, '.ai/VERSION'], head: '0.0.1-dev.31', atual: '0.0.1-dev.32', mensagem: 'x', estado: 'open' })
    expect(r.ok).toBe(false)
    expect(r.motivo).toMatch(/still open/)
  })
  it('accepts opening the next version when the owner approved the cut', () => {
    const mensagem = 'x\n\nLevel-Approved: 2026-12-04 owner in chat\n'
    expect(julgar('/', { arquivos: [...engine, '.ai/VERSION'], head: '0.0.1-dev.31', atual: '0.0.1-dev.32', mensagem, estado: 'open' }).ok).toBe(true)
  })
  it('refuses an engine change in the open version without a note', () => {
    expect(julgar('/', { arquivos: ['.ai/gates/source-doc/gate.mjs'], head: '0.0.1-dev.31', atual: '0.0.1-dev.31', mensagem: 'x', estado: 'open' }).ok).toBe(false)
  })
  it('keeps the bump rule once the version is cut', () => {
    expect(julgar('/', { arquivos: engine, head: '0.0.1-dev.30', atual: '0.0.1-dev.30', mensagem: 'x', estado: 'cut' }).ok).toBe(false)
  })
  it('reads the tag state: local tag = cut, no remote = unknown', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rg-'))
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' })
    git('init', '-q')
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'base')
    expect(estadoDaVersao(dir, '0.0.1-dev.31')).toBe('unknown')
    // tag.gpgsign=false: a global `tag.gpgsign=true` (the Daneel devcontainer) turns `git tag` into an annotated tag
    // that needs a message, and the test failed on the machine instead of on the code
    git('-c', 'tag.gpgsign=false', 'tag', 'v0.0.1-dev.31')
    expect(estadoDaVersao(dir, '0.0.1-dev.31')).toBe('cut')
  })
})

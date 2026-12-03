import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const GATE = resolve(import.meta.dirname, '../../.ai/gates/push-after-commit/gate.mjs')
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && !k.startsWith('TARS_')))
let root, repo, remote
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: ENV }).trim()
const gate = (extra = {}) => spawnSync('node', [GATE], { cwd: repo, encoding: 'utf8', env: { ...ENV, TARS_ACTOR: 'agent', ...extra } })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tars-push-'))
  repo = join(root, 'repo')
  remote = join(root, 'remote.git')
  mkdirSync(repo)
  execFileSync('git', ['init', '-q', '--bare', remote], { env: ENV })
  git(repo, 'init', '-q', '-b', 'feat/x')
  git(repo, 'remote', 'add', 'origin', remote)
  writeFileSync(join(repo, 'a'), '1')
  git(repo, 'add', 'a')
  git(repo, 'commit', '-q', '-m', 'one')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const pushed = () => git(remote, 'for-each-ref', '--format=%(refname:short)')

describe('push-after-commit', () => {
  it('pushes the branch of an agent commit', () => {
    expect(gate().status).toBe(0)
    expect(pushed()).toBe('feat/x')
  })
  it('never touches a human commit', () => {
    expect(gate({ TARS_ACTOR: 'human' }).status).toBe(0)
    expect(pushed()).toBe('')
  })
  it('does nothing on a detached HEAD', () => {
    git(repo, 'checkout', '-q', '--detach')
    expect(gate().stdout).toMatch(/nothing pushed/)
    expect(pushed()).toBe('')
  })
  it('shouts when the push fails', () => {
    git(repo, 'remote', 'set-url', 'origin', join(root, 'missing.git'))
    const r = gate()
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/PUSH FAILED; the commit of feat\/x/)
  })
  it('uses the command of the repo', () => {
    expect(gate({ TARS_GATE_PARAMS: JSON.stringify({ command: ['git', 'push', 'origin', 'HEAD:refs/heads/other'] }) }).status).toBe(0)
    expect(pushed()).toBe('other')
  })
})

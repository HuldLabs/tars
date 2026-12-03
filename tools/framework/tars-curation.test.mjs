import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KNOWLEDGE_PATHS, deltaOf, headOf, readState, siblingRepos, curate, writeState } from './tars-curation.mjs'

// A real git repo in a tmp: curation is measured by `git log/diff`, so an fs mock
// would not do — the test proves against the same mechanism that runs in production.
function gitInit(dir) {
  const g = (args) => execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'] })
  g(['init', '-q'])
  g(['config', 'user.email', 't@t.local'])
  g(['config', 'user.name', 'T'])
}

function commit(dir, files, msg) {
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true })
    writeFileSync(join(dir, rel), body)
    execFileSync('git', ['-C', dir, 'add', rel], { stdio: 'ignore' })
  }
  execFileSync('git', ['-C', dir, 'commit', '-q', '-m', msg], { stdio: 'ignore' })
}

let root
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tars-cur-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('tars curation — delta por ponteiro', () => {
  it('sem ponteiro: nao inventa delta, entrega o HEAD inicial', () => {
    const repo = join(root, 'r')
    mkdirSync(repo)
    gitInit(repo)
    commit(repo, { 'docs/estudos/a.md': 'x' }, 'estudo')
    const d = deltaOf(repo, null)
    expect(d.head.sha).toBeTruthy()
    expect(d.novel).toBe(false)
    expect(d.reason).toMatch(/sem ponteiro/)
  })

  it('ponteiro = HEAD: idempotente (nada andou)', () => {
    const repo = join(root, 'r')
    mkdirSync(repo)
    gitInit(repo)
    commit(repo, { 'docs/estudos/a.md': 'x' }, 'estudo')
    const head = headOf(repo)
    const d = deltaOf(repo, head.sha)
    expect(d.novel).toBe(false)
    expect(d.reason).toMatch(/sem commit novo/)
  })

  it('commit novo em caminho de conhecimento -> novel; codigo puro -> nao', () => {
    const repo = join(root, 'r')
    mkdirSync(repo)
    gitInit(repo)
    commit(repo, { 'docs/estudos/a.md': 'x' }, 'estudo')
    const before = headOf(repo)
    // product code (not a knowledge path): does not count
    commit(repo, { 'src/app.js': 'x' }, 'feat codigo')
    expect(deltaOf(repo, before.sha).novel).toBe(false)
    // now knowledge: counts
    commit(repo, { 'docs/estudos/b.md': 'y' }, 'estudo novo')
    const d = deltaOf(repo, before.sha)
    expect(d.novel).toBe(true)
    expect(d.commits.join('\n')).toMatch(/estudo novo/)
    expect(d.files).toContain('docs/estudos/b.md')
  })

  it('ponteiro inexistente (force-push) -> novel com motivo, sem quebrar', () => {
    const repo = join(root, 'r')
    mkdirSync(repo)
    gitInit(repo)
    commit(repo, { 'docs/estudos/a.md': 'x' }, 'estudo')
    const d = deltaOf(repo, 'deadbee')
    expect(d.novel).toBe(true)
    expect(d.reason).toMatch(/nao existe/)
  })

  it('siblingRepos devolve so pastas que sao repo git, ordenadas', () => {
    const a = join(root, 'zeta')
    const b = join(root, 'alpha')
    mkdirSync(a); mkdirSync(b)
    gitInit(a); gitInit(b)
    mkdirSync(join(root, 'nao-repo'))
    expect(siblingRepos(root).map((p) => p.slice(root.length + 1))).toEqual(['alpha', 'zeta'])
  })

  it('avanca o ponteiro so de quem andou E foi declarado lido, e o estado e ordenado', () => {
    const a = join(root, 'aa')
    const b = join(root, 'bb')
    mkdirSync(a); mkdirSync(b)
    gitInit(a); gitInit(b)
    commit(a, { 'docs/estudos/a.md': 'x' }, 'estudo a')
    commit(b, { 'BACKLOG.md': '# b' }, 'backlog b')
    const stateFile = join(root, 'state.json')
    writeState(stateFile, { repos: { aa: { sha: headOf(a).sha, iso: '2026-01-01' } } })
    // bb never had a pointer: gets the initial one; aa did not move but already had a pointer -> unchanged.
    curate({ reposDir: root, stateFile, advance: true, reviewed: ['bb'] })
    const st = readState(stateFile).repos
    expect(Object.keys(st)).toEqual(['aa', 'bb'])
    expect(st.aa.iso).toBe('2026-01-01')
    expect(st.bb.sha).toBe(headOf(b).sha)
  })

  it('leitura PARCIAL nao avanca ponteiro (a regra da rodada de 13/10)', () => {
    const a = join(root, 'aa')
    const b = join(root, 'bb')
    mkdirSync(a); mkdirSync(b)
    gitInit(a); gitInit(b)
    commit(a, { 'docs/estudos/a.md': 'x' }, 'estudo a')
    commit(b, { 'BACKLOG.md': '# b' }, 'backlog b')
    const stateFile = join(root, 'state.json')
    const base = { sha: '0000000', iso: '2026-01-01' }
    writeState(stateFile, { repos: { aa: { ...base }, bb: { ...base } } })
    const before = readFileSync(stateFile, 'utf8')

    // `--advance` without `--reviewed` = sample: measures, warns and writes NOTHING.
    const semLeitura = curate({ reposDir: root, stateFile, advance: true })
    expect(semLeitura.advanced).toEqual([])
    expect(readFileSync(stateFile, 'utf8')).toBe(before)

    // Declaring only `aa` read in full: `bb` (what stayed in the sample) does NOT advance.
    const parcial = curate({ reposDir: root, stateFile, advance: true, reviewed: ['aa'] })
    expect(parcial.advanced).toEqual(['aa'])
    const st = readState(stateFile).repos
    expect(st.aa.sha).toBe(headOf(a).sha)
    expect(st.bb.sha).toBe('0000000')
  })

  it('`--reviewed *` avanca os que andaram (rodada que leu tudo)', () => {
    const a = join(root, 'aa')
    mkdirSync(a); gitInit(a)
    commit(a, { 'docs/estudos/a.md': 'x' }, 'estudo a')
    const stateFile = join(root, 'state.json')
    writeState(stateFile, { repos: { aa: { sha: '0000000', iso: '2026-01-01' } } })
    const r = curate({ reposDir: root, stateFile, advance: true, reviewed: ['*'] })
    expect(r.advanced).toEqual(['aa'])
    expect(readState(stateFile).repos.aa.sha).toBe(headOf(a).sha)
  })

  it('os caminhos de conhecimento cobrem os dois padroes de estudo (docs/ e raiz)', () => {
    expect(KNOWLEDGE_PATHS).toContain('docs/estudos')
    expect(KNOWLEDGE_PATHS).toContain('estudos')
    expect(KNOWLEDGE_PATHS).toContain('HANDOFF*')
    expect(KNOWLEDGE_PATHS).toContain('.ai/memory')
  })
})

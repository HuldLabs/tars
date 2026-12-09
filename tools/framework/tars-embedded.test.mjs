// SLICE 2A, item 2 — "binary without checkout": the compiled `dist/tars` must work in a
// directory WITHOUT the Tars repo and WITHOUT `TARS_HOME`, wherever it is published (release
// asset / `FROM scratch` image with only `/tars`). The proof is to run the REAL BINARY
// in a tmpdir — not an isolated function.
//
// What depended on the checkout (`--version`, `doctor`, `sync --check`) was a BUG: the fix is to
// EMBED the catalog in the binary at build (`tars-embed-catalog.mjs` -> `tars-embedded.mjs`) and
// materialize it into a cache on first use (`tars-embedded-runtime.mjs`).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ARQUIVOS, VERSION } from './tars-embedded.mjs'
import { embeddedPath, ensureEmbedded } from './tars-embed-catalog.mjs'
import { catalogHash, firstDifference, materializar, raizCache } from './tars-embedded-runtime.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const TARS = resolve(HERE, '..', '..')
const BIN = join(TARS, 'dist', 'tars')

const tmp = () => mkdtempSync(join(tmpdir(), 'tars-embed-'))

describe('catalogo embutido — geracao', () => {
  it('traz a versao do catalogo e os assets que o binario precisa', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/)
    // The files that `sync`/`doctor`/`hooks` read: the manifest, the version and the gates.
    expect(Object.keys(ARQUIVOS)).toContain('.ai/VERSION')
    expect(Object.keys(ARQUIVOS)).toContain('.ai/tars.toml')
    // The binary's `upgrade-notes` reads the embedded catalog's CHANGELOG (Kipp, 14/10).
    expect(Object.keys(ARQUIVOS)).toContain('CHANGELOG.md')
    expect(Object.keys(ARQUIVOS).some((p) => p.startsWith('.ai/gates/'))).toBe(true)
    expect(Object.keys(ARQUIVOS).some((p) => p.startsWith('.ai/guards/'))).toBe(true)
  })

  it('NAO embute cache nem segredo (so asset)', () => {
    expect(Object.keys(ARQUIVOS).some((p) => p.endsWith('.sops'))).toBe(false)
    expect(Object.keys(ARQUIVOS).some((p) => p.includes('.cache/'))).toBe(false)
  })
})

describe('ensureEmbedded — fresh clone/worktree sem o modulo gerado', () => {
  // The regression: the generated module is gitignored, so a fresh checkout failed to import
  // it before any test ran. A tmp dir with only `.ai/VERSION` stands in for the clone.
  it('creates the missing module from the catalog and is idempotent', () => {
    const here = tmp()
    const tars = tmp()
    mkdirSync(join(tars, '.ai'), { recursive: true })
    writeFileSync(join(tars, '.ai', 'VERSION'), '9.9.9-dev.1\n')
    expect(existsSync(embeddedPath(here))).toBe(false)
    expect(ensureEmbedded({ tars, here })).toEqual({ created: true })
    expect(readFileSync(embeddedPath(here), 'utf8')).toMatch(/export const VERSION = "9\.9\.9-dev\.1"/)
    // Second call leaves the existing module alone (it is a build input, not a moving value).
    writeFileSync(embeddedPath(here), '// sentinel\n')
    expect(ensureEmbedded({ tars, here })).toEqual({ created: false })
    expect(readFileSync(embeddedPath(here), 'utf8')).toBe('// sentinel\n')
  })
})

describe('binary assets survive the embed (dev.32-rc.1: shadcn-small.png came out corrupted)', () => {
  it('every embedded PNG materializes byte-identical to the catalog', () => {
    const png = '.ai/skills/shadcn/assets/shadcn-small.png'
    const dir = tmp()
    const root = materializar({ env: { TARS_EMBED_CACHE: dir } })
    expect(readFileSync(join(root, png)).equals(readFileSync(join(TARS, png)))).toBe(true)
  })
})

describe('materializar — o catalogo embutido vira um TARS_HOME', () => {
  it('escreve a arvore no cache e devolve a raiz (idempotente)', () => {
    const cache = join(tmp(), 'catalog')
    const env = { TARS_EMBED_CACHE: cache }
    const raiz = materializar({ env })
    expect(raiz).toBe(raizCache(env))
    expect(existsSync(join(raiz, '.ai', 'VERSION'))).toBe(true)
    // Runs again: does not rewrite (the sentinel is already there) and returns the SAME root.
    expect(materializar({ env })).toBe(raiz)
  })

  it('cache key carries the content: same version, other files = other root (dev.31-rc.2)', () => {
    const a = { '.ai/VERSION': '0.0.1-dev.9\n', 'x.md': 'one' }
    expect(catalogHash(a)).toBe(catalogHash({ ...a }))
    expect(catalogHash({ ...a, 'x.md': 'two' })).not.toBe(catalogHash(a))
    expect(raizCache({ TARS_EMBED_CACHE: '/c' })).toMatch(/-[0-9a-f]{12}$/)
  })

  it('firstDifference names the file a checkout lacks or changed, null when identical', () => {
    const dir = tmp()
    const files = { 'a.md': 'same', 'sub/b.md': 'new text' }
    mkdirSync(join(dir, 'sub'), { recursive: true })
    writeFileSync(join(dir, 'a.md'), 'same')
    expect(firstDifference(dir, files)).toBe('sub/b.md')
    writeFileSync(join(dir, 'sub', 'b.md'), 'old text')
    expect(firstDifference(dir, files)).toBe('sub/b.md')
    writeFileSync(join(dir, 'sub', 'b.md'), 'new text')
    expect(firstDifference(dir, files)).toBe(null)
  })
})

// The binary: compiles ONCE (`bun build --compile` takes ~3s) and the tests run against it.
describe('binario compilado SEM checkout (fatia 2a, item 2)', () => {
  let dir // tmpdir onde o binario e' COPIADO (fora do repo) e o cache embutido e' isolado

  beforeAll(() => {
    dir = tmp()
    // Regenerates the embedded module from the current catalog and compiles — the proof uses the
    // binary that the release publishes, not an old `dist/tars`.
    execFileSync('node', [join(TARS, 'tools', 'framework', 'tars-embed-catalog.mjs'), '--tars', TARS, '--out', join(TARS, 'tools', 'framework', 'tars-embedded.mjs')], { stdio: 'ignore' })
    execFileSync('bun', ['build', '--compile', join(TARS, 'tools', 'framework', 'tars.mjs'), '--outfile', BIN], { stdio: 'ignore' })
  }, 60_000)

  /** Runs the binary COPIED outside the repo, without TARS_HOME, with the embedded cache isolated. */
  const rodarBin = (args, cwd = dir) => {
    const bin = join(dir, 'tars')
    if (!existsSync(bin)) execFileSync('cp', [BIN, bin])
    return spawnSync(bin, args, {
      cwd,
      encoding: 'utf8',
      // `TARS_HOME` ABSENT on purpose (the bug scenario); the embedded cache stays in `dir`.
      env: { PATH: process.env.PATH, TARS_EMBED_CACHE: join(dir, 'cache') },
    })
  }

  it('--version responde a versao do catalogo (nao "nao achei a raiz do Tars")', () => {
    const r = rodarBin(['--version'])
    expect(r.stderr).not.toMatch(/nao achei a raiz do Tars/)
    expect(r.stdout.trim()).toBe(VERSION)
    expect(r.status).toBe(0)
  })

  it('doctor resolve as doutrinas a partir do catalogo embutido', () => {
    const r = rodarBin(['doctor', '--project', dir, '--json'])
    expect(r.stderr).not.toMatch(/nao achei a raiz do Tars/)
    expect(r.stdout).toMatch(/catalogo /)
    // The CATALOG came from the binary: the catalog doctrines were loaded and NONE was left
    // PHANTOM (the proof runs against the materialized root). The exit != 0 here is only the tmpdir
    // project without `.claude/settings.json` (wiring) — it is not the "without checkout" defect.
    const r2 = rodarBin(['doctor', '--project', dir])
    const catalogo = (r2.stdout.match(/catalogo (.+)/) ?? [])[1]
    expect(catalogo).toBeTruthy()
    // The output goes into the failure: the intermittent PHANTOM only shows with the whole suite in parallel.
    expect(r2.stdout, r2.stdout + r2.stderr).toMatch(/PHANTOM 0/)
    expect(r2.stdout).not.toMatch(/nao achei a raiz do Tars/)
  })

  it('sync --check julga a base contra o catalogo embutido', () => {
    const proj = join(dir, 'proj')
    mkdirSync(join(proj, '.ai'), { recursive: true })
    writeFileSync(join(proj, '.ai', 'tars.toml'), '[tars]\nversion = "0.0.1-dev.17"\n')
    const r = rodarBin(['sync', '--check', '--project', proj], proj)
    expect(r.stderr).not.toMatch(/nao achei a raiz do Tars/)
    expect(r.stdout).toMatch(/base do Tars ok/)
    expect(r.status).toBe(0)
  })

  it('identity show le a identidade do projeto (sem checkout)', () => {
    const proj = join(dir, 'proj2')
    mkdirSync(join(proj, '.ai'), { recursive: true })
    writeFileSync(join(proj, '.ai', 'tars.toml'), '[identity]\nactor = "daneel"\n')
    const r = rodarBin(['identity', 'show', '--project', proj], proj)
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/daneel/)
  })
})

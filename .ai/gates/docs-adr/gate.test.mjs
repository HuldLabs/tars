import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The gate judges the staged index, so every case stages a real file in a throwaway repo.
const HERE = path.dirname(fileURLToPath(import.meta.url))
const GATE = path.join(HERE, 'gate.mjs')

function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tars-docs-adr-'))
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' })
  execFileSync('git', ['init', '-q', dir], { stdio: 'ignore' })
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), body)
    git('add', f)
  }
  return dir
}
const run = (dir) => spawnSync(process.execPath, [GATE], { encoding: 'utf8', env: { ...process.env, TARS_PROJECT: dir } })

describe('gate docs-adr', () => {
  it('REPROVA ADR accepted without "## Confirmação"', () => {
    const r = run(repo({ 'docs/engineering/adr/0001-x.md': '# 0001 · x\n\n- Status: aceito\n\n## Decisão\nx\n' }))
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Confirmação/)
  })

  it('APROVA ADR accepted with "## Confirmação"', () => {
    const r = run(repo({ 'docs/adr/0001-x.md': '- Status: aceito\n\n## Confirmação\n- tests/x.test.ts\n' }))
    expect(r.status).toBe(0)
  })

  it('APROVA ADR proposed without the section', () => {
    expect(run(repo({ 'docs/adr/0001-x.md': '- Status: proposto\n' })).status).toBe(0)
  })

  it.each(['src/a.ts', 'tools/framework/x.mjs', 'app/main.py'])('REPROVA code importing a spike: %s', (f) => {
    const r = run(repo({ [f]: "import { x } from '../../docs/engineering/spikes/s1-x/lib.js'\n" }))
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/spikes/)
  })

  it('APROVA code citing the spike by path in a comment or docs importing it', () => {
    const r = run(repo({ 'src/a.ts': '// measured in docs/engineering/spikes/s1-x/\n', 'docs/s.md': "import x from '../docs/engineering/spikes/s1/lib.js'\n" }))
    expect(r.status).toBe(0)
  })

  it('FAILS CLOSED without git', () => {
    const r = run(fs.mkdtempSync(path.join(os.tmpdir(), 'tars-nogit-')))
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/NOT judged/)
  })
})

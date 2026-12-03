import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const GUARD = resolve(import.meta.dirname, '../../.ai/guards/foreground-long-command.sh')
const run = (command, input = {}, dir = tmpdir()) =>
  spawnSync('bash', [GUARD], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command, ...input } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } }).status

describe('foreground-long-command', () => {
  it.each(['uv sync --frozen', 'cd web && npm install', 'bun add zod', 'next build', 'npx next build', 'docker build -t x .', 'uv run pytest', 'uv run pytest -q', 'npm audit | tail -3', 'timeout 600 uv lock'])('bars %s', (c) => {
    expect(run(c)).toBe(2)
    expect(run(c, { run_in_background: true })).toBe(0)
  })
  it.each(['uv run pytest tests/test_a.py', 'uv run pytest -q tests/test_a.py', 'timeout 10 uv lock', 'grep -n "npm install" README.md', "echo 'docker build .'", 'git commit -m "next build"', 'cat > a.md <<\'EOF\'\nnpm install\nEOF', 'ls', 'docker ps', 'npm run lint'])('lets %s pass', (c) => {
    expect(run(c)).toBe(0)
  })
  it('reads the patterns of the project', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tars-long-'))
    mkdirSync(join(dir, '.ai'))
    writeFileSync(join(dir, '.ai', 'long-commands.txt'), '# gates\nbash gates\\.sh\n')
    expect(run('bash gates.sh', {}, dir)).toBe(2)
    expect(run('bash gates.sh')).toBe(0)
    rmSync(dir, { recursive: true })
  })
})

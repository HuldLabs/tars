// Every `tars <command> [--flag]` quoted as code in docs/*.md, README.md and .ai/skills/tars-*/SKILL.md must exist in
// the CLI ("memory tags --check" shipped in a guide). Only code is read: a span that starts with `tars`, or a fenced
// line that does (catalogo.md is generated and truncated). Prose about "tars" is not a command.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from './tars.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')
const SOURCE = fs
  .readdirSync(import.meta.dirname)
  .filter((f) => /^(tars|ai)[a-z-]*\.mjs$/.test(f))
  .map((f) => fs.readFileSync(path.join(import.meta.dirname, f), 'utf8'))
  .join('\n')

export function commandsIn(text) {
  const out = []
  const add = (code) => {
    const m = /^(?:\$ )?tars\s+([a-z][a-z-]*)(.*)/s.exec(code.trim())
    if (m) out.push({ command: m[1], flags: m[2].split(/\s+#|[|;&]/)[0].match(/(?<=\s|\[)--[a-z][a-z-]*/g) ?? [] })
  }
  const prose = text.replace(/^[ \t]*```[^\n]*\n([\s\S]*?)^[ \t]*```/gm, (_, body) => (body.split('\n').forEach(add), ''))
  for (const m of prose.matchAll(/`([^`]+)`/g)) add(m[1])
  return out
}

// A flag is real when the source that handles commands names it as a literal.
export const unknown = (text, where) =>
  commandsIn(text).flatMap(({ command, flags }) => [
    ...(Object.hasOwn(COMMANDS, command) || command === 'version' ? [] : [`${where}: tars ${command}`]),
    ...flags.filter((f) => !new RegExp(`['"\`\\s[(|]${f}(?![a-z-])`).test(SOURCE) && !SOURCE.includes(`['${f.slice(2)}']`)).map((f) => `${where}: tars ${command} ${f}`),
  ])

describe('tars commands quoted in the docs exist in the CLI', () => {
  it('every documented command and flag is real', () => {
    const docs = fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md') && f !== 'catalogo.md').map((f) => `docs/${f}`)
    const skills = fs.readdirSync(path.join(ROOT, '.ai/skills')).filter((d) => d.startsWith('tars-')).map((d) => `.ai/skills/${d}/SKILL.md`)
    const files = [...docs, 'README.md', ...skills]
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
    expect(files.flatMap((f) => commandsIn(read(f))).length).toBeGreaterThan(30)
    expect(files.flatMap((f) => unknown(read(f), f))).toEqual([])
  })
  it('reproves a command and a flag the CLI does not have', () => {
    expect(unknown('rode `tars bogus` e `tars adopt --invented`', 'x')).toEqual(['x: tars bogus', 'x: tars adopt --invented'])
    expect(unknown('```bash\ntars adopt --invented # x\n```', 'x')).toEqual(['x: tars adopt --invented'])
  })
  it('reads code, not prose', () => {
    expect(commandsIn('o bug vai no BACKLOG do tars com repo')).toEqual([])
    expect(commandsIn('`tars adopt --prove`')).toEqual([{ command: 'adopt', flags: ['--prove'] }])
  })
})

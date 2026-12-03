// read-router: editing an area requires having READ its documents in this context (PreToolUse on the edit tools).
//
// Routes live in the project, `.ai/routes.json`: { "routes": [{ "area", "paths": [glob], "read": [file],
// "skills": [name], "enforce": "block" | "suggest" }] }. The proof is the harness transcript AFTER the last compaction:
// a compaction drops what was read, so it asks for the reading again. A partial Read covers only its lines, and a Read
// that failed covers nothing. It proves the text reached the context, not that it was understood.
//
// Alternative discarded: recording reads in a PostToolUse file. It needs another wired event and its file survives a
// compaction, which is exactly when the reading is lost.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_READ_LINES = 2000 // what the Read tool returns without `limit`
const CHUNK = 4 * 1024 * 1024
const MAX_SCAN = 256 * 1024 * 1024

const globRe = (glob) =>
  new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m])}$`)

/** Transcript lines since the last compaction, read from the end: a long session has a transcript of gigabytes. */
export function contextLines(file) {
  const fd = openSync(file, 'r')
  try {
    let end = fstatSync(fd).size
    const start = Math.max(0, end - MAX_SCAN)
    const parts = []
    let tail = ''
    while (end > start) {
      const size = Math.min(CHUNK, end - start)
      const buf = Buffer.alloc(size)
      readSync(fd, buf, 0, size, end - size)
      end -= size
      // latin1 keeps bytes 1:1, so a character split between chunks is not lost
      const text = buf.toString('latin1')
      parts.unshift(text)
      const at = (text + tail).lastIndexOf('"subtype":"compact_boundary"')
      if (at !== -1) {
        const all = parts.join('')
        return decode(all.slice(all.indexOf('\n', at) + 1))
      }
      tail = text.slice(0, 64)
    }
    return decode(parts.join(''))
  } finally {
    closeSync(fd)
  }
}
const decode = (latin) => Buffer.from(latin, 'latin1').toString('utf8').split('\n').filter(Boolean)

/** What this context read: lines per file and skills used. */
export function readings(lines, root) {
  const calls = new Map()
  const failed = new Set()
  for (const line of lines) {
    if (!line.includes('"tool_use"') && !line.includes('"is_error":true')) continue
    let content
    try {
      content = JSON.parse(line).message?.content
    } catch (e) {
      if (line === lines[0] || line === lines.at(-1)) continue // cut by the scan window, or still being written
      throw new Error(`transcript line is not JSON: ${e.message}`)
    }
    if (!Array.isArray(content)) continue
    for (const c of content) {
      if (c.type === 'tool_use' && (c.name === 'Read' || c.name === 'Skill')) calls.set(c.id, c)
      if (c.type === 'tool_result' && c.is_error) failed.add(c.tool_use_id)
    }
  }
  const files = new Map()
  const skills = new Set()
  for (const [id, { name, input }] of calls) {
    if (failed.has(id)) continue
    if (name === 'Skill') {
      skills.add(String(input.skill))
      continue
    }
    const key = resolve(root, String(input.file_path))
    const from = Number(input.offset ?? 1) || 1
    const ranges = files.get(key) ?? []
    files.set(key, [...ranges, [from, from + Number(input.limit ?? DEFAULT_READ_LINES) - 1]])
  }
  return { files, skills }
}

/** First line of the file that no Read covered (0 = all read). */
export function firstUnread(file, ranges = []) {
  const total = readFileSync(file, 'utf8').replace(/\n$/, '').split('\n').length
  let next = 1
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) if (from <= next) next = Math.max(next, to + 1)
  return next > total ? 0 : next
}

/** Verdict for one edit: { missing: [text], block }. */
export function judge({ root, file, routes, lines }) {
  const rel = relative(root, isAbsolute(file) ? file : resolve(root, file))
  const hit = rel.startsWith('..') ? [] : routes.filter((r) => r.paths.some((p) => globRe(p).test(rel)))
  if (!hit.length) return { missing: [], block: false }
  const { files, skills } = readings(lines(), root)
  const missing = []
  let block = false
  for (const r of hit) {
    const before = missing.length
    for (const doc of r.read ?? []) {
      const abs = resolve(root, doc)
      if (abs === resolve(root, rel)) continue
      if (!existsSync(abs)) missing.push(`${r.area}: ${doc} does not exist (fix .ai/routes.json)`)
      else {
        const line = firstUnread(abs, files.get(abs))
        if (line) missing.push(`${r.area}: read ${doc}${line > 1 ? ` from line ${line}` : ''}`)
      }
    }
    for (const s of r.skills ?? []) if (!skills.has(s)) missing.push(`${r.area}: use the skill ${s}`)
    if (missing.length > before && (r.enforce ?? 'block') === 'block') block = true
  }
  return { missing, block }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const call = JSON.parse(readFileSync(0, 'utf8'))
    const file = call.tool_input?.file_path ?? call.tool_input?.notebook_path
    const root = process.env.CLAUDE_PROJECT_DIR ?? call.cwd ?? process.cwd()
    const table = join(root, '.ai/routes.json')
    if (!file || !existsSync(table)) process.exit(0)
    const { routes } = JSON.parse(readFileSync(table, 'utf8'))
    const { missing, block } = judge({ root, file, routes, lines: () => contextLines(call.transcript_path) })
    if (missing.length) {
      console.error(`read-router: before editing ${file}, in this context (a compaction drops what was read):\n  ${missing.join('\n  ')}`)
      process.exit(block ? 2 : 0)
    }
  } catch (e) {
    console.error(`read-router: cannot check the required reading: ${e.message}`)
    process.exit(2)
  }
}

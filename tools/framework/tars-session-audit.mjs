// `tars session audit <transcript> <out dir>`: cross-checks a session transcript against the repo, so nothing the owner
// asked or the agent measured lives only in the chat (TARS-BUG-29). Ported from the session_audit of kerr-crawler.
//   owner.md         every message the owner typed, in order, to be read whole
//   unregistered.md  agent answers whose measured numbers are mostly absent from the tracked documents
// It is a reading aid, not a verdict: a number in the repo does not prove the conclusion is there.
import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const NOISE = /^(<system-reminder|<command-|<local-command|Caveat:|<task-notification|\[SYSTEM NOTIFICATION|This session is being continued|<artifact-content)/
const NUMBER = /\b\d{1,3}(?:[.,]\d{1,3})+%?|\b\d{1,3}[,.]\d+%|\b\d+%/g
const MIN_ANSWER = 300
const fold = (s) => s.replace(/(?<=\d)[.,](?=\d)|%/g, '')

function textOf(entry) {
  const content = entry.message?.content
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content.filter((c) => c.type === 'text').map((c) => c.text).join(' ').trim()
}

/** Text of the tracked documents of the repo (any .md), with the numbers folded: 1.234 and 1,234 are the same. */
function registered(root) {
  const r = spawnSync('git', ['ls-files', '-z', '*.md'], { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ls-files did not run: ${r.stderr}`)
  const files = r.stdout.split('\0').filter((f) => f && existsSync(join(root, f)))
  return new Set(files.flatMap((f) => fold(readFileSync(join(root, f), 'utf8')).match(/\d+/g) ?? []))
}

export async function sessionAudit({ root, transcript, out }) {
  const known = registered(root)
  const owner = []
  const answers = []
  const seen = new Set()
  let broken = 0
  for await (const line of createInterface({ input: createReadStream(transcript), crlfDelay: Infinity })) {
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"')) continue
    let entry
    try {
      entry = JSON.parse(line)
    } catch (e) {
      broken++
      continue
    }
    const text = textOf(entry)
    const when = String(entry.timestamp ?? '').slice(0, 16)
    if (entry.type === 'user' && entry.toolUseResult === undefined && !entry.isMeta && !entry.isSidechain) {
      if (text && !NOISE.test(text)) owner.push(`### ${when}\n${text}\n`)
    } else if (entry.type === 'assistant' && text.length >= MIN_ANSWER && !seen.has(text.slice(0, 200))) {
      seen.add(text.slice(0, 200))
      const numbers = [...new Set((text.match(NUMBER) ?? []).map(fold))]
      const missing = numbers.filter((n) => !known.has(n))
      if (numbers.length >= 2 && missing.length / numbers.length >= 0.6) answers.push(`### ${when} · ${missing.length}/${numbers.length} numbers not in the repo: ${missing.slice(0, 12).join(', ')}\n${text}\n`)
    }
  }
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'owner.md'), owner.join('\n'))
  writeFileSync(join(out, 'unregistered.md'), answers.join('\n'))
  return { owner: owner.length, answers: answers.length, broken }
}

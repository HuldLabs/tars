#!/usr/bin/env node
// gate api-contract: the API contract is versioned and only changes on purpose. Two judgments:
//
//  1. DRIFT: run `command` (prints the current OpenAPI JSON) and compare with `snapshot`. A generated
//     contract different from the committed one is an unreviewed change: fail and ask to regenerate.
//  2. BREAKING: between the snapshot at HEAD and the STAGED one, a removed route/method, a removed
//     required response field or a changed field type passes only with a `Breaking: <reason>`
//     trailer in the commit message file (`$1`); first version of it: nothing to compare.
//
// Parameters: `snapshot` (versioned OpenAPI JSON path, relative to TARS_PROJECT) and `command`.
// Fail closed: missing parameters, unreadable generation or snapshot -> loud failure, never a skip.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const project = process.env.TARS_PROJECT ?? process.cwd()
const { snapshot, command } = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const VERBS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])

/** Fail loud, naming what was missing; never a silent skip. */
const die = (msg) => (console.error(`gate api-contract: ${msg}`), process.exit(1))

/** Key order and whitespace never count: both sides are re-serialized sorted. */
const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v
const stable = (doc) => JSON.stringify(sorted(doc))
const parse = (text, source) => {
  try {
    return JSON.parse(text)
  } catch (e) {
    return die(`cannot parse ${source} as JSON: ${e.message}`)
  }
}

/** Read the staged snapshot; unreadable is a loud failure, never a silent pass. */
const readSnapshot = () => {
  try {
    return readFileSync(join(project, snapshot), 'utf8')
  } catch (e) {
    return die(`cannot read the snapshot ${snapshot}: ${e.message}`)
  }
}

if (!snapshot || !command) die('params `snapshot` and `command` are required (TARS_GATE_PARAMS).')
const generated = spawnSync(command, { cwd: project, shell: true, encoding: 'utf8' })
if (generated.status !== 0) die(`\`${command}\` failed (exit ${generated.status}):\n${generated.stderr}`)
const stagedText = readSnapshot()
const generatedDoc = parse(generated.stdout, `the output of \`${command}\``)
if (stable(generatedDoc) !== stable(parse(stagedText, snapshot))) {
  die(
    `the generated contract differs from the snapshot ${snapshot}:\n` +
      `  regenerate it (${command} > ${snapshot}) and stage the result.\n` +
      '  If the change is breaking, the commit message needs a trailer `Breaking: <reason>`.',
  )
}

const head = spawnSync('git', ['show', `HEAD:${snapshot}`], { cwd: project, encoding: 'utf8' })
if (head.status !== 0) process.exit(0) // first version of the snapshot: only drift was judged

/** `"get /route" -> operation` for every operation of an OpenAPI document. */
const operations = (doc) =>
  new Map(
    Object.entries(doc?.paths ?? {}).flatMap(([route, item]) =>
      Object.entries(item ?? {})
        .filter(([verb]) => VERBS.has(verb.toLowerCase()))
        .map(([verb, op]) => [`${verb.toLowerCase()} ${route}`, op]),
    ),
  )

/** `{status -> {required field -> type}}` of each JSON-object response body. */
const requiredByStatus = (op) =>
  new Map(
    Object.entries(op?.responses ?? {})
      .map(([status, r]) => [status, r?.content?.['application/json']?.schema])
      .filter(([, s]) => s?.type === 'object')
      .map(([status, s]) => [status, new Map((s.required ?? []).map((n) => [n, s.properties?.[n]?.type ?? '*']))]),
  )

// One finding per break: what the new contract no longer guarantees to its consumers.
const after = operations(parse(stagedText, snapshot))
const breaks = [...operations(parse(head.stdout, `HEAD:${snapshot}`))].flatMap(([key, oldOp]) => {
  const newOp = after.get(key)
  if (!newOp) return [`route/method removed: ${key.toUpperCase()}`]
  return [...requiredByStatus(oldOp)].flatMap(([status, fields]) =>
    [...fields].flatMap(([name, type]) => {
      const then = requiredByStatus(newOp).get(status)?.get(name)
      const where = `${key.toUpperCase()} ${status}.${name}`
      if (then === undefined) return [`required response field removed: ${where}`]
      return then === type ? [] : [`response field type changed: ${where} ${type} -> ${then}`]
    }),
  )
})

const message = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : ''
if (breaks.length && !/^Breaking:\s*\S+/m.test(message)) {
  console.error('gate api-contract: breaking change without the `Breaking: <reason>` trailer:')
  for (const b of breaks) console.error(`  ${b}`)
  console.error('  Add a line `Breaking: <reason>` to the commit message, or revert the change.')
  process.exit(1)
}

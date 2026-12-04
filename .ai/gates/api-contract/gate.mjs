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

/** The snapshot as the commit will have it (the index, not the working tree); unreadable is a loud failure. */
const readSnapshot = () => {
  const r = spawnSync('git', ['show', `:./${snapshot}`], { cwd: project, encoding: 'utf8' })
  return r.status === 0 ? r.stdout : die(`cannot read the staged snapshot ${snapshot}: ${r.stderr}`)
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

// 3. ROUTE STYLE (api-standards R2/R4): the path names resources; the HTTP method is the action. An action
// that is not create/read/update/delete is a custom method on the LAST segment (`/orders/{id}:cancel`,
// Google AIP-136); a verb as a path segment (`/sign-in`, `/two-factor/enable`) is the RPC style the
// ecosystem left. `route_style`: "warn" (default, prints and passes) or "block"; `route_exempt`: path
// prefixes outside the rule (protocol endpoints such as `/.well-known`, `/oauth2`).
const ACTION_WORDS = new Set(('login logout signin signout signup register enable disable approve reject cancel ' +
  'create delete remove update edit get list fetch set reset change send verify revoke check unlock lock confirm ' +
  'activate deactivate invite accept refresh sync run start stop').split(' '))
const { route_style: routeStyle = 'warn', route_exempt: exempt = [] } = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
if (!['warn', 'block'].includes(routeStyle)) die(`route_style must be "warn" or "block", got ${JSON.stringify(routeStyle)}`)
const styleFindings = Object.keys(generatedDoc?.paths ?? {})
  .filter((route) => !exempt.some((prefix) => route.startsWith(prefix)))
  .flatMap((route) =>
    route.split('/').filter(Boolean).flatMap((segment, i, all) => {
      if (segment.startsWith('{')) return []
      const [name, custom] = segment.split(':')
      if (custom !== undefined && i !== all.length - 1) return [`${route}: custom method \`:${custom}\` only on the last segment`]
      const parts = name.toLowerCase().split(/[-_]/) // `sign-in` -> signin, `enable-2fa` -> enable
      return ACTION_WORDS.has(parts.join('')) || ACTION_WORDS.has(parts[0]) ? [`${route}: verb \`${name}\` in the path; use a resource + HTTP method, or \`:${name}\` on the resource (AIP-136)`] : []
    }),
  )
if (styleFindings.length) {
  const tag = routeStyle === 'block' ? 'route style violates api-standards R2/R4' : 'warning: route style (api-standards R2/R4)'
  console.error(`gate api-contract: ${tag}:`)
  for (const f of styleFindings) console.error(`  ${f}`)
  if (routeStyle === 'block') process.exit(1)
}

const head = spawnSync('git', ['show', `HEAD:./${snapshot}`], { cwd: project, encoding: 'utf8' })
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

// OpenAPI 3.1 allows `type` as a list (["array","null"]): compare a sorted key, never the array by reference.
const typeKey = (t) => (Array.isArray(t) ? [...t].sort().join(",") : t)
/** `{status -> {required field -> type}}` of each JSON-object response body. */
const deref = (doc, s) => (s?.$ref ? deref(doc, s.$ref.slice(2).split('/').reduce((v, k) => v?.[k.replaceAll('~1', '/').replaceAll('~0', '~')], doc)) : s)
const requiredByStatus = (doc, op) =>
  new Map(
    Object.entries(op?.responses ?? {})
      .map(([status, r]) => [status, deref(doc, deref(doc, r)?.content?.['application/json']?.schema)])
      .filter(([, s]) => s?.type === 'object')
      .map(([status, s]) => [status, new Map((s.required ?? []).map((n) => [n, typeKey(deref(doc, s.properties?.[n])?.type ?? '*')]))]),
  )

// One finding per break: what the new contract no longer guarantees to its consumers.
const newDoc = parse(stagedText, snapshot)
const oldDoc = parse(head.stdout, `HEAD:${snapshot}`)
const after = operations(newDoc)
const breaks = [...operations(oldDoc)].flatMap(([key, oldOp]) => {
  const newOp = after.get(key)
  if (!newOp) return [`route/method removed: ${key.toUpperCase()}`]
  return [...requiredByStatus(oldDoc, oldOp)].flatMap(([status, fields]) =>
    [...fields].flatMap(([name, type]) => {
      const then = requiredByStatus(newDoc, newOp).get(status)?.get(name)
      const where = `${key.toUpperCase()} ${status}.${name}`
      if (then === undefined) return [`required response field removed: ${where}`]
      return then === type ? [] : [`response field type changed: ${where} ${type} -> ${then}`]
    }),
  )
})

// The trailer lives in the commit message, which exists only from the commit-msg hook on. Without the message file
// (wired in pre-commit), a break can never be declared: fail naming the wiring, never ask for a trailer it cannot read.
if (breaks.length && !process.argv[2]) {
  console.error('gate api-contract: breaking change found, but the gate got no commit message to read `Breaking:` from:')
  for (const b of breaks) console.error(`  ${b}`)
  console.error('  Wire api-contract in the commit-msg hook (`commit-msg = [..., "api-contract"]` in .ai/tars.toml).')
  process.exit(1)
}
const message = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : ''
if (breaks.length && !/^Breaking:\s*\S+/m.test(message)) {
  console.error('gate api-contract: breaking change without the `Breaking: <reason>` trailer:')
  for (const b of breaks) console.error(`  ${b}`)
  console.error('  Add a line `Breaking: <reason>` to the commit message, or revert the change.')
  process.exit(1)
}

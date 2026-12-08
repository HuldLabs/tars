#!/usr/bin/env node
// gate api-contract: check the versioned OpenAPI snapshot for drift, route style, verbs and
// permissions, and require an explicit commit trailer for breaking changes.
//
//  1. DRIFT: run `command` (prints the current OpenAPI JSON) and compare with `snapshot`. A generated
//     contract different from the committed one is an unreviewed change: fail and ask to regenerate.
//  2. BREAKING: between the snapshot at HEAD and the STAGED one, a removed route/method, a removed
//     required response field or a changed field type passes only with a `Breaking: <reason>`
//     trailer in the commit message file (`$1`); the first snapshot has no prior contract to compare.
//
// Parameters and proof mode are documented in the adjacent GATE.md.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aplicarBase, hashTrecho } from '../lib-baseline.mjs'
import { stagedPaths } from '../lib-staged.mjs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const {
  snapshot, command, route_style: routeStyle = 'warn', route_exempt: exempt = [], own_verbs: ownVerbs = [],
} = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])
const STANDARD_METHODS = new Map([
  ['get', ['GET']], ['list', ['GET']], ['create', ['POST']], ['update', ['PATCH', 'PUT']], ['delete', ['DELETE']],
])
const VERB_PATTERN = /^[a-z][A-Za-z]*$/
const PERMISSION_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][A-Za-z]*$/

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

/** Require a tracked snapshot even in proof mode, which reads the working copy. */
const readSnapshot = (isProof) => {
  const indexed = spawnSync('git', ['show', `:./${snapshot}`], { cwd: project, encoding: 'utf8' })
  if (indexed.status !== 0) die(`cannot read the staged snapshot ${snapshot}: ${indexed.stderr}`)
  if (!isProof) return indexed.stdout
  try {
    return readFileSync(join(project, snapshot), 'utf8')
  } catch (error) {
    return die(`cannot read the working snapshot ${snapshot}: ${error.message}`)
  }
}

/** `"get /route" -> operation` for every operation of an OpenAPI document. */
const operations = (doc) =>
  new Map(
    Object.entries(doc?.paths ?? {}).flatMap(([route, item]) =>
      Object.entries(item ?? {})
        .filter(([method]) => HTTP_METHODS.has(method.toLowerCase()))
        .map(([method, operation]) => [`${method.toLowerCase()} ${route}`, operation]),
    ),
  )

/** Use the permission suffix as the declared action, as specified by R10–R12. */
function checkPermission(method, route, permission) {
  if (permission === undefined || permission === null || permission === '') {
    return ['R12', 'missing-permission', 'declare the operation permission in `x-permission` as `<product>.<resource>.<verb>`.']
  }
  if (typeof permission !== 'string' || !PERMISSION_PATTERN.test(permission)) {
    return ['R12', 'permission-format', 'set `x-permission` to a string in the form `<product>.<resource>.<verb>` with valid characters.']
  }
  const verb = permission.split('.').at(-1)
  const methods = STANDARD_METHODS.get(verb)
  if (methods) {
    if (methods.includes(method)) return null
    return ['R10', 'standard-method', `use ${methods.join(' or ')} for \`${verb}\`, or use the standard verb for the operation.`]
  }
  if (verb !== 'undelete' && !ownVerbs.includes(verb)) {
    return ['R11', 'undeclared-verb', `use a standard verb, or declare \`${verb}\` in \`own_verbs\` if the action has a different risk or owner and no standard verb fits.`]
  }
  const [resource, action, extraAction] = route.slice(route.lastIndexOf('/') + 1).split(':')
  if (method !== 'POST' || !resource || action !== verb || extraAction !== undefined) {
    return [verb === 'undelete' ? 'R10' : 'R11', 'action-route', `use POST \`/resource/{id}:${verb}\` with the exact verb on the final segment.`]
  }
  return null
}

/** Anchor debt to an operation and its violation across changes to JSON formatting or route order. */
function collectPermissionFindings(contractOperations) {
  const findings = new Map()
  for (const [operationKey, operation] of contractOperations) {
    const boundary = operationKey.indexOf(' ')
    const method = operationKey.slice(0, boundary).toUpperCase()
    const route = operationKey.slice(boundary + 1)
    const finding = checkPermission(method, route, operation?.['x-permission'])
    if (!finding) continue
    const [rule, reason, fix] = finding
    const key = `${snapshot}#${method} ${route} [${rule} ${reason}]`
    const snippet = stable(operation)
    findings.set(key, { snippet, message: `${method} ${route} [${rule}]: ${fix}` })
  }
  return findings
}

if (!snapshot || !command) die('params `snapshot` and `command` are required (TARS_GATE_PARAMS).')
if (!Array.isArray(ownVerbs) || ownVerbs.some((verb) => typeof verb !== 'string' || !VERB_PATTERN.test(verb))) {
  die('R11: own_verbs must be an array of verb names, for example ["approveChange"].')
}
if (!['warn', 'block'].includes(routeStyle)) die(`route_style must be "warn" or "block", got ${JSON.stringify(routeStyle)}`)

const staged = stagedPaths(project)
if (staged === null) die('cannot list staged paths; run the gate in a Git repository.')
const collecting = process.argv.includes('--findings')
const isProof = collecting || staged.length === 0
if (isProof) console.error('gate api-contract: judging the tracked snapshot in the working tree (proof mode).')
const newDoc = parse(readSnapshot(isProof), snapshot)
const generated = spawnSync(command, { cwd: project, shell: true, encoding: 'utf8' })
if (generated.status !== 0) die(`\`${command}\` failed (exit ${generated.status}):\n${generated.stderr}`)
const generatedDoc = parse(generated.stdout, `the output of \`${command}\``)
if (stable(generatedDoc) !== stable(newDoc)) {
  die(
    `the generated contract differs from the snapshot ${snapshot}:\n` +
      `  regenerate it (${command} > ${snapshot}) and stage the result.\n` +
      '  If the change is breaking, the commit message needs a trailer `Breaking: <reason>`.',
  )
}

const after = operations(newDoc)
const permissionFindings = collectPermissionFindings(after)
if (collecting) {
  const records = [...permissionFindings].map(([key, { snippet }]) =>
    JSON.stringify({ key, file: snapshot, hash: hashTrecho(snippet) }) + '\n')
  // The baseline runner reads a pipe. Flush it before exiting, even for a large contract.
  if (records.length) await new Promise((resolve) => process.stdout.write(records.join(''), resolve))
  process.exit(0)
}

// 3. ROUTE STYLE (api-standards R2/R4): the path names resources; the HTTP method is the action. An action
// that is not create/read/update/delete is a custom method on the LAST segment (`/orders/{id}:cancel`,
// Google AIP-136); a verb as a path segment (`/sign-in`, `/two-factor/enable`) is the RPC style the
// ecosystem left. `route_style`: "warn" (default, prints and passes) or "block"; `route_exempt`: path
// prefixes outside the rule (protocol endpoints such as `/.well-known`, `/oauth2`).
const ACTION_WORDS = new Set(('login logout signin signout signup register enable disable approve reject cancel ' +
  'create delete remove update edit get list fetch set reset change send verify revoke check unlock lock confirm ' +
  'activate deactivate invite accept refresh sync run start stop').split(' '))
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
}

const { novos: newFindings, isentos: adoptedFindings } = aplicarBase([...permissionFindings.keys()], {
  project,
  gate: process.env.TARS_GATE ?? 'api-contract',
  trechoDe: (key) => permissionFindings.get(key).snippet,
})
if (adoptedFindings.length) {
  console.error(`gate api-contract: ${adoptedFindings.length} permission or verb finding(s) adopted in the baseline.`)
}
if (newFindings.length) {
  console.error('gate api-contract: permissions and verbs violate api-standards:')
  for (const key of newFindings) console.error(`  ${permissionFindings.get(key).message}`)
}
if (newFindings.length || (routeStyle === 'block' && styleFindings.length)) process.exit(1)
if (isProof) process.exit(0)

const head = spawnSync('git', ['show', `HEAD:./${snapshot}`], { cwd: project, encoding: 'utf8' })
if (head.status !== 0) process.exit(0)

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
const oldDoc = parse(head.stdout, `HEAD:${snapshot}`)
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

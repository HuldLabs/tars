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
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { aplicarBase, hashTrecho } from '../lib-baseline.mjs'
import { stagedPaths } from '../lib-staged.mjs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const {
  snapshot, command, route_style: routeStyle = 'warn', route_exempt: exempt = [], own_verbs: ownVerbs = [],
} = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])
const PATH_ITEM_METADATA_TYPES = new Map([
  ['summary', 'string'], ['description', 'string'], ['servers', 'array'], ['parameters', 'array'],
])
const STANDARD_METHODS = new Map([
  ['get', ['GET']], ['list', ['GET']], ['create', ['POST']], ['update', ['PATCH', 'PUT']], ['delete', ['DELETE']],
])
const VERB_PATTERN = /^[a-z][A-Za-z]*$/
const PERMISSION_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][A-Za-z]*$/

/** Fail loud, naming what was missing; never a silent skip. */
let collectInvalid = false
const die = (msg) => {
  if (collectInvalid) throw new Error(msg)
  console.error(`gate api-contract: ${msg}`)
  process.exit(1)
}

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
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const hasText = (value) => typeof value === 'string' && value.trim().length > 0
const subprocessDiagnostic = ({ error, stderr, signal, status }) =>
  [error?.message ?? (signal ? `signal ${signal}` : `exit ${status}`), stderr?.trim()].filter(Boolean).join('\n')

/** Require a tracked snapshot even in proof mode, which reads the working copy. */
const readSnapshot = (isProof) => {
  const indexed = spawnSync('git', ['show', `:./${snapshot}`], { cwd: project, encoding: 'utf8' })
  if (indexed.error || indexed.status !== 0) die(`cannot read the staged snapshot ${snapshot}: ${subprocessDiagnostic(indexed)}`)
  if (!isProof) return indexed.stdout
  try {
    return readFileSync(join(project, snapshot), 'utf8')
  } catch (error) {
    return die(`cannot read the working snapshot ${snapshot}: ${error.message}`)
  }
}

/** Resolve a fragment JSON Pointer within the bundled snapshot (OpenAPI 3.1 §4.8.9). */
function resolvePathItemReference(doc, reference, location) {
  if (typeof reference !== 'string' || !reference.startsWith('#/')) {
    die(`${location}: Path Item $ref must be a local JSON pointer, got ${JSON.stringify(reference)}`)
  }
  let pointer
  try {
    pointer = decodeURIComponent(reference.slice(2))
  } catch (error) {
    die(`${location}: invalid Path Item $ref ${reference}: ${error.message}`)
  }
  let target = doc
  for (const encodedToken of pointer.split('/')) {
    const token = encodedToken.replaceAll('~1', '/').replaceAll('~0', '~')
    if (/~(?![01])/.test(encodedToken) || target == null || !Object.hasOwn(target, token)) {
      die(`${location}: cannot resolve Path Item $ref ${reference}`)
    }
    target = target[token]
  }
  if (!isObject(target)) die(`${location}: Path Item $ref ${reference} must resolve to an object`)
  return target
}

/**
 * Walk local Path Items before classifying operations. OpenAPI 3.1 §4.8.9 leaves
 * overlapping fields undefined, so reject them before making a permission decision.
 */
function collectPathOperations(doc, route, item, source, operations) {
  const location = `${source}: Path Item ${route}`
  const visited = new Set()
  const declaredFields = new Set()
  let current = item
  while (true) {
    if (!isObject(current)) die(`${location} must be an object`)
    visited.add(current)
    for (const [field, value] of Object.entries(current)) {
      if (field === '$ref' || field.startsWith('x-')) continue
      if (declaredFields.has(field)) die(`${location}: ${field} is declared more than once across the $ref chain`)
      declaredFields.add(field)
      const method = validatePathItemField(field, value, { source, route, location })
      if (method) operations.set(`${method} ${route}`, { method, route, operation: value })
    }
    if (!Object.hasOwn(current, '$ref')) return
    const target = resolvePathItemReference(doc, current.$ref, location)
    if (visited.has(target)) die(`${location}: circular Path Item $ref ${current.$ref}`)
    current = target
  }
}

/** Return the HTTP method for operation fields and validate the Path Item field types from OpenAPI §4.8.9. */
function validatePathItemField(field, value, { source, route, location }) {
  if (HTTP_METHODS.has(field)) {
    const method = field.toUpperCase()
    if (!isObject(value)) die(`${source}: ${method} ${route} must be an operation object`)
    return method
  }
  const expectedType = PATH_ITEM_METADATA_TYPES.get(field)
  if (!expectedType) die(`${location} has unknown field ${field}`)
  const actualType = Array.isArray(value) ? 'array' : typeof value
  if (actualType !== expectedType) die(`${location}: ${field} must be a ${expectedType}`)
  return null
}

/**
 * Validate the HTTP route surface required by C1 in .ai/governance/api-standards.md.
 * OpenAPI 3.1 §3.1 permits a components or webhooks document without paths. C2 owns full schema lint.
 */
function readOperations(doc, source) {
  if (!isObject(doc) || typeof doc.openapi !== 'string' || !/^3\.[01]\.\d+$/.test(doc.openapi)) {
    die(`${source}: openapi must declare a supported version (3.0.x or 3.1.x)`)
  }
  if (!isObject(doc.info) || !hasText(doc.info.title) || !hasText(doc.info.version)) {
    die(`${source}: info must declare a title and version`)
  }
  const operations = new Map()
  if (doc.paths === undefined && doc.openapi.startsWith('3.1.') &&
      (isObject(doc.components) || isObject(doc.webhooks))) return operations
  if (!isObject(doc.paths)) die(`${source}: paths must be an object (OpenAPI 3.1 can instead declare components or webhooks)`)

  for (const [route, item] of Object.entries(doc.paths)) {
    if (route.startsWith('x-')) continue
    if (!route.startsWith('/') || /\s/.test(route)) die(`${source}: invalid path ${JSON.stringify(route)} in paths`)
    collectPathOperations(doc, route, item, source, operations)
  }
  return operations
}

/** R8 in .ai/governance/api-standards.md exempts protocol routing rules. C1 and C3 still apply. */
function isProtocolRoute(route) {
  return exempt.some((prefix) => prefix.endsWith('/')
    ? route.startsWith(prefix)
    : route === prefix || route.startsWith(`${prefix}/`))
}

/** R10 in .ai/governance/api-standards.md permits the undelete subresource alongside R2's custom method form. */
function isUndeleteSubresource(route) {
  return route.endsWith('/undelete') && route.lastIndexOf('/') > 0
}

/** Standard permissions describe the HTTP action or the explicit action in the route (R10). */
function checkStandardVerb(method, route, verb, methods) {
  const action = route.match(/:([^/:]*)(?=\/|$)/)?.[1]
  const routeVerb = isUndeleteSubresource(route) ? 'undelete' : action
  if (routeVerb !== undefined) {
    return ['R10', 'action-permission', `the explicit action \`${routeVerb}\` requires its own matching permission; \`${verb}\` is a standard HTTP action.`]
  }
  if (!methods.includes(method)) {
    return ['R10', 'standard-method', `use ${methods.join(' or ')} for \`${verb}\`, or use the standard verb for the operation.`]
  }
  return null
}

/**
 * Match a custom action to its permission and require the R11 reason on that operation.
 * The Kerr report in CHANGELOG.md (dev.32) identifies `manage` as bundled CRUD.
 * Review still judges whether the stated risk or owner is distinct and CRUD cannot express the action.
 */
function checkCustomVerb(method, route, verb, justification) {
  const isUndelete = verb === 'undelete'
  if (!isUndelete && !ownVerbs.includes(verb)) {
    return ['R11', 'undeclared-verb', `use a standard verb, or declare \`${verb}\` in \`own_verbs\` if the action has a different risk or owner and no standard verb fits.`]
  }
  if (verb.toLowerCase() === 'manage') {
    return ['R11', 'generic-verb', 'split `manage` into the individual actions and their permissions.']
  }
  const actionRoute = new RegExp(`^[^:]+:${verb}$`).test(route.slice(route.lastIndexOf('/') + 1))
  if (method !== 'POST' || !(actionRoute || (isUndelete && isUndeleteSubresource(route)))) {
    const alternative = isUndelete ? ' or POST `/resource/{id}/undelete`' : ''
    return [isUndelete ? 'R10' : 'R11', 'action-route', `use POST \`/resource/{id}:${verb}\`${alternative}.`]
  }
  if (!isUndelete && !(isObject(justification) && (hasText(justification.risk) || hasText(justification.owner)))) {
    return ['R11', 'missing-justification', 'declare the different risk or owner in the operation’s `x-permission-justification` object.']
  }
  return null
}

/** Use the permission suffix as the declared action, as specified by R10–R12. */
function checkPermission(method, route, operation) {
  const permission = operation['x-permission']
  if (permission === undefined || permission === null || permission === '') {
    return ['R12', 'missing-permission', 'declare the operation permission in `x-permission` as `<product>.<resource>.<verb>`.']
  }
  if (typeof permission !== 'string' || !PERMISSION_PATTERN.test(permission)) {
    return ['R12', 'permission-format', 'set `x-permission` to a string in the form `<product>.<resource>.<verb>` with valid characters.']
  }
  const verb = permission.split('.').at(-1)
  const methods = STANDARD_METHODS.get(verb)
  return methods
    ? checkStandardVerb(method, route, verb, methods)
    : checkCustomVerb(method, route, verb, operation['x-permission-justification'])
}

/** Anchor debt to an operation and its violation across changes to JSON formatting or route order. */
function collectPermissionFindings(contractOperations) {
  const findings = new Map()
  for (const { method, route, operation } of contractOperations.values()) {
    if (isProtocolRoute(route)) continue
    const finding = checkPermission(method, route, operation)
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
if (!Array.isArray(exempt) || exempt.some((prefix) => typeof prefix !== 'string' || !/^\/[^/\s]\S*$/.test(prefix))) {
  die('R8: route_exempt must be an array of non-root path prefixes.')
}

const staged = stagedPaths(project)
if (staged === null) die('cannot list staged paths; run the gate in a Git repository.')
const collecting = process.argv.includes('--findings')
const isProof = collecting || staged.length === 0
if (isProof) console.error('gate api-contract: judging the tracked snapshot in the working tree (proof mode).')
const newDoc = parse(readSnapshot(isProof), snapshot)
const generated = spawnSync(command, { cwd: project, shell: true, encoding: 'utf8' })
if (generated.error || generated.status !== 0) die(`\`${command}\` failed: ${subprocessDiagnostic(generated)}`)
const generatedDoc = parse(generated.stdout, `the output of \`${command}\``)
if (stable(generatedDoc) !== stable(newDoc)) {
  die(
    `the generated contract differs from the snapshot ${snapshot}:\n` +
      `  regenerate it (${command} > ${snapshot}) and stage the result.\n` +
      '  If the change is breaking, the commit message needs a trailer `Breaking: <reason>`.',
  )
}

const after = readOperations(newDoc, snapshot)
const permissionFindings = collectPermissionFindings(after)
if (collecting) {
  const records = [...permissionFindings].map(([key, { snippet }]) =>
    JSON.stringify({ key, file: snapshot, hash: hashTrecho(snippet) }) + '\n')
  // The baseline runner reads a pipe. Finish writing on Node and on the compiled Bun runtime before exiting.
  if (records.length) writeFileSync(1, records.join(''))
  process.exit(0)
}

// 3. ROUTE STYLE (api-standards R2/R4): the path names resources; the HTTP method is the action. An action
// that is not create/read/update/delete is a custom method on the LAST segment (`/orders/{id}:cancel`,
// Google AIP-136); a verb as a path segment (`/sign-in`, `/two-factor/enable`) is the RPC style the
// ecosystem left. `route_style`: "warn" (default, prints and passes) or "block"; `route_exempt`: path
// prefixes outside the rule (protocol endpoints such as `/.well-known`, `/oauth2`).
const ACTION_WORDS = new Set(('login logout signin signout signup register enable disable approve reject cancel ' +
  'create delete remove update edit get list fetch set reset change send verify revoke check unlock lock confirm ' +
  'activate deactivate invite accept refresh sync run start stop undelete').split(' '))
const styleFindings = Object.keys(newDoc.paths ?? {})
  .filter((route) => route.startsWith('/') && !isProtocolRoute(route))
  .flatMap((route) =>
    route.split('/').filter(Boolean).flatMap((segment, i, all) => {
      const [name, custom] = segment.split(':')
      if (custom !== undefined && i !== all.length - 1) return [`${route}: custom method \`:${custom}\` only on the last segment`]
      if (segment.startsWith('{') || (i === all.length - 1 && isUndeleteSubresource(route))) return []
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
  indexed: !isProof,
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
// Transition for a legacy snapshot: HEAD may hold a contract the strict validation now refuses. It cannot be
// compared, so the commit that replaces it is a declared break (needs `Breaking:`) instead of being blocked
// by the very validation it must pass.
let oldDoc
let oldOperations
collectInvalid = true
try {
  oldDoc = parse(head.stdout, `HEAD:${snapshot}`)
  oldOperations = readOperations(oldDoc, `HEAD:${snapshot}`)
} catch (error) {
  console.error(`gate api-contract: the snapshot at HEAD is invalid under the current rules: ${error.message}`)
}
collectInvalid = false
const breaks = oldOperations === undefined
  ? ['the snapshot at HEAD is invalid and cannot be compared; replacing it is a declared break']
  : [...oldOperations].flatMap(([key, { operation: oldOp }]) => {
  const newOp = after.get(key)?.operation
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

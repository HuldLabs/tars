#!/usr/bin/env node
// `tars verify <arquivo>` — the CLAIMS of a delivery block become DATA and each one is
// RE-EXECUTED against the tree (fabber `ai-layer-benchmark.md:250-270`, item 11 of
// the Tars report). `doctor` enforces the doctrine; `verify` enforces the DELIVERY.
//
// WHY IT EXISTS: "ran without error" is not evidence of convergence (fabber
// `architectural-premises.md:75-115`, INV-IAC-1). A claim is only VERIFIED when a
// THIRD PARTY runs the `verify` and the output matches the `expect` — output not run in this session
// never counts. A `verify` that does not match (or is missing) is PHANTOM: the claim has no proof.
//
// FORMAT (one claim per line of the delivery block):
//   claim: o adapter sobe no host do MCP | verify: node x.mjs | expect: [DERIVED] rc=0
//   - `claim:`  what is asserted to be true (free text)
//   - `verify:` the command that a THIRD PARTY runs (shell)
//   - `expect:` literal output the command must produce (substring), or `/regex/`
//   - tag       `[VERIFIED]` | `[DERIVED]` | `[ASSUMED]` | `[UNKNOWN]`, on the `claim:` or the
//               `expect:`. Missing = [UNKNOWN] (the weakest: never trusted by omission)
//
// REJECTS (exit != 0):
//   PHANTOM  — the `verify` ran and did not match the `expect`, or the field is missing
//   UNKNOWN  — claim without tag (missing = UNKNOWN) blocks unconditionally
//   ASSUMED  — more than 3 [ASSUMED] claims in the block (fabber cap)
//   NEGATIVO — "fixed/tested" claim without a NEGATIVE proof (a `verify` that
//              SHOULD fail and fails; see §negativo). The case that "just passes" does not distinguish
//              who converged from who never tested the right target.
//
// Usage:
//   node <tars>/tools/framework/tars-verify.mjs <arquivo> [--cwd <dir>] [--json]
//   <arquivo> = `-` reads the block from standard input.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const HERE = dirname(fileURLToPath(import.meta.url))

/** The four confidence tags (fabber): the weakest is the DEFAULT. */
export const TAGS = ['VERIFIED', 'DERIVED', 'ASSUMED', 'UNKNOWN']
/** Cap of [ASSUMED] per block: above that the delivery self-blocks. */
export const MAX_ASSUMED = 3
/** Claim whose text matches this promises a fix/test — requires a NEGATIVE proof. */
const CLAIM_FORTE = /\b(corrig\w*|fixed|conserta\w*|testad\w*|tested|validado|validated)\b/i
/** Negative proof command: `verify-negativo:` marker or `verify:` that MUST fail. */
const NEGATIVO_RE = /\b(?:falha|falhar|fail|fails|deve falhar|expect[- ]fail)\b/i

/**
 * Extracts the claims from the text. Accepts the `|` pair (fabber format) and the `||` pair.
 * Missing fields come in as null — the judge (classify) decides, not the parser.
 */
export function parseClaims(text) {
  const out = []
  const linhas = text.split(/\r?\n/)
  let atual = null
  let dentro = false
  for (const linha of linhas) {
    const i = linha.search(/claim\s*:/i)
    if (i !== -1) {
      if (atual) out.push(fecha(atual))
      dentro = true
      atual = { campos: {} }
      // The whole line (from the `claim:`) carries the fields, several per `|`.
      atual = absorve(atual, linha.slice(i))
      continue
    }
    if (!dentro) continue
    if (linha.trim() === '') continue
    if (/^\s*(verify|expect|tag)\s*:/i.test(linha) || linha.includes('|')) {
      const j = linha.indexOf('|')
      atual = absorve(atual, j === -1 ? linha : linha.slice(j + 1))
      continue
    }
    break // line outside the format = end of the block
  }
  if (atual) out.push(fecha(atual))
  return out
}

/** Absorbs `| field: value` (several per line) into the accumulator; returns the accumulator. */
function absorve(acc, trecho) {
  for (const parte of String(trecho).split('|')) {
    const m = parte.match(/\s*(claim|verify|expect|tag|verify-negativo)\s*:\s*(.*)$/i)
    if (!m) continue
    const campo = m[1].toLowerCase()
    // `claim:` only opens; a new `claim:` in the middle of the same line is ignored here.
    if (campo === 'claim' && acc.campos.claim !== undefined) continue
    acc.campos[campo] = m[2].trim()
  }
  return acc
}

/** Normalizes the tag: explicit > embedded in claim/expect > UNKNOWN (weak default). */
function fecha(acc) {
  const c = acc.campos
  const fonte = `${c.claim ?? ''} ${c.expect ?? ''}`
  const m = fonte.match(/\[(VERIFIED|DERIVED|ASSUMED|UNKNOWN)\]/i)
  const tag = (c.tag || m?.[1] || 'UNKNOWN').toUpperCase()
  const limpa = (s) => (s ?? '').replace(/\[(VERIFIED|DERIVED|ASSUMED|UNKNOWN)\]\s*/i, '').trim()
  const forte = CLAIM_FORTE.test(limpa(c.claim))
  return {
    claim: limpa(c.claim),
    verify: (c.verify ?? '').trim() || null,
    // `expect:` present and empty is VALID (only exit 0 matters): keeps '' so it does not
    // become "no expect". Truly missing stays null.
    expect: c.expect === undefined ? null : limpa(c.expect),
    tag: TAGS.includes(tag) ? tag : 'UNKNOWN',
    // Fix/test claim requires a negative proof: `verify-negativo:` marker (the
    // command that MUST fail) or `verify:` whose text asks for failure (`| fail`).
    'verify-negativo': c['verify-negativo'] ?? null,
    negativo: c['verify-negativo'] != null || (c.verify ? NEGATIVO_RE.test(c.verify) : false),
    forte,
  }
}

/** Literal `expect` = substring; `/re/` = regex. Matching normalizes edge spaces. */
export function matchesExpect(expect, saida) {
  // Empty `expect` = "only exit 0": there is no output to match, the rc rules.
  if (expect == null || expect.trim() === '') return true
  const rev = expect.match(/^\/(.*)\/[a-z]*$/)
  if (rev) {
    try {
      return new RegExp(rev[1], 'm').test(saida)
    } catch {
      return false
    }
  }
  return saida.includes(expect.replace(/^`|`$/g, ''))
}

/** Runs the `verify` (shell, in the project cwd). Generous timeout: the whole delivery is < 30 s. */
function roda(comando, cwd) {
  const r = spawnSync(comando, { shell: true, cwd, encoding: 'utf8', timeout: 30_000 })
  if (r.error) return { rc: 127, out: r.error.message, ok: false }
  return { rc: r.status ?? 127, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), ok: r.status === 0 }
}

/**
 * Classifies ONE claim against the target:
 *   VERIFIED — the `verify` ran and matched the `expect`
 *   PHANTOM  — the `verify` did not match, or `verify`/`expect` is missing
 *   UNKNOWN  — no own tag (default): blocks without running
 */
export function classify(claim, { cwd = process.cwd(), spawn = roda } = {}) {
  // `expect: null` = missing field (no proof); `expect: ''` = present and empty = only exit 0.
  if (!claim.verify || claim.expect == null) {
    return { ...claim, status: 'PHANTOM', detalhe: claim.verify ? 'sem `expect`' : 'sem `verify` (a claim nao tem prova)' }
  }
  // Negative proof: the command that MUST fail. If it PASSES, the claim does not distinguish who
  // converged from who never tested the right target (INV-IAC-1) — PHANTOM, without even running the positive.
  if (claim.negativo) {
    const rn = spawn(negativoComando(claim), cwd)
    if (rn.ok) {
      return { ...claim, status: 'PHANTOM', rc: rn.rc, saida: rn.out, negativoRodou: false,
        detalhe: 'prova negativa PASSOU — o comando deveria FALHAR no alvo (nao distingue convergencia)' }
    }
  }
  const { rc, out } = spawn(claim.verify, cwd)
  const casou = rc === 0 && matchesExpect(claim.expect, out)
  return {
    ...claim,
    status: casou ? 'VERIFIED' : 'PHANTOM',
    rc,
    saida: out,
    negativoRodou: claim.negativo ? true : undefined,
    detalhe: casou
      ? claim.expect === ''
        ? `exit ${rc} (expect vazio: so' o exit conta)`
        : `saida casa ${claim.expect}`
      : `exit ${rc}${matchesExpect(claim.expect, out) ? '' : ' e saida NAO casa'} — esperado: ${claim.expect || '(vazio)'}`,
  }
}

/**
 * Judges the whole block. `faltando` is what drops the exit code: PHANTOM, UNKNOWN,
 * NEGATIVO (strong claim without negative proof) — and, if over the cap, the excess ASSUMED.
 */
export function verify({ caminho, cwd = process.cwd(), texto, spawn = roda } = {}) {
  const bruto = texto ?? readFileSync(caminho, 'utf8')
  const claims = parseClaims(bruto).map((c) => classify(c, { cwd, spawn }))
  const falhas = []

  // Fix/test claim WITHOUT negative proof in the block = does not distinguish who converged from
  // who never tested the right target. The negative proof may be in ANY claim of the block.
  if (!claims.some((c) => c.negativo) && claims.some((c) => c.forte && c.status === 'VERIFIED')) {
    const alvo = claims.find((c) => c.forte && c.status === 'VERIFIED')
    alvo.status = 'NEGATIVO'
    alvo.detalhe = 'claim de corrigido/testado sem prova NEGATIVA (um `verify` que DEVERIA falhar e falha)'
    falhas.push(alvo)
  }
  // UNKNOWN blocks UNCONDITIONALLY (fabber): even if the `verify` matches, "output not run
  // in this session never counts as [VERIFIED]" — the weakest tag never closes a delivery.
  for (const c of claims) {
    if (c.tag === 'UNKNOWN' && c.status === 'VERIFIED') {
      c.status = 'UNKNOWN'
      c.detalhe = 'sem tag propria ([VERIFIED]/[DERIVED]/[ASSUMED]): saida nao rodada NESTA sessao nao conta'
    }
  }
  // Each non-VERIFIED claim goes into `falhas` exactly once, with the most severe status
  // already stamped (PHANTOM/NEGATIVO/ASSUMED/UNKNOWN), without duplicating.
  for (const c of claims) if (c.status !== 'VERIFIED' && !falhas.includes(c)) falhas.push(c)

  const assumed = claims.filter((c) => c.tag === 'ASSUMED')
  if (assumed.length > MAX_ASSUMED) {
    for (const c of assumed.slice(MAX_ASSUMED)) {
      c.status = 'ASSUMED'
      c.detalhe = `acima do teto de ${MAX_ASSUMED} [ASSUMED] — a entrega se auto-bloqueia`
      falhas.push(c)
    }
  }
  return { claims, falhas, assumed: assumed.length, negativos: claims.filter((c) => c.negativo).length }
}

/** The command the negative proof runs: the declared `verify-negativo:`, or the `verify` itself. */
function negativoComando(c) {
  const cmd = c['verify-negativo'] ?? c.verify
  // LOUD failure (R4): without a command, spawn would return an error and count it as "failed" — the
  // negative proof would pass for free.
  if (!cmd) throw new Error('prova negativa sem comando (`verify-negativo:` ou `verify:` vazio)')
  return cmd
}

/** One line per claim: `STATUS  tag  claim`, with the detail below when there is something to say. */
export function format({ claims, falhas, assumed }, log = console.log) {
  for (const c of claims) {
    log(`${(c.status || 'UNKNOWN').padEnd(9)} [${c.tag}] ${c.claim || '(sem claim)'}`)
    if (c.status !== 'VERIFIED') log(`          ${c.detalhe}`)
  }
  const ver = claims.filter((c) => c.status === 'VERIFIED').length
  log(`\nVERIFIED ${ver} · PHANTOM ${claims.filter((c) => c.status === 'PHANTOM').length} · ASSUMED ${assumed}`)
  if (falhas.length) log(`REPROVA: ${falhas.length} claim(s) sem prova (PHANTOM/UNKNOWN/NEGATIVO/ASSUMED).`)
}

// --- CLI -------------------------------------------------------------------
const val = (args, nome) => {
  const i = args.indexOf(nome)
  return i === -1 ? null : args[i + 1]
}
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2)
  const caminho = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--cwd')
  try {
    if (!caminho) throw new Error('uso: tars verify <arquivo|-> [--cwd <dir>] [--json]')
    const r = verify({
      caminho: caminho === '-' ? null : caminho,
      texto: caminho === '-' ? readFileSync(0, 'utf8') : undefined,
      cwd: resolve(val(args, '--cwd') ?? process.cwd()),
    })
    if (args.includes('--json')) console.log(JSON.stringify({ ...r, claims: r.claims.map(({ saida, ...c }) => c) }, null, 2))
    else format(r)
    process.exit(r.falhas.length ? 1 : 0)
  } catch (err) {
    console.error(`tars verify: ${err.message}`)
    process.exit(2)
  }
}

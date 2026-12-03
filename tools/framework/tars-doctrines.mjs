#!/usr/bin/env node
// `tars doctor` — DOCTRINE as DATA: each rule we say we follow declares the SOURCE
// where it is written, the GATE that applies it and the PROOF that falsifies it (docs/TARS.md; doctor
// report §3). Without that, the doctrine->gate pair exists only in the head of whoever wrote the hook.
//
// The idea this module embeds (fabber `architectural-premises.md:29`, "an architecture rule
// that is not a test is a suggestion"): a doctrine whose `prova` PASSES is not being
// applied — it is PHANTOM. The doctor invents no gate: it declares the pair and points out the orphan.
//
// Reads TWO sources, in the same shape: the catalog (`.ai/doctrines.toml`) and the project
// (`.ai/tars.toml`, [[doctrine]] section, which wins by `id`). The `fonte`/`gate`/
// `prova` paths are resolved at the CATALOG root (the catalog describes itself; the consumer
// declares only what is its own, with its own path). A source that lives in a SIBLING repo uses
// `<repo>:<relative>` (e.g.: `huldlabs:adr/0002-…`), resolved from the neighbors root.
//
// Usage (inside the consumer project):
//   node <tars>/tools/framework/tars-doctrines.mjs [--tars <dir>] [--project <dir>] [--json]
//
// Output: one line per doctrine, `STATUS id  fonte  gate`, and exit != 0 when there is PHANTOM or
// DRIFT (`--ci` is the same exit, explicit for the pipeline reader). SEM GATE is a warning:
// a declared orphan doctrine is named debt, not forgetfulness — it does not break the build.
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findTars, parseToml, NONINTERACTIVE_ENV, effectiveHooksPath, usesGitHooks, GIT_HOOKS, hookVivo } from './tars-sync.mjs'
// TARS-REC-1: the class that repeated in the ledger is enforced by the doctor (the "flags the wrong
// state" layer of the incident-vira-prevencao doctrine). The COUNT lives in ai-memory — here it is only read.
import { classesRecorrentes, readJsonl } from './ai-memory.mjs'
import { releaseHealth } from './tars-release-health.mjs'
// S3 (dev.9): the SECRETS doctor lives in the owner module (`tars-secrets.mjs`) — here only
// what it judges is attached when the project declares `[secrets]`/`[identity]` (R3).
import { doctorDoProjeto } from './tars-secrets.mjs'
// B3.3: the doctor shows the SIZE OF THE DEBT of the baseline (how many adopted violations the
// project carries). The reading lives in the baseline owner module (R3); here only the report line.
import { divida as dividaBaseline } from './tars-gates-baseline.mjs'

export const HERE = dirname(fileURLToPath(import.meta.url))

/** Where each doctrine RUNS. It is the only axis that changes between projects (docs/TARS.md §Modelo). */
export const WHERE = ['pre-commit', 'commit-msg', 'pre-push', 'post-commit', 'session-start', 'ci']

/** `id` is `<theme>/<slug>`: the theme groups, the slug names. It is the dedup key catalog x project. */
const ID_RE = /^[a-z][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/

/** A doctrine without a declared `gate` is not tolerated forgetfulness: it is debt that needs a reason. */
function validate(d, escopo) {
  const onde = escopo === 'catalogo' ? '.ai/doctrines.toml' : '.ai/tars.toml [[doctrine]]'
  const bad = (msg) => { throw new Error(`${onde}: doutrina '${d.id ?? '?'}' ${msg}`) }
  if (!d.id || !ID_RE.test(d.id)) bad(`precisa de id '<tema>/<slug>' (ex.: 'git/branch-name')`)
  if (!d.fonte) bad('sem `fonte` (o arquivo:ancora onde a regra esta ESCRITA)')
  if (!d.prova) bad("sem `prova` (o comando que REPROVA — e' o que torna a doutrina falsificavel)")
  if (!d.gate) bad('sem `gate`; declare `gate = "nenhum"` com `motivo` — orfa nomeada, nunca silenciosa')
  if (d.gate === 'nenhum' && !d.motivo) bad('declara `gate = "nenhum"` mas nao diz `motivo`')
  if (d.onde && !WHERE.includes(d.onde)) bad(`onde '${d.onde}' desconhecido (use ${WHERE.join(', ')})`)
  return {
    id: d.id,
    titulo: d.titulo ?? d.id,
    fonte: d.fonte,
    gate: d.gate,
    motivo: d.motivo ?? null,
    prova: d.prova,
    onde: d.onde ?? 'ci',
    escopo: d.escopo ?? (escopo === 'catalogo' ? 'catalogo' : 'projeto'),
    doc: d.doc ?? null,
  }
}

/** Reads the `[[doctrine]]` section of an already parsed TOML (the array of tables becomes `notas`). */
const doctrinesOf = (cfg) => (Array.isArray(cfg.doctrine) ? cfg.doctrine : [])

function readToml(file) {
  if (!existsSync(file)) return null
  return parseToml(readFileSync(file, 'utf8'))
}

/**
 * Resolves the catalog doctrines + the project's. The project WINS by `id` (the same rule
 * as the memory conflict: docs/TARS.md §Memoria em duas camadas) — what the project does not
 * redeclare inherits from the catalog.
 */
export function loadDoctrines({ tars, project }) {
  const catalogo = doctrinesOf(readToml(join(tars, '.ai', 'doctrines.toml')) ?? {})
  const projectCfg = readToml(join(project, '.ai', 'tars.toml')) ?? {}
  const doProjeto = doctrinesOf(projectCfg)
  const out = new Map()
  for (const d of catalogo) out.set(d.id, validate(d, 'catalogo'))
  for (const d of doProjeto) out.set(d.id, validate(d, 'projeto'))
  return [...out.values()]
}

/**
 * `arquivo:linha` or `arquivo:120-140`; without a line, the whole file. Two repository
 * prefixes: `segtools:` marks a doctrine that only the consumer PROJECT has (the source is
 * checked there); `<repo>:` (e.g.: `huldlabs:adr/0002-…`) marks a file that lives at the root of a
 * SIBLING repo — the catalog describes the pair without pinning an ABSOLUTE path, which exists on only one
 * machine. Both come out `externo` (neither the source nor the proof runs here), but the mode changes what
 * the doctor SAYS when the repo is not mounted.
 */
export function parseRef(ref) {
  const doProjeto = ref.startsWith('segtools:')
  const irmao = doProjeto ? null : (ref.match(/^([a-z][a-z0-9-]*):(?=[\w./-])/) ?? [])[1] ?? null
  const corpo = doProjeto ? ref.slice('segtools:'.length) : irmao ? ref.slice(irmao.length + 1) : ref
  const m = corpo.match(/^(.*?):(\d+)(?:-(\d+))?$/)
  const base = m ? { arquivo: m[1], linha: Number(m[2]), fim: m[3] ? Number(m[3]) : Number(m[2]) } : { arquivo: corpo }
  return { ...base, externo: doProjeto || irmao !== null, doProjeto, repo: irmao }
}

/** The root of the NEIGHBOR repos is the PARENT of the catalog (same base as `tars curation`, which uses
 * `join(tars, '..')`). In a worktree (`.worktrees/<slot>`), the parent is the PARENT of the REPO — the siblings
 * do not live inside the repo. */
export function siblingRoot(tars) {
  const base = resolve(tars)
  const repo = /^(.*)\/\.worktrees\/[^/]+$/.exec(base)?.[1] ?? base
  return resolve(repo, '..')
}

/** `true` when the file exists and the line range still fits in it (otherwise: DRIFT). */
function fonteOk(base, ref) {
  const { arquivo, linha, fim } = parseRef(ref)
  const full = isAbsolute(arquivo) ? arquivo : join(base, arquivo)
  if (!existsSync(full)) return { ok: false, porque: `fonte nao existe: ${arquivo}` }
  if (linha === undefined) return { ok: true }
  const total = readFileSync(full, 'utf8').split('\n').length
  if (fim > total) return { ok: false, porque: `fonte ${arquivo}:${linha} aponta linha ${fim} de ${total} — o texto mudou de lugar` }
  return { ok: true }
}

/**
 * The doctrine of ANOTHER repo (sibling): the text EXISTS outside the catalog, so the check moves from
 * "do arquivo:linha fit in the file?" to "is the repo mounted and does the non-empty of the text still hold
 * there?". Repo absent = HIGH, named FAILURE (`REPO AUSENTE … — clone-o ao lado`), never
 * silence: a doctrine that cannot be checked cannot pass as checked (R4).
 */
export function fonteIrmaOk(tars, ref, { exists = existsSync, read = (f) => readFileSync(f, 'utf8') } = {}) {
  const { repo, arquivo, linha, fim } = parseRef(ref)
  const raiz = join(siblingRoot(tars), repo)
  if (!exists(raiz)) {
    return {
      ok: false,
      status: 'DRIFT',
      porque: `REPO AUSENTE: ${repo} nao esta' em ${siblingRoot(tars)} — clone-o ao lado (tars curation acha os vizinhos ali)`,
    }
  }
  const full = join(raiz, arquivo)
  if (!exists(full)) {
    return { ok: false, status: 'DRIFT', porque: `fonte nao existe: ${repo}:${arquivo} (em ${raiz})` }
  }
  const total = read(full).split('\n').length
  if (fim > total) {
    return { ok: false, status: 'DRIFT', porque: `fonte ${repo}:${arquivo}:${linha} aponta linha ${fim} de ${total} — o texto mudou de lugar` }
  }
  return { ok: true, status: 'OK', porque: `${repo}:${arquivo}${linha ? `:${linha}` : ''} (repo irmao montado)` }
}

/** Runs the `prova` (shell, at the catalog root). Short timeout: the whole doctor is < 5 s. */
function rodaProva(prova, base) {
  const r = spawnSync(prova, { shell: true, cwd: base, encoding: 'utf8', timeout: 20_000 })
  if (r.error) return { rc: 127, out: r.error.message }
  return { rc: r.status ?? 127, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}

/**
 * Classifies a doctrine:
 *   OK        — the proof FAILS (exit != 0): the doctrine is truly enforced
 *   PHANTOM   — there is no gate, or the proof PASSES: the rule is not being applied
 *   SEM GATE  — orphan declared with a reason: named debt (warning, does not break the build)
 *   DRIFT     — the `fonte` vanished or the declared line left the text: the grip changed
 */
export function classify(d, base = process.cwd(), { spawn = rodaProva, tars = base, projeto = base } = {}) {
  const ref = parseRef(d.fonte)
  // Doctrine of ANOTHER project (`segtools:`): neither the source nor the proof runs here — the catalog
  // only describes the pair. Judging here would give a false DRIFT (the file lives in the project, not here).
  if (ref.doProjeto) return { ...d, status: 'PROJETO', detalhe: `descreve ${d.fonte} — o doctor roda no projeto consumidor` }
  // Doctrine whose source lives in a SIBLING repo (`huldlabs:adr/…`): here YES it can be checked — the
  // neighbors root is known, so an absent repo becomes a high FAILURE instead of a broken link.
  if (ref.repo) {
    const irmao = fonteIrmaOk(tars, d.fonte)
    // In the CONSUMER (base != catalog) the org repo is not mounted alongside: whoever checks the
    // org doctrine is Tars' own doctor, in its CI. Here it is only described — DRIFT
    // in that case was false and pushed the consumer to a hand-made symlink (Kipp, 14/10).
    if (!irmao.ok && resolve(projeto) !== resolve(tars)) {
      return { ...d, status: 'PROJETO', detalhe: `doutrina da org (${ref.repo}): conferida no doctor do Tars, nao aqui` }
    }
    return irmao.ok
      ? { ...d, status: 'SEM GATE', detalhe: `${d.motivo} (fonte ${irmao.porque})`, prova: d.prova }
      : { ...d, status: 'DRIFT', detalhe: irmao.porque }
  }
  const fonte = fonteOk(base, d.fonte)
  if (!fonte.ok) return { ...d, status: 'DRIFT', detalhe: fonte.porque }
  if (d.gate === 'nenhum') {
    const { rc, out } = spawn(d.prova, base)
    return rc === 0
      ? { ...d, status: 'SEM GATE', detalhe: `${d.motivo} (prova ainda nao existe: exit 0)`, prova: d.prova, saida: out }
      : { ...d, status: 'SEM GATE', detalhe: d.motivo, prova: d.prova }
  }
  const { rc, out } = spawn(d.prova, base)
  if (rc === 0) return { ...d, status: 'PHANTOM', detalhe: 'a prova PASSOU — nada distingue quem segue de quem ignora', saida: out }
  return { ...d, status: 'OK', detalhe: `prova reprova (exit ${rc})` }
}

/**
 * TARS-INCIDENTE-AUTO: does an incident's `correcao` say with which FILE/COMMIT it was covered?
 * The proof is cheap and declared: a 7-40 hex sha, a path with an extension, or the anchor
 * `BR-`/`ADR-`/`SEG-` (rule id). "the agent will remember" does not match — it is exactly what
 * does not work. Empty `correcao` = no guard (nothing cited).
 */
export function citaGuarda(correcao) {
  const s = String(correcao ?? '')
  return /\b[0-9a-f]{7,40}\b/i.test(s) || /[\w./-]+\.(mjs|js|ts|tsx|py|md|toml|json|sh|jsonl|sql)\b/i.test(s) || /\b(BR|ADR|SEG)-[\w-]+/i.test(s)
}

/**
 * The RECURRING incidents (`recorrencia: true`) whose correction cites neither a commit nor a guard
 * file: they repeated and remain with no one covering them. Legacy boolean `true` counts as
 * recurring; number >= 2 likewise (TARS-REC-1 turned `recorrencia` into a count).
 */
export function incidentesSemGuarda(entries) {
  return (entries ?? []).filter((e) => e && typeof e === 'object' && !Array.isArray(e) && (e.recurrence === true || (typeof e.recurrence === 'number' && e.recurrence >= 2)) && !citaGuarda(e.fix))
}

/** The doctrine is not being enforced: the doctor exits != 0 (R4 — high failure). */
export const FALHA = ['PHANTOM', 'DRIFT']

/**
 * The TIP that makes the guard run: the consumer's `.claude/settings.json`. A doctrine that is OK is not
 * enough if the harness runs nothing. Two checks, both of CLASS (07/10):
 *   - non-interactive `env` missing: an agent command BLOCKS waiting for a password (the 8-min
 *     `git fetch`);
 *   - hook pointing to an ABSENT file: the harness runs `bash: no such file` in every session.
 * Either one = FAILURE with the fix command (`tars sync`).
 */
export function wiringCheck(project) {
  const file = join(project, '.claude', 'settings.json')
  if (!existsSync(file)) return { ok: false, detalhe: 'sem .claude/settings.json — rode `tars sync`', orfa: [], avisos: [] }
  let s
  try {
    s = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    return { ok: false, detalhe: `settings.json ilegivel: ${err.message} — rode \`tars sync\``, orfa: [], avisos: [] }
  }
  const avisos = Object.entries(NONINTERACTIVE_ENV)
    .filter(([k, v]) => s.env?.[k] !== v)
    .map(([k, v]) => `${k} (esperado '${v}')`)
  // Hook pointing to an ABSENT file = FAILURE, on ALL events (the doctor only looked at the
  // `.ai/guards/...` path and let through a command that cites any other file).
  // A `bash: no such file` on PreCompact/SessionStart dirties the whole session.
  const orfa = []
  for (const [evento, entradas] of Object.entries(s.hooks ?? {}))
    for (const e of entradas ?? [])
      for (const h of e.hooks ?? []) {
        const cmd = h.command
        if (typeof cmd !== 'string') continue
        // Every project path cited by `$CLAUDE_PROJECT_DIR/<rel>` must exist.
        for (const m of cmd.matchAll(/\$\{?CLAUDE_PROJECT_DIR\}?\/([^"\s;)]+)/g)) {
          const rel = m[1]
          if (!existsSync(join(project, rel))) orfa.push(`${evento}: ${rel}`)
        }
      }
  const git = gitHooksCheck(project)
  return {
    ok: !orfa.length && !avisos.length && git.ok,
    detalhe: orfa.length
      ? `hook apontando arquivo ausente (${orfa.join('; ')}) — rode \`tars sync\``
      : !git.ok
        ? git.detalhe
        : avisos.length
          ? `sem ambiente nao interativo: ${avisos.join(', ')} — rode \`tars sync\``
          : 'env nao interativo presente; todo hook aponta arquivo existente',
    orfa,
    avisos,
    git,
  }
}

/**
 * The git hooks that the MANIFEST declares: only the declared one gets a hook (sync does not write
 * the others). Without a readable manifest, it falls back to the whole catalog — less cannot be charged.
 */
function declaredGitHooks(project) {
  const file = join(project, '.ai', 'tars.toml')
  // post-commit is opt-in: only who declares it must have it
  const expected = GIT_HOOKS.filter((h) => h !== 'post-commit')
  if (!existsSync(file)) return expected
  try {
    const cfg = parseToml(readFileSync(file, 'utf8'))
    const declarados = GIT_HOOKS.filter((h) => (cfg.gates?.[h] ?? []).length)
    return declarados.length ? declarados : expected
  } catch {
    return expected
  }
}

/**
 * `core.hooksPath` pointing to an NONEXISTENT folder or without the manifest's hooks = FAILURE:
 * git swallows the commit without running any gate, silently. The check only applies when the
 * consumer USES its own hooks — whoever does not use them has nothing to charge. And it charges only the hooks
 * DECLARED in `[gates]`: demanding all 3 from whoever declared one would fail those who are right.
 */
export function gitHooksCheck(project) {
  if (!usesGitHooks(project)) return { ok: true, detalhe: 'consumidor sem hooks proprios do git' }
  const hooksPath = effectiveHooksPath(project)
  const dir = join(project, hooksPath)
  // The phrase is the owner's: `HOOKS MORTOS` names what is happening (no gate runs) and the
  // fix (`tars sync`). Git swallows the commit silently — the error must SHOUT (R4).
  if (!existsSync(dir)) return { ok: false, detalhe: `HOOKS MORTOS: core.hooksPath=${hooksPath} nao existe — nenhum gate roda (rode \`tars sync\`)` }
  const faltando = []
  for (const hook of declaredGitHooks(project)) {
    const f = join(dir, hook)
    if (!existsSync(f)) faltando.push(`${hooksPath}/${hook}`)
    // "Alive" is the same question for the doctor and for sync: execution bit on POSIX, and
    // `#!` on win32 (where NTFS keeps no bit at all — reading `mode & 0o111` failed EVERY
    // Windows hook). SSOT: the witness lives in `hookVivo` (tars-sync.mjs).
    else if (!hookVivo(f)) faltando.push(`${hooksPath}/${hook} (nao executavel/sem shebang)`)
  }
  return faltando.length
    ? { ok: false, detalhe: `HOOKS MORTOS: ${faltando.join('; ')} ausente/nao executavel — nenhum gate roda (rode \`tars sync\`)` }
    : { ok: true, detalhe: `${hooksPath}/ com os hooks do git` }
}

/** Loads, classifies and summarizes. `faltando` is what drops the exit code. */
export function doctor({ tars, project, env = process.env } = {}) {
  const catalogo = resolve(tars ?? findTars())
  const root = resolve(project ?? process.cwd())
  // The base of each doctrine is whoever DECLARED it: the catalog's (`escopo = "catalogo"`) resolves against
  // the Tars root, the project's (`[[doctrine]]` in `.ai/tars.toml`) against the project
  // root. Without that, the consumer's proof would run against the catalog files.
  const itens = loadDoctrines({ tars: catalogo, project: root }).map((d) =>
    classify(d, d.escopo === 'catalogo' ? catalogo : root, { tars: catalogo, projeto: root }),
  )
  const porStatus = Object.fromEntries(
    ['OK', 'PHANTOM', 'SEM GATE', 'DRIFT', 'PROJETO'].map((s) => [s, itens.filter((i) => i.status === s).length]),
  )
  const wiring = wiringCheck(root)
  // TARS-REC-1: the PROJECT's incident ledger is judged here — the class with >= 2
  // occurrences without `destino` is FAILURE (the owner's "X = 2"). The ledger is read from the project
  // root (not the catalog): it is the consumer who accumulates the incidents.
  const ledgerPath = join(root, '.ai', 'memory', 'incident-ledger.jsonl')
  const ledgerEntries = existsSync(ledgerPath)
    ? readJsonl(ledgerPath).entries.filter((e) => e && typeof e === 'object' && !Array.isArray(e))
    : []
  const recorrencia = classesRecorrentes(ledgerEntries)
  const semGuarda = incidentesSemGuarda(ledgerEntries)
  const classesFalha = recorrencia.falhas.map((c) => ({
    id: `recorrencia/${c.class}`,
    status: 'FALHA',
    onde: 'ci',
    gate: 'doctor',
    detalhe: `classe repetiu ${c.ocorrencias}x sem 'destination' (id do item de backlog) — ${c.entradas.join(', ')}`,
  }))
  // S3: only judges when the project declares `[secrets]`/`[identity]` (otherwise `null`). Each failed
  // line becomes a named FAILURE — the same shape as the doctrines, so the exit code and
  // `--json` do not need a new path.
  let segredos = null
  try {
    segredos = doctorDoProjeto(root, { env })
  } catch (e) {
    segredos = { ok: false, linhas: [{ nome: 'secrets', ok: false, detalhe: e.message }] }
  }
  const segredosFalha = (segredos?.linhas ?? [])
    .filter((l) => !l.ok)
    .map((l) => ({ id: `segredos/${l.nome}`, status: 'FALHA', onde: 'ci', gate: 'doctor', detalhe: l.detalhe }))
  // dev.23: the format of the PROJECT's releases, only after the first tag (before then, nothing is charged).
  const releases = releaseHealth(root)
  const releasesFalha = releases.linhas
    .filter((l) => !l.ok)
    .map((l) => ({ id: `releases/${l.nome}`, status: 'FALHA', onde: 'ci', gate: 'doctor', detalhe: l.detalhe }))
  return {
    tars: catalogo,
    project: root,
    itens,
    releases,
    porStatus,
    wiring,
    segredos,
    // The SIZE OF THE DEBT of the baseline (B3.3): how many adopted violations the project
    // carries per gate. It does not drop the exit (it is declared debt, not a regression) — but it stays
    // VISIBLE, otherwise the baseline becomes the place where violations vanish from sight.
    divida: dividaBaseline(root),
    classes: recorrencia.classes,
    incidentes: { total: ledgerEntries.length, recorrentesSemGuarda: semGuarda.map((e) => e.id) },
    faltando: [
      ...itens.filter((i) => FALHA.includes(i.status)),
      ...(wiring.ok ? [] : [{ id: 'wiring/settings', status: 'FALHA' }]),
      ...classesFalha,
      ...segredosFalha,
      ...releasesFalha,
    ],
  }
}

/** One line per doctrine: `STATUS  id  onde  gate`, with the detail below when there is something to say. */
export function format({ itens, porStatus, tars, project, wiring, classes, incidentes, segredos, divida, releases }, log = console.log) {
  log(`tars doctor — ${itens.length} doutrina(s) · catalogo ${tars} · projeto ${project}`)
  // Another project's doctrine is not this reader's business (B8): the total below counts it.
  for (const i of itens.filter((x) => x.status !== 'PROJETO')) {
    log(`${i.status.padEnd(9)} ${i.id}  [${i.onde}]  gate=${i.gate}`)
    if (i.status !== 'OK') log(`          ${i.detalhe}`)
  }
  // TARS-REC-1: recurrence per class comes BEFORE the summary — it is the signal that promotes to the
  // backlog; the class that REPEATED (>= 2) without destination appears with FAILURE.
  for (const c of classes ?? []) {
    const faltaDestino = c.ocorrencias >= 2 && !c.destination
    log(
      `${(faltaDestino ? 'FALHA' : 'OK').padEnd(9)} recorrencia/${c.class}  [ci]  gate=doctor` +
        `  ${c.ocorrencias} ocorrencia(s)${c.destination ? ` -> ${c.destination}` : faltaDestino ? " sem 'destination'" : ''}`,
    )
  }
  // TARS-INCIDENTE-AUTO: the line the owner asked for — `INCIDENTES: N recorrentes sem guarda`.
  // Zero recurring still PRINTS: absent output does not distinguish "nothing repeated" from "the doctor
  // did not look". No guard = the correction cites neither commit nor file (`citaGuarda`).
  if (incidentes) log(`INCIDENTES: ${incidentes.recorrentesSemGuarda.length} recorrentes sem guarda${incidentes.recorrentesSemGuarda.length ? ` (${incidentes.recorrentesSemGuarda.join(', ')})` : ''}`)
  // S3: the secret/identity lines only appear when the project declared the table — absent
  // output still distinguishes "did not declare" from "declared and all is right".
  if (segredos) {
    log(`\nSEGREDOS/IDENTIDADE (${segredos.ok ? 'ok' : 'FALHA'}):`)
    for (const l of segredos.linhas) log(`  ${(l.ok ? 'OK    ' : 'FALHA ')}${l.nome.padEnd(12)}  ${l.detalhe}`)
  }
  // B3.3: the size of the baseline debt, per gate. Zero ALSO prints — absent
  // output does not distinguish "no baseline" from "empty baseline" (do not hide what was decided to adopt).
  if (divida) {
    log(`\nLINHA DE BASE (divida adotada): ${divida.total}`)
    for (const l of divida.linhas) log(`  ${String(l.n).padStart(4)}  ${l.gate}`)
    if (!divida.total) log('  (nenhuma — o gate cobra tudo)')
  }
  // Zero releases also PRINTS: absent output does not distinguish "did not look" from "nothing to charge".
  if (releases) {
    if (!releases.ativo) log('\nRELEASES: nenhuma ainda (o formato passa a valer na primeira tag v*)')
    else {
      log(`\nRELEASES (ultima v${releases.ultima}):`)
      for (const l of releases.linhas) log(`  ${(l.ok ? 'OK    ' : 'FALHA ')}${l.nome.padEnd(12)}  ${l.detalhe}`)
    }
  }
  if (wiring) log(`${(wiring.ok ? 'OK' : 'FALHA').padEnd(9)} wiring/settings  [session-start]  ${wiring.detalhe}`)
  log(
    `\nOK ${porStatus.OK} · PHANTOM ${porStatus.PHANTOM} · SEM GATE ${porStatus['SEM GATE']} · DRIFT ${porStatus.DRIFT}` +
      (porStatus.PROJETO ? ` · PROJETO ${porStatus.PROJETO}` : ''),
  )
  if (porStatus['SEM GATE']) log('SEM GATE e aviso: a doutrina esta declarada sem quem a cobre (divida nomeada).')
  if (porStatus.PROJETO) log(`PROJETO: ${porStatus.PROJETO} doutrina(s) de outro consumidor — confira rodando o doctor la'.`)
  if (porStatus.PHANTOM || porStatus.DRIFT) log('PHANTOM/DRIFT reprovam: a doutrina diz que e cobrada e nao e.')
}

// --- CLI -------------------------------------------------------------------
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2)
  const val = (nome) => {
    const i = args.indexOf(nome)
    return i === -1 ? null : args[i + 1]
  }
  try {
    const r = doctor({
      tars: val('--tars') ?? process.env.TARS_HOME ?? findTars(),
      project: val('--project') ?? process.env.TARS_PROJECT ?? process.cwd(),
    })
    if (args.includes('--json')) console.log(JSON.stringify(r, null, 2))
    else format(r)
    process.exit(r.faltando.length ? 1 : 0)
  } catch (err) {
    console.error(`tars doctor: ${err.message}`)
    process.exit(2)
  }
}

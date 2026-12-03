#!/usr/bin/env node
// `tars incident add` — the incident LEDGER stops being edited by hand (TARS-INCIDENTE-AUTO
// slice 1). Today the agent writes the JSON by hand and forgets; here the agent itself records the
// failure at the end of the item, with generated id/date/repo and the SAME gate schema.
//
// R3 (SSOT): the field list and the validation do NOT live here — they come from `ai-memory.mjs`
// (`validateLedgerEntry`/`LEDGER_KEYS`), which is what the pre-commit `--check` uses. Duplicating the
// list here would give two truths.
//
// The recurrence is a port of the tokenhood IDEA (`.ai/workflows/harness-postmortem.md`, read in
// /workspace/.cache/seg-33/incauto-pesq.md §C): a defect that RECURS 2x demands a change in the
// harness, not one more record. Here the detector is cheap and declared: same tag + title with
// >= 50% of the words in common (`palavrasIguais`), and the 2nd occurrence prints the reminder.
//
// Usage:
//   node tools/framework/tars-incident.mjs add --title T --what X --cause C --fix R \
//        [--tags a,b] [--source F] [--repo N] [--file <jsonl>] [--json]
//   tars incident add ... (the wrapper dispatches here)
import fs from 'node:fs'
import path from 'node:path'
import { entryIdentity, LEDGER_FILE, readJsonl, validateLedgerEntry } from './ai-memory.mjs'

/** The fields the CLI fills by itself (they do not come by flag). */
export const CAMPOS_DERIVADOS = ['id', 'date', 'repo']

/** The mandatory flags of `add`, in the order the error names them (R4: the error says the field). */
export const CAMPOS_OBRIGATORIOS = ['title', 'what', 'cause', 'fix']

/** `--o-que` became the schema key `o_que`; the others swap `-` for `_` and nothing else. */
export function chaveDaFlag(flag) {
  return String(flag).replace(/^--/, '').trim().replace(/-/g, '_')
}

/** Slug of the title: lowercase, no accent, non-alphanumeric becomes `-`, cut at 48. */
export function slugify(titulo) {
  const s = String(titulo ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
  return s
}

/** `inc-<slug>`, unique against the ids already in the ledger (suffix -2, -3... — without a number it is the 1st). */
export function idUnico(base, ids) {
  let id = `inc-${base}`
  let n = 1
  while (ids.has(id)) id = `inc-${base}-${++n}`
  return id
}

/** The comparable words of a text: lowercase, no accent, only [a-z0-9], len > 2. */
export function palavras(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2)
}

/**
 * The fraction of the NEW title that already appears in the old title (0..1). Symmetric in practice because
 * the denominator is the smaller of the two sets: `>= 0.5` = the issue's request ("half the
 * words"). A title with no comparable word gives 0 (nothing to compare does not become recurrence).
 */
export function palavrasIguais(a, b) {
  const A = new Set(palavras(a))
  const B = new Set(palavras(b))
  const menor = Math.min(A.size, B.size)
  if (!menor) return 0
  let comuns = 0
  for (const w of A) if (B.has(w)) comuns++
  return comuns / menor
}

/** `fonte` from the flag: string -> [string]; list -> list. Empty does not pass the ledger schema. */
export function fontes(fonte) {
  const lista = Array.isArray(fonte) ? fonte : fonte ? [fonte] : []
  return lista.map(String).filter((s) => s.trim())
}

/** `tags` from the flag: `a,b` or list; no accent and no space. */
export function normalizaTags(tags) {
  const lista = Array.isArray(tags) ? tags : tags ? String(tags).split(',') : []
  return lista.map((t) => slugify(t)).filter(Boolean)
}

/** Normalizes `--repo`: without it, the project folder name (`slug-do-repo`). */
export function nomeRepo(repo) {
  return repo ? String(repo).trim().replace(/-/g, '_') : ''
}

/**
 * Builds the ledger entry. Pure: the caller passes `hoje` and `repo`. Refuses an empty field
 * NAMING the field (R4 — the error shouts which one is missing, never "incorrect usage").
 */
export function montaEntrada({ title, what, cause, fix, tags, source, repo, hoje, idsExistentes = new Set() }) {
  const vals = { title, what, cause, fix }
  for (const campo of CAMPOS_OBRIGATORIOS) {
    if (typeof vals[campo] !== 'string' || !vals[campo].trim()) {
      throw new Error(`campo obrigatorio vazio: --${campo.replace(/_/g, '-')}`)
    }
  }
  const base = slugify(title)
  const e = {
    id: idUnico(base, idsExistentes),
    date: hoje,
    title: String(title).trim(),
    what: String(what).trim(),
    cause: String(cause).trim(),
    fix: String(fix).trim(),
    recurrence: 1,
    source: fontes(source),
    tags: normalizaTags(tags),
  }
  const r = nomeRepo(repo)
  if (r) e.repo = r
  return e
}

/**
 * Judges the recurrence against the ALREADY existing entries. Rule: same tag + title with >= 50%
 * of the words in common. `recorrencia` becomes the COUNT (2 the 2nd time, 3 the 3rd): it is the number
 * `tars doctor` uses to accuse the class that repeated (TARS-REC-1).
 */
export function recorrenciaDe(entrada, existentes) {
  const tags = new Set(entrada.tags ?? [])
  const parecidas = existentes.filter(
    (x) => x && typeof x === 'object' && !Array.isArray(x) && (x.tags ?? []).some((t) => tags.has(t)) && palavrasIguais(entrada.title, x.title) >= 0.5,
  )
  const n = typeof entrada.recurrence === 'number' && entrada.recurrence > 1 ? entrada.recurrence : 1 + parecidas.length
  return { ids: parecidas.map((x) => x.id), recurrence: Math.max(1, n) }
}

/** ATOMIC append: writes the whole file to `.tmp` and renames (a crash does not leave half a line). */
export function appendAt(f, texto) {
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = `${f}.tmp`
  fs.writeFileSync(tmp, texto)
  fs.renameSync(tmp, f)
}

/**
 * `tars incident add`. `le`/`escreve` injectable (the test runs in a tmpdir without touching the repo).
 * Returns the recorded entry + the recurrence + the output the CLI prints.
 */
export function incidentAdd(
  { title, what, cause, fix, tags, source, repo, file = LEDGER_FILE, hoje = new Date().toISOString().slice(0, 10) },
  { le = (f) => readJsonl(f).entries.filter((e) => e && typeof e === 'object' && !Array.isArray(e)), escreve = appendAt } = {},
) {
  const existentes = le(file)
  const entrada = montaEntrada({
    title,
    what,
    cause,
    fix,
    tags,
    source,
    repo,
    hoje,
    idsExistentes: new Set(existentes.map((e) => e.id)),
  })
  // The gate judges the BASE entry (with `recorrencia` decided) and the identity is checked BEFORE
  // the recurrence: recording the SAME incident again (all equal, down to the proof) must
  // REFUSE, not become a "recurring" one — the ledger identity does not count the count. It is the
  // same `exact duplicate` as ai-memory's `addEntry`, now reachable from the CLI.
  const base = { ...entrada, recurrence: 1 }
  const errs = validateLedgerEntry(base)
  if (errs.length) throw new Error(`incidente recusado: ${errs.join('; ')}`)
  const ident = entryIdentity(base)
  const dup = existentes.find((e) => entryIdentity(e) === ident)
  if (dup) throw new Error(`duplicata exata (id '${dup.id}') — o incidente ja esta no ledger`)
  const rec = recorrenciaDe(entrada, existentes)
  entrada.recurrence = rec.recurrence
  const texto = existentes.map((e) => JSON.stringify(e)).join('\n') + (existentes.length ? '\n' : '') + JSON.stringify(entrada) + '\n'
  escreve(file, texto)
  const saida = [`incidente registrado: ${entrada.id} (${entrada.date}) em ${file}`]
  if (rec.ids.length) saida.push(`RECORRENTE: ${rec.ids.join(', ')}`)
  if (rec.recurrence >= 2) saida.push('harness-postmortem: proponha mudanca de guarda/hook (1-5 linhas)')
  return { entrada, ...rec, file, saida: saida.join('\n') }
}

/** Reads `--nome value` from the args list (the same shape as tars.mjs' `argValue`). */
export function argValue(list, name) {
  const i = list.indexOf(name)
  return i === -1 ? null : list[i + 1]
}

export function format(r) {
  return r.saida
}

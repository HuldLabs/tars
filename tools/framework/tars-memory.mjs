#!/usr/bin/env node
// `tars memory audit` — the SOURCE of each operational memory fact becomes data and the
// audit enforces the three ways a proof dies (TARS-CONSUME slice 4, item 1; source
// `/workspace/.cache/tars-fabber/RELATORIO.md` item 10 and farmega.v2 memory
// `.ai/scripts/memory_integrity.py` + `memory_runtime.audit_memory_integrity`, HEAD 617239d).
//
// WHY IT EXISTS: `source_refs` is already a schema field, but the gate only checks that the
// PATH exists. A fact may point to `arquivo.md:12`, the file gets rewritten and
// line 12 turns into something else — the fact stays TRUE in the text and FALSE in the proof. The three
// failure modes this audit names:
//   MISSING — the file vanished (dead ref);
//   ANCHOR  — the anchor (`#ancora`) no longer exists in the file;
//   DRIFT   — the snippet changed: the recorded short hash does not match the current snippet's hash.
//
// REF FORMAT (SchemaKey `source_refs`, each item a string):
//   `arquivo.md:12`                       — line 12 (the hash covers that line);
//   `arquivo.md:12-15`                    — line range;
//   `arquivo.md#ancora`                   — markdown anchor (`## Ancora`);
//   `arquivo.md:12#SHA`                   — line 12 + short snippet hash (proof);
//   `repo:path.md:12`                     — FEDERATED fact: the proof lives in the origin repo
//                                           (no local file to check -> NOT judged).
//
// GRADUAL MIGRATION (owner's decision): an entry with a hash in NO ref = WARNING (counts in the
// report, does not fail); with a hash, the snippet must match — if it does not, it is DRIFT and fails.
// So the old memory comes in little by little, and the new one is born proven.
//
// Usage:
//   node tools/framework/tars-memory.mjs audit [--file <jsonl>] [--json] [--root <dir>]
//   tars memory audit [--file <jsonl>] [--json]
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** How many sha256 hash characters enter the ref (`arquivo.md:12#a1b2c3d4`). */
export const HASH_LEN = 8

/** Short hash of a snippet: sha256 of the normalized bytes (no `\r`, no space at the edges). */
export function trechoHash(texto) {
  return crypto.createHash('sha256').update(String(texto ?? '').replace(/\r/g, '').trim()).digest('hex').slice(0, HASH_LEN)
}

/**
 * Parse of ONE ref. Returns `{ repo, file, linha, fim, ancora, hash }` — absent fields
 * as undefined. Never throws: a malformed ref comes back with `erro` (the audit reports it).
 */
export function parseRef(ref) {
  const s = String(ref ?? '').trim()
  if (!s) return { erro: 'ref vazia' }
  // `repo:caminho` — the repo `:` has no `/` nor extension before it. A LOCAL
  // path never has `:` before the first `/` (there is no drive letter here).
  let repo
  let resto = s
  const mRepo = /^([a-z0-9_.-]+):(.*)$/i.exec(s)
  if (mRepo) {
    repo = mRepo[1]
    resto = mRepo[2]
  }
  // `#ancora` or `#hash`: the last `#` separates. An anchor starts with a letter; a hash is HASH_LEN hex.
  let ancora
  let hash
  const iHash = resto.lastIndexOf('#')
  if (iHash !== -1) {
    const sufixo = resto.slice(iHash + 1)
    resto = resto.slice(0, iHash)
    if (new RegExp(`^[0-9a-f]{${HASH_LEN}}$`).test(sufixo)) hash = sufixo
    else ancora = sufixo
  }
  // `:line` or `:line-end`: the LAST `:` that is followed only by digits (and an optional `-digits`).
  let linha
  let fim
  const mLin = /:(\d+)(?:-(\d+))?$/.exec(resto)
  if (mLin) {
    linha = Number(mLin[1])
    fim = mLin[2] ? Number(mLin[2]) : undefined
    resto = resto.slice(0, mLin.index)
  }
  if (repo && !resto) return { erro: `ref de repo sem caminho: '${s}'` }
  return { repo, file: resto, linha, fim, ancora, hash }
}

/**
 * Lines 1..n of the text. Absent `fim` = only the line. The SNIPPET is the text of those lines
 * (the hash covers exactly what was cited — changing the target changes the hash).
 */
export function trechoDe(texto, linha, fim) {
  const linhas = String(texto).split(/\r?\n/)
  if (!Number.isFinite(linha)) return null
  const de = linha - 1
  const ate = Number.isFinite(fim) ? fim : linha
  if (de < 0 || de >= linhas.length) return null
  return linhas.slice(de, ate).join('\n')
}

/**
 * Does the anchor exist? Accepts a markdown header whose slug matches the anchor: lowercase, no
 * accent, spaces -> `-`. (`## Fechamento de sessao` -> `fechamento-de-sessao`).
 */
export function temAncora(texto, ancora) {
  const alvo = String(ancora ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  for (const l of String(texto).split(/\r?\n/)) {
    const m = /^#{1,6}\s+(.*)$/.exec(l)
    if (!m) continue
    const slug = m[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    if (slug === alvo) return true
  }
  return false
}

/**
 * Judges ONE ref against the repo. Returns `{ ref, status, motivo }` with status
 * `ok` | `aviso` | `missing` | `anchor` | `drift` | `ignorada` (federated).
 * `ler(rel)` injectable so the test does not touch the FS.
 */
export function julgaRef(ref, { root, ler } = {}) {
  const p = parseRef(ref)
  if (p.erro) return { ref, status: 'malformada', motivo: p.erro }
  // FEDERATED fact: the proof lives in the origin repo — without a local file, there is nothing to judge.
  if (p.repo) return { ref, status: 'ignorada', motivo: `fato federado (prova em '${p.repo}')` }
  if (!p.file) return { ref, status: 'malformada', motivo: 'ref sem caminho' }
  if (path.isAbsolute(p.file)) return { ref, status: 'ignorada', motivo: 'caminho absoluto' }
  const abs = path.join(root ?? process.cwd(), p.file)
  const texto = ler ? ler(p.file) : fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null
  if (texto === null) return { ref, status: 'missing', motivo: `arquivo ausente: '${p.file}'` }
  if (p.ancora !== undefined) {
    return temAncora(texto, p.ancora)
      ? { ref, status: p.hash ? 'ok' : 'aviso', motivo: p.hash ? undefined : 'sem hash do trecho (migracao)' }
      : { ref, status: 'anchor', motivo: `ancora '#${p.ancora}' nao existe em '${p.file}'` }
  }
  if (p.linha !== undefined) {
    const trecho = trechoDe(texto, p.linha, p.fim)
    if (trecho === null) return { ref, status: 'missing', motivo: `linha ${p.linha} fora de '${p.file}'` }
    if (!p.hash) return { ref, status: 'aviso', motivo: 'sem hash do trecho (migracao)' }
    const atual = trechoHash(trecho)
    return atual === p.hash
      ? { ref, status: 'ok' }
      : { ref, status: 'drift', motivo: `DRIFT em '${p.file}:${p.linha}': hash gravado ${p.hash}, atual ${atual}` }
  }
  // No line and no anchor: only the path — the basic gate (`source_ref exists`) already covers it.
  return { ref, status: 'aviso', motivo: 'ref sem linha/ancora (so o caminho)' }
}

/**
 * The audit: reads the jsonl, judges each ref of each entry and aggregates. Fails (exit != 0) when
 * there is `missing`/`anchor`/`drift`/`malformada`; an entry without a hash is WARNING, never an error.
 */
export function auditMemory(file, { root = process.cwd(), ler } = {}) {
  const linhas = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim()) : []
  const refs = []
  const porStatus = { ok: 0, aviso: 0, missing: 0, anchor: 0, drift: 0, ignorada: 0, malformada: 0 }
  let semHash = 0
  let entradas = 0
  linhas.forEach((l, i) => {
    let e
    try { e = JSON.parse(l) } catch { porStatus.malformada++; refs.push({ linha: i + 1, id: 'sem id', ref: `<linha ${i + 1} nao e' JSON>`, status: 'malformada', motivo: 'JSON invalido' }); return }
    if (!e || typeof e !== 'object' || Array.isArray(e)) return
    entradas++
    const lista = Array.isArray(e.source_refs) ? e.source_refs : []
    const comHash = lista.some((r) => parseRef(r).hash)
    if (!comHash) semHash++
    for (const r of lista) {
      const j = julgaRef(r, { root, ler })
      porStatus[j.status]++
      refs.push({ linha: i + 1, id: e.id ?? 'sem id', ...j })
    }
  })
  const falhas = refs.filter((r) => ['missing', 'anchor', 'drift', 'malformada'].includes(r.status))
  return { file, entradas, refs, porStatus, semHash, falhas, ok: falhas.length === 0 }
}

/** Short text of the report: the numbers first, what to review afterwards. */
export function format(r) {
  const c = r.porStatus
  const l = [`tars memory audit: ${r.entradas} entradas, ${r.refs.length} refs — ok ${c.ok}, missing ${c.missing}, anchor ${c.anchor}, drift ${c.drift}, malformada ${c.malformada}, federada ${c.ignorada}`]
  if (r.semHash) l.push(`  aviso: ${r.semHash} entrada(s) sem hash de trecho (migracao gradual: adicione '#<hash>')`)
  if (r.falhas.length) {
    l.push(`  ${r.falhas.length} ref(s) a revisar:`)
    for (const f of r.falhas) l.push(`    ${f.status.toUpperCase()} linha ${f.linha} (${f.id}): ${f.motivo ?? f.ref}`)
  }
  return l.join('\n')
}

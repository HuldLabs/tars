#!/usr/bin/env node
// `tars secrets` — SAFE SECRET MANIPULATION (S2b): `compare | fingerprint | set | copy |
// move | rm | scan | import` (plus the REDACTED `exec`). `tars-secrets.mjs` remains the owner of the
// vault cycle (refresh/check/rotate/token) and of the primitives this module REUSES — the
// single wrapper (`roda`/`spawnOp`), the decryption, the vault env, the item write.
//
// What holds here, without exception:
//   1. ONE address parser (`parseEndereco`) for the four origins/destinations.
//   2. A secret NEVER goes through argv (`ps` exists): it comes from hidden stdin, from a 0600 file or from
//      another address — and `op` only sees a file PATH, never the value.
//   3. `compare` is in CONSTANT TIME and the verdict is only `igual`/`diferente` — neither the
//      length, nor a prefix, nor the value leave.
//   4. Nothing local changes before the destination CONFIRMS (reads back and compares in memory).
//   5. Every operation leaves a trace in `<dir>/audit.log` (JSONL 0600): actor, command, addresses,
//      names, result. NEVER a value — nor a secret fingerprint.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { actor } from './tars-actor.mjs'
import { findSecretsIds } from './secrets-patterns.mjs'
import { filtraMapa,
  AMBIENTE_ACUSADO,
  ErroConfig,
  comTmp,
  decifraMapa,
  editaItemNoCofre,
  envDoCofre,
  envDoFilho,
  exec,
  partesRef,
  perguntaTty,
  leOculto,
  podeAbrirCofre,
  protegeArquivo,
  registra,
  roda,
  spawnOp,
  validaRef,
} from './tars-secrets.mjs'

// --- ADDRESS: ONE parser only ---------------------------------------------------------
//
// Four forms, and the TYPE it decides is what the rest of the module consults — no call
// site looks at the string prefix again (R3). `op://` requires the FIELD (without it there is nothing to
// read nor where to write); the rest of the format already comes checked by `partesRef`.
export const TIPOS = ['cofre', 'file', 'env', 'cache']

/** An invalid address is NEVER echoed: the argument may be the secret in the wrong place. */
export function parseEndereco(bruto) {
  const s = String(bruto ?? '')
  if (s.startsWith('op://')) {
    const { item, campo } = partesRef(s)
    return { tipo: 'cofre', bruto: s, ref: s, item, campo }
  }
  if (s.startsWith('file:')) {
    const caminho = s.slice('file:'.length)
    if (!caminho) throw new ErroConfig('[secrets] endereco `file:` sem caminho')
    return { tipo: 'file', bruto: s, caminho: path.resolve(caminho) }
  }
  if (s.startsWith('env:')) {
    const nome = s.slice('env:'.length)
    if (!NOME.ok.test(nome)) throw new ErroConfig('[secrets] endereco `env:` com nome invalido (valor deliberadamente NAO ecoado)')
    return { tipo: 'env', bruto: s, nome }
  }
  if (s.startsWith('cache:')) {
    const nome = s.slice('cache:'.length)
    if (!NOME.ok.test(nome)) throw new ErroConfig('[secrets] endereco `cache:` com nome invalido (valor deliberadamente NAO ecoado)')
    return { tipo: 'cache', bruto: s, nome }
  }
  throw new ErroConfig(
    '[secrets] endereco invalido (use `op://cofre/item/campo`, `file:<caminho>`, `env:<NOME>` ou `cache:<NOME>`; valor deliberadamente NAO ecoado)',
  )
}

const NOME = { ok: /^[A-Za-z_][A-Za-z0-9_]*$/ }

/** The vault ITEM (`op://cofre/item`) — without a field. A malformed ref is not echoed. */
export function validaItem(ref) {
  const m = /^op:\/\/([^/]+)\/([^/]+)$/.exec(validaRef(ref))
  if (!m) throw new ErroConfig('[secrets] o item e\' `op://cofre/item` (sem campo atras; o campo e\' o NOME de cada linha)')
  return `op://${m[1]}/${m[2]}`
}

/**
 * The address label for message and audit: the ADDRESS, never the value. The vault without a field
 * (the ITEM address that `rm` accepts) comes out without the trailing slash — `op://v/i/null` would lie.
 */
export const rotula = (end) =>
  end.tipo === 'cofre'
    ? end.campo
      ? `${end.item}/${end.campo}`
      : end.item
    : end.tipo === 'file'
      ? end.caminho
      : `${end.tipo}:${end.nome}`

// --- FILE READ: 0600/0400, or the win32 ACL ---------------------------------
//
// A secret file readable by the whole group is not a secret file. On Windows
// `chmod` protects nothing, so what rules is the ACL — and only the owner's GRANT counts: an
// INHERITED entry (`(I)`) is not his choice and refusing it would make the command useless in
// any normal profile folder.
export function exigeRestrito(caminho, { fs: fsm = fs } = {}) {
  if (process.platform !== 'win32') {
    const modo = fsm.statSync(caminho).mode & 0o777
    if (modo !== 0o600 && modo !== 0o400) {
      throw new ErroConfig(`[secrets] ler ${caminho} exige modo 0600/0400 (esta' ${modo.toString(8)}): restrinja antes`)
    }
    return
  }
  const r = spawnSync('icacls', [caminho], { encoding: 'utf8' })
  if (r.status !== 0) throw new ErroConfig(`[secrets] nao consegui ler a ACL de ${caminho}`)
  const eu = os.userInfo().username.toLowerCase()
  // The file path OPENS the output and comes glued to the FIRST ace (`<caminho> USER:(F)`):
  // dropping the whole line would throw away exactly the owner's grant. The path goes out first.
  for (const linha of (r.stdout || '').split(caminho).join('').split(/\r?\n/)) {
    const l = linha.trim()
    if (!l || !l.includes(':')) continue
    const principal = l.split(':')[0].trim().split('\\').pop().toLowerCase()
    if (!principal || principal === eu || l.includes('(I)')) continue
    throw new ErroConfig(`[secrets] ler ${caminho} exige ACL so' do usuario — '${principal}' tambem tem acesso`)
  }
}

/** Reads a secret file (0600/0400) and returns the text. */
export function leArquivoRestrito(caminho, { fs: fsm = fs } = {}) {
  if (!fsm.existsSync(caminho)) throw new ErroConfig(`[secrets] arquivo ausente: ${caminho}`)
  exigeRestrito(caminho, { fs: fsm })
  return fsm.readFileSync(caminho, 'utf8')
}

/** ATOMIC 0600 write: the destination file never exists half-written. */
export function gravaArquivoRestrito(caminho, conteudo) {
  fs.mkdirSync(path.dirname(caminho), { recursive: true, mode: 0o700 })
  const tmp = `${caminho}.novo`
  fs.writeFileSync(tmp, conteudo, { mode: 0o600 })
  protegeArquivo(tmp)
  fs.renameSync(tmp, caminho)
}

/** The `op read --out-file` — NEVER stdout (a value in a pipe leaks into the caller's log). */
function leCofre(cfg, ref, env) {
  return comTmp('valor', '', (f) => {
    const r = spawnOp(['read', '--out-file', f, ref], envDoCofre(cfg, env))
    if (r.status !== 0) {
      throw new ErroConfig(`[secrets] o 1Password nao entregou ${ref}: ${(r.stderr || r.error?.message || '').trim()}`)
    }
    // `op read` appends ONE \n to the field value; without removing it, a `set` followed by a read
    // would compare a value with itself + \n and the vault would be blamed for writing it wrong.
    return fs.readFileSync(f, 'utf8').replace(/\r?\n$/, '')
  })
}

/** The cache MAP, decrypted ONCE per invocation (only when some address asks for it). */
const cacheDe = (cfg, memo) => (memo.v ??= decifraMapa(cfg))

function leEndereco(end, cfg, ctx) {
  if (end.tipo === 'cofre') return leCofre(cfg, end.ref, ctx.env)
  if (end.tipo === 'file') return leArquivoRestrito(end.caminho)
  if (end.tipo === 'env') {
    const v = ctx.env[end.nome]
    if (v === undefined) throw new ErroConfig(`[secrets] \`env:${end.nome}\` nao esta' no ambiente`)
    return v
  }
  const mapa = cacheDe(cfg, ctx)
  if (mapa[end.nome] === undefined) throw new ErroConfig(`[secrets] \`cache:${end.nome}\` nao esta' no cache — rode \`tars secrets refresh\``)
  return mapa[end.nome]
}

// --- WRITE --------------------------------------------------------------------------
//
// Two destination rules, and both BIT: `env:` and `cache:` as DESTINATION are refused with
// the right output in the message. A value pushed into the persistent environment (rc/profile/HKCU/
// runtime.env) becomes a second source of truth that nobody revokes — the vault stops being the
// only path. And the cache is DERIVED: writing it by hand would leave it out of sync with the
// vault until the next refresh.
function gravaEndereco(end, valor, cfg, ctx) {
  if (end.tipo === 'cofre') return editaItemNoCofre(cfg, end.ref, valor, ctx.env)
  if (end.tipo === 'file') return gravaArquivoRestrito(end.caminho, valor)
  if (end.tipo === 'cache') {
    throw new ErroConfig(`[secrets] \`cache:${end.nome}\` e' DERIVADO e so' serve de ORIGEM — grave no cofre e rode \`tars secrets refresh\``)
  }
  throw new ErroConfig(
    `[secrets] destino \`env:${end.nome}\` PROIBIDO em copy/move/set: ambiente persistente (rc/profile/HKCU/runtime.env) e' segunda fonte de verdade — grave no cofre ou num \`file:\``,
  )
}

// --- COMPARE --------------------------------------------------------------------------
/**
 * CONSTANT-TIME comparison. The length is NOT consulted first: both sides are
 * padded up to the LARGEST of them and `timingSafeEqual` runs over the pair — an `a.length !== b.length`
 * at the top would return immediately and the response time would tell the size of someone else's secret. The
 * length still enters the verdict (otherwise `ab` and `ab\0` would be equal), but AFTER the
 * compare, as one more bit.
 */
export function comparaValores(a, b) {
  const A = Buffer.from(String(a), 'utf8')
  const B = Buffer.from(String(b), 'utf8')
  const n = Math.max(A.length, B.length)
  const pa = Buffer.alloc(n)
  const pb = Buffer.alloc(n)
  A.copy(pa)
  B.copy(pb)
  return crypto.timingSafeEqual(pa, pb) && A.length === B.length
}

/** `compare` — prints ONLY `igual`/`diferente`; exit 0/1. */
export function cmdCompare(rest, ctx) {
  const [a, b] = rest
  if (!a || !b) throw new ErroConfig('uso: tars secrets compare <endereco> <endereco>')
  const endA = parseEndereco(a)
  const endB = parseEndereco(b)
  const igual = comparaValores(leEndereco(endA, ctx.cfg, ctx), leEndereco(endB, ctx.cfg, ctx))
  audit(ctx, { comando: 'compare', enderecos: [rotula(endA), rotula(endB)], resultado: igual ? 'igual' : 'diferente' })
  return { saida: igual ? 'igual' : 'diferente', status: igual ? 0 : 1 }
}

// --- FINGERPRINT ----------------------------------------------------------------------
/**
 * `fingerprint` — ONLY the PUBLIC identity of a key: the age recipient (`age-keygen -y`) or
 * the fingerprint of the public key derived from an SSH key. Anything else REFUSES: there is no
 * "fingerprint" of a password, and inventing one (a hash, a size) would publish a secret
 * checking oracle — for that the `compare` exists.
 */
export function fingerprintDe(valor) {
  const s = String(valor)
  if (/AGE-SECRET-KEY-1/.test(s)) {
    return comTmp('age.key', `${s.trim()}\n`, (f) => ({ tipo: 'age', identidade: roda('age-keygen', ['-y', f]).stdout.trim() }))
  }
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s)) {
    return comTmp('id.key', `${s.trim()}\n`, (f) => {
      const pub = roda('ssh-keygen', ['-y', '-f', f])
      if (pub.status !== 0 || !pub.stdout.trim()) {
        throw new ErroConfig(`[secrets] nao consegui derivar a publica da chave SSH: ${(pub.stderr || '').trim()}`)
      }
      const lf = spawnSync('ssh-keygen', ['-lf', '-'], { input: pub.stdout, encoding: 'utf8' })
      if (lf.status !== 0 || !lf.stdout.trim()) throw new ErroConfig('[secrets] `ssh-keygen -lf` nao devolveu a impressao')
      return { tipo: 'ssh', identidade: lf.stdout.trim() }
    })
  }
  throw new ErroConfig('[secrets] sem identidade publica; use compare')
}

/** `fingerprint <endereco>` — vault origin goes through `op read --out-file` (tmp 0600), never stdout. */
export function cmdFingerprint(rest, ctx) {
  const [a] = rest
  if (!a) throw new ErroConfig('uso: tars secrets fingerprint <endereco>')
  const end = parseEndereco(a)
  const fp = fingerprintDe(leEndereco(end, ctx.cfg, ctx))
  audit(ctx, { comando: 'fingerprint', enderecos: [rotula(end)], resultado: fp.tipo })
  return { saida: fp.identidade, status: 0 }
}

// --- SET / COPY / MOVE ----------------------------------------------------------------
/** `set` — writes to the VAULT. OWNER's (TTY): it is a human hand writing, not automation. */
export function cmdSet(rest, ctx) {
  const pos = rest.filter((a) => !a.startsWith('--'))
  const ref = pos[0]
  if (!ref) throw new ErroConfig('uso: tars secrets set <op://cofre/item/campo> [--from-file <arq 600>] [--from <endereco>]')
  const end = parseEndereco(ref)
  if (end.tipo !== 'cofre') throw new ErroConfig('[secrets] `set` grava no COFRE: o endereco tem de ser `op://cofre/item/campo`')
  exigeDono(ctx.cfg, ctx)
  const arq = valorDe(rest, '--from-file')
  const de = valorDe(rest, '--from')
  if (arq && de) throw new ErroConfig('[secrets] use UM caminho de valor: `--from-file` ou `--from`')
  let valor
  if (arq) valor = leArquivoRestrito(path.resolve(arq))
  else if (de) valor = leEndereco(parseEndereco(de), ctx.cfg, ctx)
  else valor = ctx.le('tars secrets set: cole o VALOR (nao aparece no terminal): ')
  if (!valor) throw new ErroConfig('[secrets] valor VAZIO — nada foi gravado')
  registraEmMemoria(valor)
  gravaEndereco(end, valor, ctx.cfg, ctx)
  // The re-read is the only way to know the vault kept what was sent — `op` accepting
  // the template does not prove the value. A failure here does NOT undo (there is no transaction between us and it).
  const volta = leCofre(ctx.cfg, end.ref, ctx.env)
  if (!comparaValores(volta, valor)) {
    throw new ErroConfig(`[secrets] o cofre nao devolveu o valor gravado em ${end.item} (campo ${end.campo}) — confira o item`)
  }
  audit(ctx, { comando: 'set', enderecos: [rotula(end)], resultado: 'ok' })
  return { saida: `tars secrets set: ${end.item}/${end.campo} atualizado`, status: 0 }
}

/**
 * `copy` — reads `a`, writes `b` and CONFIRMS with `compare` reading `b` back. `move` is the same
 * with the source `rm` AFTER the confirmation: a failed compare preserves the source (never deletes the
 * only place where the value exists).
 */
export function cmdCopy(rest, ctx) {
  const [a, b] = rest.filter((x) => !x.startsWith('--'))
  if (!a || !b) throw new ErroConfig('uso: tars secrets copy <origem> <destino>')
  return copia(a, b, ctx, 'copy')
}

export function cmdMove(rest, ctx) {
  const [a, b] = rest.filter((x) => !x.startsWith('--'))
  if (!a || !b) throw new ErroConfig('uso: tars secrets move <origem> <destino>')
  const r = copia(a, b, ctx, 'move')
  const end = parseEndereco(a)
  apaga(end, ctx, { confirmado: true })
  audit(ctx, { comando: 'move', enderecos: [rotula(end), rotula(parseEndereco(b))], resultado: 'ok' })
  return r
}

function copia(a, b, ctx, comando) {
  const o = parseEndereco(a)
  const d = parseEndereco(b)
  if (o.tipo === 'cofre' && d.tipo === 'cofre' && o.bruto === d.bruto) {
    throw new ErroConfig(`[secrets] ${comando} com a MESMA origem e destino (${rotula(o)})`)
  }
  const valor = leEndereco(o, ctx.cfg, ctx)
  registraEmMemoria(valor)
  gravaEndereco(d, valor, ctx.cfg, ctx)
  const volta = leEndereco(d, ctx.cfg, ctx)
  if (!comparaValores(volta, valor)) {
    throw new ErroConfig(`[secrets] o destino ${rotula(d)} nao confirma o que foi gravado — a origem NAO foi tocada`)
  }
  audit(ctx, { comando, enderecos: [rotula(o), rotula(d)], resultado: 'ok' })
  return { saida: `tars secrets ${comando}: ${rotula(o)} -> ${rotula(d)} (confirmado)`, status: 0 }
}

// --- RM -------------------------------------------------------------------------------
/** `rm <endereco>` — [s/N] showing ONLY the address; never the value. */
export function cmdRm(rest, ctx) {
  const bruto = rest.filter((x) => !x.startsWith('--'))[0]
  // `rm` on the vault is per ITEM: `op item delete --archive` archives the WHOLE item, so an
  // address WITH a field would promise deleting only the field and archive the whole item. The parser of the
  // four forms requires the field (the other operations are PER FIELD); here the ITEM is read by
  // `enderecoDoItem`, which reuses `validaItem` — the same validator as `import` (R3). All the rest
  // (`file:`, `env:`, `cache:`) follows the normal parser.
  return apaga(String(bruto ?? '').startsWith('op://') ? enderecoDoItem(bruto) : parseEndereco(bruto), ctx, {})
}

/**
 * The ITEM address (`op://cofre/item`) — the only vault form that `rm` accepts. With a field
 * behind it, REFUSES: archiving the whole item because of one field is more than what was asked, and the
 * message says the right address. The value is never echoed.
 */
export function enderecoDoItem(bruto) {
  const s = String(bruto ?? '')
  const m = /^op:\/\/([^/]+)\/([^/]+)(?:\/(.+))?$/.exec(s)
  if (!m) throw new ErroConfig('[secrets] endereco `op://` invalido (use `op://cofre/item`; valor deliberadamente NAO ecoado)')
  if (m[3]) throw new ErroConfig('[secrets] rm do cofre arquiva o item INTEIRO; use `op://cofre/item` (sem o campo)')
  const item = validaItem(s)
  return { tipo: 'cofre', bruto: s, ref: item, item, campo: null }
}

function apaga(end, ctx, { confirmado }) {
  const onde = ctx.em
  if (end.tipo === 'cache') {
    throw new ErroConfig(`[secrets] \`cache:${end.nome}\` e' DERIVADO — rode \`tars secrets refresh\` (ou apague o cache) para ele sumir`)
  }
  if (end.tipo === 'cofre') {
    if (!confirmado && !ctx.confirma(`tars secrets rm: ARQUIVAR o item ${end.item} no 1Password?\n`)) return cancelado('rm')
    const r = spawnOp(['item', 'delete', '--archive', end.item], envDoCofre(ctx.cfg, ctx.env))
    if (r.status !== 0) {
      throw new ErroConfig(`[secrets] o 1Password nao arquivou ${end.item}: ${(r.stderr || r.error?.message || '').trim()}`)
    }
    audit(ctx, { comando: 'rm', enderecos: [rotula(end)], resultado: 'arquivado' })
    return { saida: `tars secrets rm: ${end.item} ARQUIVADO no 1Password (nada foi apagado de vez)`, status: 0 }
  }
  if (end.tipo === 'file') {
    if (!confirmado && !ctx.confirma(`tars secrets rm: apagar o arquivo ${end.caminho}?\n`)) return cancelado('rm')
    fs.rmSync(end.caminho, { force: true })
    audit(ctx, { comando: 'rm', enderecos: [rotula(end)], resultado: 'apagado' })
    return { saida: `tars secrets rm: ${end.caminho} apagado`, status: 0 }
  }
  // `env:` — the process does not clean itself here (the parent's environment cannot be mutated); what is
  // removed is the persistent LINE. Without a file given, the Windows registry is the win32
  // target; outside it there is nowhere to remove, and the error says which path to inform.
  if (onde) return removeLinhaDeEnv(onde, end.nome, ctx, { confirmado })
  if (process.platform === 'win32') {
    if (!confirmado && !ctx.confirma(`tars secrets rm: remover ${end.nome} de HKCU\\Environment?\n`)) return cancelado('rm')
    const r = spawnSync('reg', ['delete', 'HKCU\\Environment', '/v', end.nome, '/f'], { encoding: 'utf8' })
    if (r.status !== 0) throw new ErroConfig(`[secrets] nao consegui remover ${end.nome} de HKCU\\Environment`)
    audit(ctx, { comando: 'rm', nomes: [end.nome], resultado: 'registro' })
    return { saida: `tars secrets rm: ${end.nome} removido de HKCU\\Environment`, status: 0 }
  }
  throw new ErroConfig(`[secrets] remover \`env:${end.nome}\` exige \`--em <arquivo>\` (rc/profile): nao ha' ambiente persistente padrao aqui`)
}

const cancelado = (comando) => ({ saida: `tars secrets ${comando}: cancelado (nada foi tocado)`, status: 0 })

/**
 * Removes the assignment LINE from the rc/profile. The write is ATOMIC (tmp in the SAME directory +
 * rename): the owner's file holds until the rename, with no window where it is half-written — and without
 * the `.tars-bak` copy that only existed to cover that window. The original's MODE is the tmp's:
 * an rc 0644 rewritten 0600 would be a permission change nobody asked for.
 */
export function removeLinhaDeEnv(arquivo, nome, ctx, { confirmado } = {}) {
  // The name goes INTERPOLATED into the RegExp right below: without this check, a `.*` would match the
  // first line of the file and `rm` would delete what nobody asked for. `NOME` is the SAME
  // validator as `parseEndereco` (R3) — and the value is deliberately NOT echoed.
  if (!NOME.ok.test(nome)) throw new ErroConfig('[secrets] nome invalido para `rm env:` (valor deliberadamente NAO ecoado)')
  const caminho = path.resolve(arquivo)
  if (!fs.existsSync(caminho)) throw new ErroConfig(`[secrets] arquivo ausente: ${caminho}`)
  const txt = fs.readFileSync(caminho, 'utf8')
  // The separator is DETECTED and preserved: rewriting a CRLF profile into LF would touch the whole
  // file (dirty diff) because of one removed line.
  const crlf = txt.includes('\r\n')
  const linhas = txt.split(/\r?\n/)
  const re = new RegExp(`^\\s*(?:export\\s+)?${nome}\\s*=`)
  const alvo = linhas.findIndex((l) => re.test(l))
  if (alvo === -1) throw new ErroConfig(`[secrets] '${nome}' nao esta' declarado em ${caminho}`)
  if (!confirmado && !ctx.confirma(`tars secrets rm: remover ${nome} de ${caminho}:${alvo + 1}?\n`)) return cancelado('rm')
  const tmp = `${caminho}.tars-rm`
  fs.rmSync(tmp, { force: true }) // leftover of an rm killed midway does not dictate the next one's mode
  fs.writeFileSync(tmp, linhas.filter((_, i) => i !== alvo).join(crlf ? '\r\n' : '\n'), { mode: fs.statSync(caminho).mode & 0o777 })
  fs.renameSync(tmp, caminho)
  audit(ctx, { comando: 'rm', nomes: [nome], resultado: `linha ${alvo + 1} em ${caminho}` })
  return { saida: `tars secrets rm: ${nome} removido de ${caminho}:${alvo + 1}`, status: 0 }
}

// --- IMPORTS --------------------------------------------------------------------------
/** The `.env`: `NOME=VALOR` per line; comment and empty line out. */
export function leEnv(txt) {
  const pares = []
  for (const linha of String(txt).split(/\r?\n/)) {
    const l = linha.trim()
    if (!l || l.startsWith('#')) continue
    const i = l.indexOf('=')
    if (i <= 0) continue
    const nome = l.slice(0, i).trim()
    const valor = l.slice(i + 1).trim().replace(/^["']|["']$/g, '')
    if (!NOME.ok.test(nome)) continue
    pares.push([nome, valor])
  }
  return pares
}

/**
 * `import <arquivo .env>` — OWNER's. Each `NOME=VALOR` becomes a FIELD of the item, checked with
 * `compare` one by one. Two exclusions, and both for a reason: a comment is not data, and a value
 * that is a PLACEHOLDER (`op://...`, `{{ ... }}`) is not a secret — writing `op://x/y/z` as the field
 * value would turn the vault into an echo of the template. The source is not touched.
 */
export function cmdImport(rest, ctx) {
  const arq = rest.filter((a) => !a.startsWith('--'))[0]
  const item = valorDe(rest, '--item')
  if (!arq || !item) throw new ErroConfig('uso: tars secrets import <arquivo .env> --item <op://cofre/item>')
  // The ITEM, not an address: without a field behind it (the field is the NAME of each `.env` line, and
  // `parseEndereco` requires one — that is why here the check is the item format's).
  const endItem = { tipo: 'cofre', item: validaItem(item) }
  exigeDono(ctx.cfg, ctx)
  const pares = leEnv(leArquivoRestrito(path.resolve(arq))).filter(([, v]) => !/^op:\/\/|\{\{/.test(v))
  if (!pares.length) throw new ErroConfig(`[secrets] nenhum \`NOME=VALOR\` aproveitavel em ${arq}`)
  const nomes = pares.map(([n]) => n)
  if (!ctx.confirma(`tars secrets import: gravar ${pares.length} campo(s) em ${endItem.item}: ${nomes.join(' ')}\n`)) {
    return cancelado('import')
  }
  for (const [nome, valor] of pares) {
    registraEmMemoria(valor)
    const ref = `${endItem.item}/${nome}`
    editaItemNoCofre(ctx.cfg, ref, valor, ctx.env, { criar: true })
    if (!comparaValores(leCofre(ctx.cfg, ref, ctx.env), valor)) {
      throw new ErroConfig(`[secrets] o cofre nao devolveu o valor gravado em ${endItem.item} (campo ${nome})`)
    }
  }
  audit(ctx, { comando: 'import', enderecos: [endItem.item], nomes, resultado: 'ok' })
  return { saida: pares.map(([n]) => `${n}=${endItem.item}/${n}`).join('\n'), status: 0 }
}

// --- SCAN -----------------------------------------------------------------------------
/**
 * `scan` — looks for a secret where it should NOT be. Reports ONLY `arquivo:linha` (or
 * `local`) + the pattern NAME/ID: the found snippet NEVER appears, not even truncated — a transcript
 * line is exactly the place where the value is, and citing it would be the leak the
 * command exists to find. Exit != 0 when it finds one.
 *
 * The detection has two sources (R3): the patterns of `secrets-patterns.mjs` (the SAME list as the
 * pre-commit) and the cache VALUES, decrypted ONCE and compared in memory.
 */
export const ONDES = ['ambiente', 'rc', 'winreg', 'historico', 'transcripts', 'git', 'templates']

export function acusa(linha, valores) {
  const ids = findSecretsIds(linha) // the ID (stable, for machines) — not the human label
  for (const [nome, v] of valores) if (linha.includes(v)) ids.push(`cache:${nome}`)
  return [...new Set(ids)]
}

/** Reads a file line by line in STREAMING: a transcript `.jsonl` goes over 100MB. */
async function varreArquivo(arquivo, fn) {
  const rl = createInterface({ input: fs.createReadStream(arquivo, { encoding: 'utf8' }), crlfDelay: Infinity })
  let n = 0
  try {
    for await (const linha of rl) {
      n++
      fn(linha, n)
    }
  } catch {
    return n // unreadable file midway (permission, file disappearing): what already went through counts
  }
  return n
}

/** The AI session `*.jsonl` under `dir` (recursive), without following symbolic links. */
function jsonlsDe(dir, saida = []) {
  let nomes
  try {
    nomes = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return saida
  }
  for (const e of nomes) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) jsonlsDe(p, saida)
    else if (e.isFile() && e.name.endsWith('.jsonl')) saida.push(p)
  }
  return saida
}

/** `op://` outside the whole value of `KEY=`, and `{{ }}` on a `*_REF`/`*_FILE` line. */
const REF_INTEIRA = /^\s*[A-Z_][A-Z0-9_]*\s*=\s*"?op:\/\/[^"\r\n]+"?\s*$/
const TEMPLATE_REF = /^\s*[A-Z_][A-Z0-9_]*_(REF|FILE)\s*=/

export async function cmdScan(rest, ctx) {
  const alvos = valoresDe(rest, '--onde')
  const quer = (n) => alvos.length === 0 || alvos.includes(n)
  const achados = []
  const marca = (local, id) => achados.push({ local, id })
  // A scan step that did NOT run (gitleaks missing/unreadable report) cannot become
  // silence: it becomes a warning in the output — and, with an explicit `--onde git`, fails the command.
  const avisos = []
  const avisa = (motivo) => avisos.push(motivo)

  let mapa = {}
  if (fs.existsSync(ctx.cfg.cache_file)) {
    try {
      mapa = decifraMapa(ctx.cfg)
    } catch {
      mapa = {} // an unreadable cache cannot blind the scan: the patterns still hold
    }
  }
  const valores = Object.entries(mapa)
    .map(([k, v]) => [k, String(v)])
    .filter(([, v]) => v.length >= 8)

  if (quer('ambiente')) {
    const nomes = [...new Set([...AMBIENTE_ACUSADO, ...nomesDoTemplate(ctx.cfg)])]
    for (const n of nomes) if (ctx.env[n]) marca('local', n)
  }

  if (quer('rc')) {
    const casa = ctx.home
    const perfis = ['.bashrc', '.profile', '.zshrc'].map((f) => path.join(casa, f))
    const ps = process.platform === 'win32' ? path.join(ctx.env.APPDATA || '', 'Microsoft', 'Windows', 'PowerShell', 'Microsoft.PowerShell_profile.ps1') : null
    for (const f of [...perfis, ps].filter(Boolean)) {
      if (!fs.existsSync(f)) continue
      await varreArquivo(f, (l, n) => acusaLinha(f, n, l, valores, marca))
    }
  }

  if (quer('winreg') && process.platform === 'win32') {
    const r = spawnSync('reg', ['query', 'HKCU\\Environment'], { encoding: 'utf8' })
    if (r.status === 0) {
      for (const l of (r.stdout || '').split(/\r?\n/)) {
        // `reg query` returns `    NOME    REG_SZ    valor` — the whole LINE is the target (the
        // value is in it), but what comes out is only the NAME on the left.
        if (acusaLinha('', 0, l, valores, () => {}).length) marca('local', l.trim().split(/\s{2,}/)[0])
      }
    }
  }

  if (quer('historico')) {
    const hist = [path.join(ctx.home, '.bash_history'), path.join(ctx.home, '.zsh_history')]
    if (process.platform === 'win32') {
      hist.push(path.join(ctx.env.APPDATA || '', 'Microsoft', 'Windows', 'PowerShell', 'PSReadLine', 'ConsoleHost_history.txt'))
    }
    for (const f of hist) {
      if (!fs.existsSync(f)) continue
      await varreArquivo(f, (l, n) => acusaLinha(f, n, l, valores, marca))
    }
  }

  if (quer('transcripts')) {
    const raizes = [path.join(ctx.home, '.claude', 'projects'), path.join(ctx.home, '.local', 'share', 'opencode')]
    for (const raiz of raizes) {
      for (const f of jsonlsDe(raiz)) {
        await varreArquivo(f, (l, n) => acusaLinha(f, n, l, valores, marca))
      }
    }
  }

  if (quer('git')) {
    // `gitleaks git` (not reimplemented) with `--redact`: the report JSON is the only place
    // where the finding appears with the value, and `--redact` replaces the value with `REDACTED` already in
    // gitleaks' own output — without it the report would be a clear-text copy of the secret on
    // disk. It is born in the SAME 0700 tmp with the refresh's `TMP_PREFIX` (`comTmp`), so a scan
    // killed midway falls into `reapResiduo` like any other clear-text residue.
    comTmp('gitleaks.json', '', (rel) => {
      const r = roda('gitleaks', ['git', '--no-banner', '--redact', '--report-format', 'json', '--report-path', rel], { cwd: ctx.cwd, env: ctx.env })
      if (r.error?.code === 'ENOENT') return avisa('git: PULADO (gitleaks ausente)')
      // Empty = gitleaks never got to generate the report (cwd without repo, execution error).
      if (!fs.existsSync(rel) || !fs.statSync(rel).size) return avisa('git: PULADO (relatorio ilegivel)')
      let achadosGitleaks
      try {
        achadosGitleaks = JSON.parse(fs.readFileSync(rel, 'utf8'))
      } catch {
        // Never a mute `catch {}`: a report that does not read is a step that did NOT run (R4).
        return avisa('git: PULADO (relatorio ilegivel)')
      }
      for (const f of achadosGitleaks || []) marca(`${f.File}:${f.StartLine}`, f.RuleID)
    })
  }

  if (quer('templates')) {
    const tpls = [ctx.cfg.template, ...globTpl(ctx.cwd)].filter((f, i, a) => f && fs.existsSync(f) && a.indexOf(f) === i)
    for (const f of tpls) {
      await varreArquivo(f, (l, n) => {
        if (l.includes('op://') && !REF_INTEIRA.test(l)) marca(`${f}:${n}`, 'op:// fora de `KEY=`')
        else if (/\{\{/.test(l) && TEMPLATE_REF.test(l)) marca(`${f}:${n}`, '`{{ }}` em `*_REF`/`*_FILE`')
      })
    }
  }

  audit(ctx, { comando: 'scan', resultado: achados.length ? `${achados.length} achado(s)` : avisos.length ? `${avisos.length} aviso(s)` : 'limpo' })
  const linhas = []
  if (achados.length) {
    linhas.push(`tars secrets scan: ${achados.length} achado(s) (o valor NAO e' exibido)`)
    linhas.push(...achados.map((a) => `  ${a.local}  ${a.id}`))
  } else {
    linhas.push(avisos.length ? `tars secrets scan: limpo (com ${avisos.length} aviso(s))` : 'tars secrets scan: limpo')
  }
  linhas.push(...avisos.map((a) => `  ${a}`))
  return { saida: linhas.join('\n'), status: achados.length || (avisos.length && alvos.includes('git')) ? 1 : 0 }
}

/** Marks ONE finding on a file line — and the only way to cite arquivo:linha. */
function acusaLinha(arquivo, n, linha, valores, marca) {
  const ids = acusa(linha, valores)
  if (ids.length) marca(`${arquivo}:${n}`, ids.join(','))
  return ids
}

/** The NAMES declared in the template (`KEY=...`): the ones `check` flags in the environment. */
function nomesDoTemplate(cfg) {
  try {
    return fs
      .readFileSync(cfg.template, 'utf8')
      .split(/\r?\n/)
      .map((l) => /^\s*([A-Z_][A-Z0-9_]*)\s*=/.exec(l)?.[1])
      .filter(Boolean)
  } catch {
    return []
  }
}

function globTpl(dir) {
  try {
    return fs.globSync('**/*.tpl', { cwd: dir }).map((f) => path.join(dir, f))
  } catch {
    return []
  }
}

// --- EXEC WITH REDACTION -----------------------------------------------------------------
/**
 * THE REDACTOR: a ROLLING buffer the size of the LARGEST known value. Without it, a value split
 * between two pipe `data` events would pass whole — each half, alone, matches nothing. The
 * rule is to never emit a COMPLETE value: what leaves is the snippet BEFORE the first value that
 * would end inside the cut, and the rest waits for the next piece. The minimum size of 8
 * characters is the same floor as the rest of the module: below that there is no entropy, and masking
 * every occurrence of `x` would mutilate the output without hiding any secret.
 */
/**
 * The forms in which a value leaves without being equal to it: the tool prints repr/JSON (`\\n`
 * escaped), a PEM line, the glued body or base64. Only the literal let the key through
 * (Homelab, 02/11).
 */
export function variantes(valor) {
  const s = String(valor)
  const t = s.replace(/\r\n/g, '\n').trimEnd()
  const escapa = (x) => JSON.stringify(x).slice(1, -1)
  const out = [s, t, escapa(s), escapa(t), Buffer.from(s).toString('base64'), Buffer.from(t).toString('base64')]
  const linhas = t.split('\n').map((l) => l.trim()).filter((l) => l.length >= 16)
  if (t.includes('\n')) out.push(...linhas, linhas.join(''), t.replace(/\n/g, '\\r\\n'))
  return out
}

export function redator(valores = []) {
  const alvos = [...new Set(valores.flatMap(variantes).filter((v) => v.length >= 8))].sort((a, b) => b.length - a.length)
  const segura = alvos.length ? Math.max(...alvos.map((v) => v.length)) - 1 : 0
  let buf = ''
  const mascara = (t) => {
    let out = t
    for (const v of alvos) out = out.split(v).join('***')
    return out
  }
  return {
    empurra(pedaco) {
      buf += pedaco
      let saida = ''
      for (;;) {
        const corte = buf.length - segura
        if (corte <= 0) break
        // The accounting is over the STREAM, not the piece: a value whose start left in one piece and
        // the end in the next is still whole in the concatenation of what the owner sees. That is why
        // what matters is not "fits in the cut" but "STARTS before it" — whatever starts before
        // pushes the cut back, otherwise a piece of the value would leave.
        let achou = -1
        let achouLen = 0
        for (const v of alvos) {
          const i = buf.indexOf(v)
          if (i !== -1 && i < corte && (achou === -1 || i < achou)) {
            achou = i
            achouLen = v.length
          }
        }
        // No whole value in the buffer: the safe prefix leaves and the tail (smaller than the LARGEST value)
        // waits — it is what stitches the value split between two pieces.
        if (achou === -1) {
          saida += mascara(buf.slice(0, corte))
          buf = buf.slice(corte)
          break
        }
        // With the whole value at hand there is nothing to wait for: mask and CONSUME its snippet,
        // otherwise the buffer would get stuck on it and grow without ever emitting anything again.
        saida += `${mascara(buf.slice(0, achou))}***`
        buf = buf.slice(achou + achouLen)
      }
      return saida
    },
    fim() {
      const saida = mascara(buf)
      buf = ''
      return saida
    },
  }
}

/**
 * `exec` with redaction. Output TTY WITHOUT `--redact` inherits as always (the owner is watching, the
 * terminal is his). Outside that — pipe, CI, or `--redact` requested — the child's output goes through
 * a pipe and every cache value becomes `***`.
 */
export function execRedigido(cfg, argv, { env = process.env, redact = false, ttySaida = process.stdout.isTTY, spawnFn = spawn, saida = process.stdout, erro = process.stderr, only = null } = {}) {
  if (!argv.length) throw new ErroConfig('uso: tars secrets exec -- <cmd> [args]')
  if (!fs.existsSync(cfg.cache_file)) {
    throw new ErroConfig(`[secrets] cache ausente em ${cfg.cache_file} — rode \`tars secrets refresh\``)
  }
  const mapa = decifraMapa(cfg)
  if (ttySaida && !redact) return exec(cfg, argv, { env, only })
  return new Promise((resolve, reject) => {
    const filho = spawnFn(argv[0], argv.slice(1), { stdio: ['inherit', 'pipe', 'pipe'], env: envDoFilho(filtraMapa(mapa, only), { env, cfg }), shell: false })
    const rOut = redator(Object.values(mapa))
    const rErr = redator(Object.values(mapa))
    filho.stdout.setEncoding('utf8')
    filho.stderr.setEncoding('utf8')
    filho.stdout.on('data', (c) => {
      const s = rOut.empurra(c)
      if (s) saida.write(s)
    })
    filho.stderr.on('data', (c) => {
      const s = rErr.empurra(c)
      if (s) erro.write(s)
    })
    filho.on('error', (e) => reject(new ErroConfig(`[secrets] nao consegui executar '${argv[0]}': ${e.message}`)))
    filho.on('close', (code) => {
      const s1 = rOut.fim()
      if (s1) saida.write(s1)
      const s2 = rErr.fim()
      if (s2) erro.write(s2)
      resolve({ status: code ?? 1 })
    })
  })
}

function cmdExec(rest, ctx) {
  // `exec` flags only before the command: after it, everything is an argument of the child.
  let i = 0
  let redact = false
  let only = null
  for (; i < rest.length; i++) {
    if (rest[i] === '--redact') redact = true
    else if (rest[i] === '--only') {
      only = String(rest[++i] ?? '').split(',').filter(Boolean)
      if (!only.length) throw new ErroConfig('uso: tars secrets exec --only A,B -- <cmd>')
    } else break
  }
  const limpo = rest[i] === '--' ? rest.slice(i + 1) : rest.slice(i)
  return execRedigido(ctx.cfg, limpo, { env: ctx.env, redact, saida: ctx.saida, erro: ctx.erro, only })
}

// --- AUDITORIA ------------------------------------------------------------------------
/**
 * The operation trail in `<dir>/audit.log` (JSONL 0600). What goes in is what is NOT a secret:
 * when, who (actor), which command, which addresses/names and the result. Never a value — nor a
 * fingerprint, which would be a secret checking oracle on top of a file that the
 * user might commit by mistake.
 */
export function audit(ctx, { comando, enderecos = [], nomes = [], resultado }) {
  const f = path.join(ctx.cfg.dir, 'audit.log')
  const novo = !fs.existsSync(f)
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  // The actor comes from the caller's ENV (`ctx.env`). `actor({})` would always answer 'human' — and the
  // trail would say the owner did what the agent did, lying exactly where it exists to
  // tell who acted.
  fs.appendFileSync(f, `${JSON.stringify({ ts: new Date().toISOString(), ator: actor({ env: ctx.env }), comando, enderecos, nomes, resultado })}\n`, { mode: 0o600 })
  if (novo) protegeArquivo(f)
}

// --- COLAS ----------------------------------------------------------------------------
/** `--nome <v>` (repetivel). */
function valoresDe(list, nome) {
  const out = []
  for (let i = 0; i < list.length; i++) if (list[i] === nome && list[i + 1]) out.push(list[i + 1])
  return out
}

/** `--nome <v>` (o primeiro). */
const valorDe = (list, nome) => valoresDe(list, nome)[0] ?? null

/** `set`/`import` are the OWNER's: `source=owner`, TTY and a human hand (the agent does not write to the vault). */
function exigeDono(cfg, ctx) {
  if (cfg.source !== 'owner') {
    throw new ErroConfig(`[secrets] comando do dono: \`source=owner\` (esta' '${cfg.source}') — a automacao le', nao escreve`)
  }
  podeAbrirCofre(cfg, { env: ctx.env, tty: ctx.tty })
}

/** Every value that went through here enters the stderr/error redaction (`registra`, from the owner). */
function registraEmMemoria(valor) {
  registra(valor)
  return valor
}

/** The subcommands of THIS module — the CLI dispatcher consults this list, not a loose `if`. */
export const SUBCOMANDOS = ['compare', 'fingerprint', 'set', 'copy', 'move', 'rm', 'scan', 'import', 'exec']

/**
 * The OWNER module of the subcommand: the CLI only calls; the judgment stays here. The function is deliberately NOT
 * `async`: only `scan` and `exec` return a promise (both wait for real I/O), and
 * wrapping the others in an `async` would make a `run().saida` — as the CLI and the tests read —
 * become `undefined` without anyone noticing.
 */
export function run({
  sub,
  rest = [],
  cfg,
  env = process.env,
  tty = process.stdin.isTTY,
  confirma = perguntaTty,
  le = leOculto,
  cwd = process.cwd(),
  home = os.homedir(),
  em = null,
  saida = process.stdout,
  erro = process.stderr,
} = {}) {
  const ctx = { cfg, env, tty, confirma, le, cwd, home, em, saida, erro }
  if (sub === 'compare') return cmdCompare(rest, ctx)
  if (sub === 'fingerprint') return cmdFingerprint(rest, ctx)
  if (sub === 'set') return cmdSet(rest, ctx)
  if (sub === 'copy') return cmdCopy(rest, ctx)
  if (sub === 'move') return cmdMove(rest, ctx)
  if (sub === 'rm') return cmdRm(rest, ctx)
  if (sub === 'scan') return cmdScan(rest, ctx)
  if (sub === 'import') return cmdImport(rest, ctx)
  if (sub === 'exec') return cmdExec(rest, ctx)
  throw new ErroConfig(`uso: tars secrets <${SUBCOMANDOS.join('|')}> (recebi '${sub ?? ''}')`)
}

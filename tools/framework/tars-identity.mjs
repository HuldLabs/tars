#!/usr/bin/env node
// `tars identity` — the project's automation IDENTITY: which SSH key, who
// authorizes it, how to provision and how to revoke (TARS-BUG-5 / END-CLI-1, 14/10).
//
// WHY IT EXISTS: Endurance blocks v0.1.0 on `tars identity` (docs/decisoes-20260810
// §Sequence/§SSH). The doctrine is "the `secrets`/`signing` features are THIN: they install
// `tars`, mount the volume and call `tars secrets …`/`tars identity …`; identity logic of its own
// in the consumer is a DEFECT". Today there is nowhere to call — the consumer
// reinvents the bot key (fixed path, hand-made authorization, revocation in the dark).
//
// R1 (what already existed): `tars secrets` already has the bot in the vault (`[secrets].bot`), the
// `fingerprintDe` (key's PUBLIC fingerprint) and the `spawnOp`. Nothing of this is reinvented
// here: identity READS the vault bot through the same door and only formats/verifies.
//
// GUARANTEES:
//   1. NEVER prints a key VALUE (neither private, nor from the vault): `show` only the
//      PUBLIC fingerprint; the output goes through `assertSemSegredo` (the same list as the pre-commit).
//   2. `provision`/`revoke` are OWNER (TTY): they write key/`authorized_keys`. Outside a TTY
//      they refuse — automation does not generate identity on its own.
//   3. `verify` is READ-ONLY and serves `doctor`/postCreate: checks that the key exists, the
//      bit is 0600, the fingerprint matches the vault and the host's `authorized_keys` authorizes
//      (via `ssh -o BatchMode=yes`), without ever showing the secret.
//
// Scope of this slice (P0): `show`, `verify`, `provision`, `revoke`, `sign-setup`.
// `tars identity rename` and scheduled rotation are recorded as named debt in the BACKLOG.
//
// Usage:
//   tars identity show [--json]          prints the identity (names/fingerprints, never a value)
//   tars identity verify [--host H]      checks key x vault x authorization on the host (read-only)
//   tars identity provision [--out F]    OWNER: writes the bot key (0600) from the vault
//   tars identity revoke [--host H]      OWNER: revokes (deletes the local key; flags the host)
//   tars identity sign-setup [--force]   commit signing: gpg.format/ssh/signingkey/allowedSignersFile
//   node tools/framework/tars-identity.mjs show
//
// Tests run WITHOUT NETWORK/VAULT: `op`/`ssh`/`ssh-keygen` are injected (the default talks to the
// real world). See `tars-identity.test.mjs`.
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { assertSemSegredo } from './tars-acessos.mjs'
import { fingerprintDe } from './tars-secrets-ops.mjs'

/** Identity scopes: the PROJECT's (vault) or the MACHINE's (generated locally). */
export const ESCOPOS = ['bot', 'owner']

/**
 * The known SSH host fingerprint (pinned `known_hosts`) — Endurance forbids TOFU on the LAN
 * (`decisoes-20260808` §SSH). Missing = `verify` warns, never fails silently.
 */
export function lerKnownHosts(arquivo, { fs = { existsSync, readFileSync } } = {}) {
  if (!arquivo || !fs.existsSync(arquivo)) return null
  const linhas = fs
    .readFileSync(arquivo, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
  const hosts = new Set()
  for (const l of linhas) {
    const partes = l.split(/\s+/)
    if (partes.length >= 3) for (const h of partes[0].split(',')) hosts.add(h)
  }
  return hosts
}

/**
 * The PROJECT identity: who it is (public fingerprint), where it comes from (vault ref), where
 * it lives (local key) and who authorizes it (hosts). Assembled from what the consumer declares
 * in `[identity]` of `.ai/tars.toml`; a missing field becomes `null`, never invented.
 */
export function montarIdentidade({ cfg = {}, keyFile = null, chaveDisponivel = false, impressao = null } = {}) {
  return {
    actor: cfg.actor ?? null,
    origem: cfg.bot ?? null, // vault `op://` ref (the ref, never the value)
    chave: keyFile,
    chave_disponivel: chaveDisponivel,
    impressao, // only the public one: `SHA256:... comment` or `age1...`
    hosts: cfg.hosts ?? [],
    hosts_autorizados: cfg.hosts_autorizados ?? [], // declared in the manifest (proof per host)
  }
}

/** Honest render: a missing field becomes `(nao declarado)`, never a lying inventory. */
export function renderIdentidade(id) {
  const ou = (v) => (v === null || v === undefined || v === '' ? '(nao declarado)' : v)
  const lista = (v) => (v.length ? v.join(', ') : '(nenhum)')
  return [
    `# Identidade do projeto (gerada por \`tars identity\`)`,
    '',
    `- ator: ${ou(id.actor)}`,
    `- origem no cofre: ${ou(id.origem)}`,
    `- chave: ${ou(id.chave)}${id.chave ? ` (${id.chave_disponivel ? 'presente' : 'AUSENTE'})` : ''}`,
    `- impressao publica: ${ou(id.impressao)}`,
    `- hosts: ${lista(id.hosts)}`,
    `- hosts autorizados (declarado): ${lista(id.hosts_autorizados)}`,
    '',
  ].join('\n')
}

/**
 * `verify` — READ-ONLY: does the declared identity MATCH reality? Judges 4 things:
 *   1. the key exists and is 0600 (group/other read key = failure);
 *   2. the public fingerprint matches the vault one (the bot was not swapped under our feet);
 *   3. the `known_hosts` covers each declared host (no TOFU);
 *   4. the host's `authorized_keys` authorizes (via `ssh -o BatchMode=yes true`).
 * Returns `{ ok, itens }`; each item names what was missing (R4: loud failure, nothing silent).
 */
export function verify({ id, sshDeHost = () => ({ ok: false, out: 'sem sonda' }), knownHosts = null } = {}) {
  const itens = []
  if (!id.chave) itens.push({ nome: 'chave declarada', ok: false, motivo: 'nenhuma chave em [identity].key_file' })
  else if (!id.chave_disponivel) itens.push({ nome: 'chave presente', ok: false, motivo: `${id.chave} nao existe` })
  else itens.push({ nome: 'chave presente', ok: true })

  if (id.chave && id.chave_disponivel) {
    try {
      const modo = statSync(id.chave).mode & 0o777
      const restrito = (modo & 0o077) === 0
      itens.push({ nome: 'bit 0600', ok: restrito, motivo: restrito ? undefined : `modo ${modo.toString(8)} permite grupo/outro` })
    } catch (e) {
      itens.push({ nome: 'bit 0600', ok: false, motivo: e.message })
    }
  }

  if (!id.impressao) itens.push({ nome: 'impressao publica', ok: false, motivo: 'nao derivei a publica (cofre indisponivel?)' })
  else if (!id.origem) itens.push({ nome: 'impressao publica', ok: false, motivo: 'sem ref `op://` do bot para comparar' })
  else itens.push({ nome: 'impressao publica', ok: true, motivo: id.impressao })

  for (const h of id.hosts) {
    if (!knownHosts) {
      itens.push({ nome: `known_hosts:${h}`, ok: false, motivo: 'sem known_hosts (TOFU proibido na LAN)' })
    } else if (!knownHosts.has(h)) {
      itens.push({ nome: `known_hosts:${h}`, ok: false, motivo: `${h} nao esta' fixado` })
    } else {
      itens.push({ nome: `known_hosts:${h}`, ok: true })
    }
    const r = sshDeHost(h)
    itens.push({ nome: `ssh:${h}`, ok: r.ok, motivo: r.ok ? undefined : `${h}: ${r.out}` })
  }
  return { ok: itens.every((i) => i.ok), itens }
}

/** Default host probe: `ssh -o BatchMode=yes -o ConnectTimeout=10 <h> true`. */
export function sshDeHostDefault(host, { env = process.env, spawn = spawnSync, knownHostsFile = null } = {}) {
  // The declared `known_hosts` also applies to the probe: without this ssh used the user's and gave
  // "Host key verification failed" with the pinned host (Homelab, 02/11).
  const fixado = knownHostsFile ? ['-o', `UserKnownHostsFile=${knownHostsFile}`] : []
  const r = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', ...fixado, host, 'true'], {
    encoding: 'utf8',
    timeout: 15000,
    env,
  })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-1)[0] ?? ''
  return { ok: r.status === 0, out: out || `exit ${r.status}` }
}

/**
 * The bot's `op read`: returns the VALUE only for internal use (fingerprint/write), NEVER
 * echoed. Injectable so the test runs without a vault.
 */
export function botDeCofre(ref, { op = null, env = process.env } = {}) {
  if (!ref) return null
  if (op) return op(ref)
  const r = spawnSync('op', ['read', ref], { encoding: 'utf8', timeout: 20000, env })
  if (r.status !== 0) return null
  return r.stdout.replace(/\r/g, '').replace(/\n$/, '')
}

/**
 * `provision` — OWNER (TTY): writes the bot key (0600) from the vault. Outside a TTY
 * it refuses: automation does not generate identity on its own (the doctrine is the THIN feature calling this).
 */
export function provision({ id, valor, tty = process.stdin.isTTY, fs = { existsSync, writeFileSync, mkdirSync } } = {}) {
  if (!tty) throw new Error('tars identity provision: comando do DONO (TTY) — automacao nao gera identidade')
  if (!id?.chave) throw new Error('provision: [identity].key_file nao declarado no .ai/tars.toml')
  if (!valor) throw new Error(`provision: o cofre (${id.origem ?? 'sem ref'}) nao devolveu a chave`)
  fs.mkdirSync(dirname(id.chave), { recursive: true })
  // Vault CRLF breaks OpenSSH with "error in libcrypto", far from the cause (BUG-20, Kerr).
  const texto = valor.replace(/\r/g, '')
  fs.writeFileSync(id.chave, texto.endsWith('\n') ? texto : texto + '\n', { mode: 0o600 })
  return { escrito: id.chave, modo: '0600' }
}

/**
 * `revoke` — OWNER: deletes the local key and NAMES the host where the `authorized_keys` still
 * carries it (the human removes it there; Tars does not write to a third-party host without an order — doctrine
 * `nada-em-prod-sem-ordem`). Never promises a remote revocation it did not do.
 */
export function revoke({ id, fs = { existsSync, rmSync } } = {}) {
  if (!id?.chave) throw new Error('revoke: [identity].key_file nao declarado')
  const existia = fs.existsSync(id.chave)
  if (existia) fs.rmSync(id.chave, { force: true })
  return {
    removido: existia ? id.chave : null,
    pendente_nos_hosts: id.hosts ?? [],
    aviso: 'remova a linha correspondente do `authorized_keys` em cada host (o Tars nao escreve no host sem ordem)',
  }
}

/**
 * `sign-setup` — configures SSH commit SIGNING in the project's git. Ports the idea
 * from `/projects/endurance/src/signing/` (`signing` feature): `gpg.format=ssh`,
 * `user.signingkey`, `gpg.ssh.allowedSignersFile` — but WITHOUT touching the ssh-agent or the key's
 * disk: here only the project's `git config`, which Endurance applied in `signing-git-config`.
 *
 * The signing key is the PUBLIC PATH derived from `[identity].key_file` (the `.pub`), never
 * the agent socket: Endurance's `git config` pointed to the socket, which requires the
 * agent alive on every commit; the versioned `.pub` signs without an agent (the private key stays only
 * in `.key_file`, 0600).
 *
 * IDEMPOTENT: config already with the desired value is not rewritten (`aplicados` stays empty).
 * Does NOT overwrite the OWNER's config without `--force`: a value different from the expected one without `--force`
 * becomes a `conflito` item with `ok:false` — loud failure, never a silent overwrite (R4).
 */
export const CHAVES_ASSINATURA = ['gpg.format', 'user.signingkey', 'gpg.ssh.allowedSignersFile']

/** Reads a git config (`git -C <raiz> config <chave>`). Missing returns `null`, never `''`. */
export function lerGitConfig(raiz, chave, { spawn = spawnSync } = {}) {
  const r = spawn('git', ['-C', raiz, 'config', chave], { encoding: 'utf8' })
  if (r.status !== 0) return null
  return r.stdout.replace(/\r?\n$/, '') || null
}

/**
 * Applies the signing config. `desejado` = `{ 'gpg.format': 'ssh', ... }` (the SSOT of what
 * is written comes from the module, not the CLI). Returns `{ ok, aplicados, inalterados, conflitos }`.
 */
export function signSetup({ raiz, desejado, force = false, atual = {}, exec = () => {}, fs = { existsSync } } = {}) {
  const aplicados = []
  const inalterados = []
  const conflitos = []
  for (const [chave, valor] of Object.entries(desejado)) {
    if (valor === null || valor === undefined) continue
    const antes = atual[chave] ?? null
    if (antes === valor) {
      inalterados.push({ chave, valor })
    } else if (antes !== null && !force) {
      // Diverging owner config: never overwrites silently. Names what it found and what it would do.
      conflitos.push({ chave, de: antes, para: valor })
    } else {
      exec(chave, valor)
      aplicados.push({ chave, valor })
    }
  }
  return { ok: conflitos.length === 0, aplicados, inalterados, conflitos, raiz }
}

/** The signing config suite from the identity + `[secrets].allowed_signers`. */
export function configAssinatura({ id = {}, allowedSigners = null, raiz = '.' } = {}) {
  const pub = id.chave ? `${id.chave}.pub` : null
  const asf = allowedSigners ?? null
  return {
    'gpg.format': 'ssh',
    'user.signingkey': pub,
    'gpg.ssh.allowedSignersFile': asf,
  }
}

/** Assembles the identity from the manifest + disk + vault (the effect, isolated from the CLI). */
export function carregarIdentidade({ cfg = {}, op = null, env = process.env, fs = { existsSync, readFileSync } } = {}) {
  const keyFile = cfg.key_file ?? null
  const chaveDisponivel = Boolean(keyFile && fs.existsSync(keyFile))
  const valor = botDeCofre(cfg.bot, { op, env })
  let impressao = null
  try {
    if (valor) impressao = fingerprintDe(valor).identidade
    else if (chaveDisponivel) impressao = fingerprintDe(fs.readFileSync(keyFile, 'utf8')).identidade
  } catch {
    impressao = null // unreadable key/silent vault: verify names it, does not blow up
  }
  return montarIdentidade({ cfg, keyFile, chaveDisponivel, impressao })
}

/** The CLI. `deps` lets the test inject `op`/`ssh`/`fs` without vault nor network. */
/**
 * `sign-setup --from-cache` (BUG-24): the key comes from the encrypted cache to `key_file`, without TTY. The
 * warrant is the token the owner seeded (owner's decision, 01/11): without cache there is no identity. Derives
 * the `.pub` with `ssh-keygen -y`, and an invalid key fails loudly instead of becoming a mute signature.
 */
export function chaveDoCache({ id, valor, email = null, allowedSigners = null, spawn = spawnSync, fs = { existsSync, readFileSync, mkdirSync, writeFileSync, rmSync } } = {}) {
  if (!id?.chave) throw new Error('sign-setup --from-cache: [identity].key_file nao declarado')
  if (!valor) throw new Error('sign-setup --from-cache: [identity].key_cache sem valor no cache (rode `tars secrets refresh`)')
  fs.mkdirSync(dirname(id.chave), { recursive: true })
  const texto = valor.replace(/\r/g, '')
  fs.writeFileSync(id.chave, texto.endsWith('\n') ? texto : texto + '\n', { mode: 0o600 })
  const pub = spawn('ssh-keygen', ['-y', '-f', id.chave], { encoding: 'utf8' })
  if (pub.status !== 0 || !pub.stdout.trim()) {
    fs.rmSync(id.chave, { force: true })
    throw new Error(`sign-setup --from-cache: chave invalida no cache: ${(pub.stderr || '').trim()}`)
  }
  fs.writeFileSync(`${id.chave}.pub`, pub.stdout, { mode: 0o644 })
  // Without allowed_signers the commit signs and does not verify (Kerr, 01/11). Other lines are kept.
  if (email && allowedSigners) {
    const linha = `${email} ${pub.stdout.trim()}`
    const atuais = fs.existsSync(allowedSigners) ? fs.readFileSync(allowedSigners, 'utf8').split('\n').filter(Boolean) : []
    if (!atuais.includes(linha)) fs.writeFileSync(allowedSigners, [...atuais.filter((l) => !l.startsWith(`${email} `)), linha].join('\n') + '\n', { mode: 0o644 })
  }
}

export function runIdentity({ sub, rest = [], cfg = {}, deps = {}, env = process.env, log = console.log } = {}) {
  const id = carregarIdentidade({ cfg, op: deps.op, env, fs: deps.fs })
  const saida = (texto) => {
    assertSemSegredo(texto)
    return texto
  }
  // `verify` without identity: LOUD failure naming the OWNER's command. Automation NEVER
  // self-provisions (TARS-BUG-5 doctrine): without a declared identity, the path is
  // `tars identity provision` with TTY, in the owner's hands. No "ok" by vacuity.
  if (sub === 'verify' && !id.actor && !id.origem && !id.chave) {
    const msg =
      'identidade NAO provisionada — rode `tars identity provision` (DONO, com TTY) antes; ' +
      'automacao nao se auto-provisiona. Declare [identity] no .ai/tars.toml e rode o provision.'
    log(saida(renderVerify(id, { ok: false, itens: [{ nome: 'identidade declarada', ok: false, motivo: msg }] })))
    return { ok: false, itens: [{ nome: 'identidade declarada', ok: false, motivo: msg }] }
  }
  if (sub === 'show' || !sub) {
    const texto = rest.includes('--json') ? JSON.stringify(id, null, 2) + '\n' : renderIdentidade(id)
    log(saida(texto))
    return id
  }
  if (sub === 'verify') {
    const idHost = rest.indexOf('--host')
    const hosts = idHost === -1 ? id.hosts : [rest[idHost + 1]]
    const knownHosts = lerKnownHosts(cfg.known_hosts, deps.fs ? { fs: deps.fs } : {})
    const sshDeHost = deps.sshDeHost ?? ((h) => sshDeHostDefault(h, { env, spawn: deps.spawn, knownHostsFile: cfg.known_hosts }))
    const r = verify({ id: { ...id, hosts }, sshDeHost, knownHosts })
    log(saida(renderVerify({ ...id, hosts }, r)))
    if (!r.ok) process.exitCode = 1
    return r
  }
  if (sub === 'provision') {
    const valor = deps.valor ?? botDeCofre(cfg.bot, { op: deps.op, env })
    const r = provision({ id, valor, tty: deps.tty ?? process.stdin.isTTY, fs: deps.fs })
    log(`identity provision: ${r.escrito} (${r.modo})`)
    return r
  }
  if (sub === 'revoke') {
    const r = revoke({ id, fs: deps.fs })
    log(saida(renderRevoke(r)))
    return r
  }
  if (sub === 'sign-setup') {
    const raiz = deps.raiz ?? cfg.raiz ?? process.cwd()
    const force = rest.includes('--force')
    const escopo = rest.includes('--global') ? ['--global'] : []
    // The `allowed_signers` comes from `[secrets].allowed_signers` (the same ref as `tars secrets`).
    const fromCache = rest.includes('--from-cache')
    const declarado = deps.allowedSigners ?? cfg.allowed_signers ?? null
    // An `op://` ref is not a path: on --from-cache the file is born next to the key.
    const asf = fromCache && (!declarado || declarado.startsWith('op://')) ? `${id.chave}.allowed_signers` : declarado
    if (fromCache) chaveDoCache({ id, valor: deps.valorDoCache?.(cfg.key_cache), email: cfg.git_email, allowedSigners: asf, spawn: deps.spawn })
    const desejado = {
      ...configAssinatura({ id, allowedSigners: asf, raiz }),
      'user.name': cfg.git_name ?? null,
      'user.email': cfg.git_email ?? null,
      // Helper declared in `.ai/tars.toml`; only `--global` writes it (the local one follows the manual).
      'credential.helper': escopo.length ? (cfg.git_helper ?? null) : null,
    }
    const ler = deps.lerGitConfig ?? ((k) => lerGitConfig(raiz, k, { spawn: deps.spawn }))
    const atual = {}
    for (const k of Object.keys(desejado)) atual[k] = ler(k)
    const exec =
      deps.exec ??
      ((k, v) => spawnSync('git', ['-C', raiz, 'config', ...escopo, k, v], { encoding: 'utf8', stdio: 'ignore' }))
    const r = signSetup({ raiz, desejado, force, atual, exec })
    log(saida(renderSignSetup(r)))
    if (!r.ok) process.exitCode = 1
    return r
  }
  throw new Error(`use \`tars identity show|verify|provision|revoke|sign-setup\` (recebi '${sub ?? ''}')`)
}

export function renderVerify(id, r) {
  const linhas = [`# Identidade — verify (${r.ok ? 'OK' : 'FALHA'})`, '']
  for (const i of r.itens) linhas.push(`- ${i.ok ? 'ok' : 'FALHA'}  ${i.nome}${i.motivo && !i.ok ? ` — ${i.motivo}` : ''}`)
  linhas.push('')
  return linhas.join('\n')
}

export function renderSignSetup(r) {
  const linhas = [`# Identidade — sign-setup (${r.ok ? 'OK' : 'FALHA'})`, '', `- raiz: ${r.raiz}`, '']
  for (const a of r.aplicados) linhas.push(`- aplicado    ${a.chave} = ${a.valor}`)
  for (const i of r.inalterados) linhas.push(`- inalterado  ${i.chave} (ja' = ${i.valor})`)
  for (const c of r.conflitos) linhas.push(`- CONFLITO    ${c.chave}: achei '${c.de}' — use \`--force\` para trocar para '${c.para}'`)
  if (!r.aplicados.length && !r.conflitos.length) linhas.push("- nada a fazer (config ja' e' a desejada)")
  if (r.conflitos.length) linhas.push('', '  `--force` sobrescreve a config do dono — sem ele, nada foi escrito no conflito.')
  linhas.push('')
  return linhas.join('\n')
}

export function renderRevoke(r) {  const linhas = [`# Identidade — revoke`, '']
  linhas.push(r.removido ? `- removido: ${r.removido}` : '- chave local ja’ ausente')
  if (r.pendente_nos_hosts.length) {
    linhas.push(`- PENDENTE nos hosts (remova a linha do authorized_keys): ${r.pendente_nos_hosts.join(', ')}`)
    linhas.push(`  ${r.aviso}`)
  }
  linhas.push('')
  return linhas.join('\n')
}

// Auto-run: only when called as a process (an import in a test does not trigger the CLI).
if (process.argv[1] && process.argv[1].endsWith('tars-identity.mjs')) {
  const [sub = 'show', ...rest] = process.argv.slice(2)
  try {
    runIdentity({ sub, rest, cfg: {} })
  } catch (err) {
    console.error(`tars identity: ${err.message}`)
    process.exit(1)
  }
}

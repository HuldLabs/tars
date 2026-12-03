#!/usr/bin/env node
// `tars secrets` — the PROJECT vault: refresh | exec | check (port of segtools'
// `secrets.mjs`, adapted: there the path was fixed, here everything comes from the `[secrets]` table of
// `.ai/tars.toml` — Tars is the catalog, the consumer is who declares).
//
// WHY IT EXISTS: today each consumer project reinvents its own vault (fixed path,
// environment variable, token in `.env`). The rule is the same everywhere — 1Password is the
// CANONICAL source, day to day reads a LOCAL ENCRYPTED CACHE (sops+age) OUTSIDE the repo — so it
// lives here, once (R3), and the consumer only DECLARES.
//
// THE THREE PARTS (and what each one does NOT do):
//   refresh  — the ONLY command that opens the vault (1Password). Writes the age key and rewrites the
//              encrypted cache from the template.
//   exec --  — decrypts the cache IN MEMORY and runs the child with the secrets in its OWN env
//              (real argv, no shell: a metacharacter is DATA, never syntax).
//   check    — does NOT open the vault: judges key (0600) x cache recipient x versioned .sops,
//              the template, whether the cache decrypts and whether the caller's environment is already dirty.
//
// THREE LAYERS, merged FIELD BY FIELD in a single place (`resolve`): (1) EMBEDDED in Tars — only
// structure, field names and LOCAL paths (`~/.config/tars/<projeto>/`, Windows
// `%APPDATA%\tars\<projeto>\`); NO `op://` ref and no identity, because identity
// does not travel in the catalog. (2) The user PROFILE, OUTSIDE the repo (`~/.config/tars/profile.toml`,
// Windows `%APPDATA%\tars\profile.toml`) — that is where the personal refs live. (3) PROJECT
// (`.ai/tars.toml [secrets]`), which overrides the profile field by field. A command that needs
// a ref that no layer declared FAILS LOUDLY naming the field (no mute fallback).
//
// NEUTRAL DEFAULTS: no "pablo" nor "dotfiles" — the project name comes from the directory.
//
// NEVER prints a secret value — not in an error, not in a log, not in a test. What comes out is the
// key NAME and the file PATH.
//
// Usage:
//   tars secrets refresh               # regenerates the key and the cache via 1Password
//   tars secrets exec -- <cmd...>      # runs <cmd> with the decrypted cache in the env
//   tars secrets check                 # judges the state (does not open the vault)
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { actor } from './tars-actor.mjs'
import { isCompiledBun } from './tars-runtime.mjs'
import { parseToml } from './tars-sync.mjs'
// The doctor's FAST scan (only env and rc) reuses the SAME patterns as `secrets scan` — a single place
// decides what is a secret (R3).
import { findSecretsIds } from './secrets-patterns.mjs'

/**
 * The helper that materializes the env RESOLVED by `op run` as JSON (port of segtools'
 * `secrets-inject.mjs`). NOT an entry point: whoever runs it is `op run`.
 */
const INJECT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tars-secrets-inject.mjs')
/**
 * How to re-execute the helper. In the binary, `process.execPath` is `tars` itself and the `.mjs` only
 * exists in the embedded `/$bunfs/`: running `<tars> <INJECT>` always failed (BUG-23, Kerr).
 */
export const comandoInject = (compiled = isCompiledBun()) =>
  compiled ? [process.execPath, '__secrets-inject'] : [process.execPath, INJECT]

/** The two age key scopes: the project's (comes from the vault) or the MACHINE's (generated here). */
export const ESCOPOS = ['project', 'machine']
/**
 * The `op` binary. `TARS_SECRETS_OP` is the test SEAM (same spirit as segtools'
 * `SEGTOOLS_OP_BIN`): changing PATH is not enough on Windows — libuv finds the
 * real `op.exe` before any stub `.cmd`, and the test would open the real vault.
 */
const opBin = () => process.env.TARS_SECRETS_OP || 'op'

/** WHERE the secret comes from — no fallback between the two: declaring is mandatory. */
export const FONTES = ['automation', 'owner']
/** Env vars that NEVER reach the child (nor the age identity path). */
export const ENV_PROIBIDO = ['OP_SERVICE_ACCOUNT_TOKEN', 'OP_CONNECT_HOST', 'OP_CONNECT_TOKEN', 'SOPS_AGE_KEY']

/** CONFIGURATION/environment error: loud failure (exit != 0), never "degraded mode". */
export class ErroConfig extends Error {}

// --- REDACT: the `op`/`sops` error APPEARS, the value NEVER ------------------------------
// While the process runs, some secret values are in memory (the service account token,
// the decrypted cache values, the identity in the environment). They enter here for
// one thing only: if one of them reappears in a tool's stderr, it comes out as `***`. It is NOT a
// read or log list — nothing is printed FROM it.
const conhecidos = new Set()
/**
 * Registers a value for redaction. The 4-character floor is not aesthetics: below that the
 * value has no entropy (an `x`, a `1`) and replacing every occurrence would mutilate the message
 * without hiding any secret.
 */
export function registra(v) {
  if (typeof v === 'string' && v.length >= 4) conhecidos.add(v)
}
/** Replaces every known secret value with `***`. Used in stderr and in error messages. */
export function redige(texto = '') {
  let out = String(texto)
  for (const s of conhecidos) out = out.split(s).join('***')
  return out
}

/**
 * Every reference that goes to `op` must be `op://...` and is checked HERE, before the
 * spawn. An invalid reference is NOT echoed: the argument may be the secret in the wrong place,
 * and the error message cannot become the leak it denounces.
 */
export function validaRef(ref) {
  if (!/^op:\/\/\S+$/.test(String(ref ?? ''))) {
    throw new ErroConfig('[secrets] referencia `op://` invalida (valor deliberadamente NAO ecoado)')
  }
  return String(ref)
}

/**
 * The ONLY path to `op` and `sops` (and `age-keygen`). Three things that cannot be
 * scattered across call sites (R3):
 *   1) every `op://` ref in argv is validated BEFORE calling;
 *   2) STDERR comes back REDACTED — the error appears, the value becomes `***`. Never `>/dev/null`, which
 *      would hide the cause along with the value. stdout is NOT redacted on purpose: it is through
 *      it that the encrypted material of `sops --encrypt` and the output of `age-keygen -y` pass;
 *      redacting there would corrupt the data (and no clear-text secret goes through stdout by design);
 *   3) no shell: real argv, nothing reinterpreted.
 */
export function roda(bin, args, { env = process.env, cwd } = {}) {
  for (const a of args) {
    if (typeof a === 'string' && /op:\/\//.test(a)) validaRef(a)
  }
  registra(env.OP_SERVICE_ACCOUNT_TOKEN)
  registra(env.SOPS_AGE_KEY)
  // `cwd` exists for one case only: `sops updatekeys` finds `.sops.yaml` by walking up from
  // the working directory (not the file's), and the re-encryption needs to find the project manifest.
  const r = spawnSync(bin, args, { env, encoding: 'utf8', ...(cwd ? { cwd } : {}) })
  if (r.stderr) r.stderr = redige(r.stderr)
  return r
}

/**
 * Calls `op`. On Windows a `.cmd`/`.bat` (shim, common when `op` comes via npm) is NOT
 * executable by CreateProcess: it needs `cmd.exe`. The real binary runs directly — only
 * the shim pays for the shell.
 */
export function spawnOp(args, env) {
  const bin = opBin()
  const viaCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)
  return viaCmd ? roda(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', bin, ...args], { env }) : roda(bin, args, { env })
}

/**
 * The config fields, with the ONLY thing that distinguishes them: `ref: true` = holds an `op://`
 * REFERENCE (identity — no embedded layer declares it); `padrao(dir)` = embedded LOCAL
 * path. The table is the SSOT of the merge: adding a field is adding a line here (R3).
 */
export const CAMPOS = {
  age_key_ref: { ref: true }, // the project's age key in the vault
  bot: { ref: true }, // the automation identity in the vault
  allowed_signers: { ref: true }, // the commit signing allowed_signers in the vault
  age_key_file: { padrao: (dir) => path.join(dir, 'age.key') },
  cache_file: { padrao: (dir) => path.join(dir, 'secrets.sops.json') },
  template: { padrao: (dir) => path.join(dir, 'secrets.tpl') },
  token_file: { padrao: (dir) => path.join(dir, 'op-token') },
  // The token expiry date (`AAAA-MM-DD`): neither ref nor path — a FACT of the token, which
  // gets the field-by-field merge for free by being in this table. Missing = `sem data` in check.
  token_expires: {},
  // HOW the identity enters the vault (`ESTRATEGIAS_COFRE`): neither ref nor path — the choice of the
  // write strategy. Missing = `template`, today's path.
  age_key_write: {},
  // How many days the cache can age before `doctor` warns (S3/dev.9). Missing = 30:
  // a cache nobody re-encrypts for a month carries the key the vault may already have swapped.
  cache_max_dias: {},
  // `git_credential` (dev.19): the NAME of the cache key that holds the PAT, and the LIST of HOSTS
  // (comma separated) to which the helper DELIVERS it. Without the list declared the helper
  // delivers to NO host — denial is the default, and one more host only enters by
  // the owner's explicit declaration. See `respostaCredential`.
  git_credential: {},
  git_hosts: {},
}

/** The layers, from weakest to strongest. The order IS the merge (field by field). */
export const CAMADAS = ['embutido', 'perfil', 'projeto']

/** The user config BASE: `TARS_SECRETS_DIR` overrides everything (the test points to a tmpfs). */
export function baseConfig({ env = process.env, platform = process.platform } = {}) {
  return (
    env.TARS_SECRETS_DIR ||
    (platform === 'win32'
      ? path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'tars')
      : path.join(os.homedir(), '.config', 'tars'))
  )
}

/**
 * Where the key, cache, template and token live when the project does not declare a path. A single
 * place (R3): the project name is the directory — no constant with a person's name.
 */
export function configDir({ project = process.cwd(), env = process.env, nome = nomeDoProjeto(project) } = {}) {
  const base = baseConfig({ env })
  const novo = path.join(base, nome)
  if (fs.existsSync(novo)) return novo
  // Whoever already had the cache by the folder (e.g. `/workspace` in the container) keeps finding it, and the
  // worktree finds the MAIN checkout's one (Kerr, 01/11: each resolved a directory).
  const pastas = [path.resolve(project), raizPrincipal(project)].filter(Boolean)
  const legado = pastas.map((p) => path.join(base, path.basename(p))).find((d) => fs.existsSync(d))
  return legado ?? novo
}

/**
 * The project name is the REPO's, not the folder's: worktree and container (`/workspace`) pointed
 * to another secrets directory (Kerr, 01/11). Order: `origin` remote, main checkout
 * root (worktree), folder.
 */
/** Root of the main checkout (in a worktree, the repo it came from); null outside git. */
export function raizPrincipal(project, { spawn = spawnSync } = {}) {
  const r = spawn('git', ['-C', project, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' })
  return r.status === 0 && String(r.stdout).trim() ? path.dirname(String(r.stdout).trim()) : null
}

export function nomeDoProjeto(project, { spawn = spawnSync } = {}) {
  const git = (...a) => {
    const r = spawn('git', ['-C', project, ...a], { encoding: 'utf8' })
    return r.status === 0 ? String(r.stdout).trim() : ''
  }
  const url = git('remote', 'get-url', 'origin')
  if (url) return path.basename(url.replace(/\/+$/, '')).replace(/\.git$/, '')
  const raiz = raizPrincipal(project, { spawn })
  if (raiz) return path.basename(raiz)
  return path.basename(path.resolve(project))
}

/** The user PROFILE: OUTSIDE the repo (the project never versions it), one per machine. */
export function perfilFile({ env = process.env, platform = process.platform } = {}) {
  return path.join(baseConfig({ env, platform }), 'profile.toml')
}

/**
 * Reads the user profile. Missing = `{}` (not an error: whoever requires a ref is the command that
 * needs it). The table lives in `[secrets]`, like the project's — so the profile can
 * grow into other sections without colliding.
 */
export function lerPerfil({ env = process.env, fs: fsm = fs } = {}) {
  const f = perfilFile({ env })
  if (!fsm.existsSync(f)) return {}
  try {
    return parseToml(fsm.readFileSync(f, 'utf8')).secrets ?? {}
  } catch (e) {
    throw new ErroConfig(`[secrets] perfil ilegivel em ${f}: ${e.message}`)
  }
}

/**
 * A ref PATTERN per PROJECT (`<campo>_pattern`): the only placeholder is `{projeto}`,
 * resolved by the project directory name. Without the placeholder the pattern does not distinguish
 * any project — all would share the SAME key, and the error would only appear far away (a
 * shared key nobody notices). That is why here it is a LOUD failure (R4).
 */
export function expandePadrao(campo, padrao, nomeProjeto) {
  if (!String(padrao).includes('{projeto}')) {
    throw new ErroConfig(
      `[secrets] o padrao do perfil precisa de {projeto}, senao todos os projetos dividem a chave (\`${campo}_pattern\`)`,
    )
  }
  return String(padrao).split('{projeto}').join(nomeProjeto)
}

/**
 * THE MERGE, field by field, in a single place. For each field the strongest layer that
 * declares it wins (projeto > perfil > embutido) and the ORIGIN (`_origem`) is recorded — it is what
 * `check` shows and what lets the missing-ref message name the three layers.
 *
 * A REF field that no layer declares READY can come from a per-project pattern
 * (`<campo>_pattern`, typically in the profile): the ref is generated with the `dir`'s `{projeto}`, and
 * the recorded origin is `perfil(padrao)` (or `projeto(padrao)`). A ready ref ALWAYS beats the
 * pattern; the project ALWAYS beats the profile.
 *
 * EXCEPTION: `key_scope=machine` IGNORES the `age_key_ref` pattern (from ANY layer). The machine's
 * key is GENERATED here — there is no ref to expand, and a pattern that only exists to name
 * a vault ref cannot become a "declaration" that `check` itself rejects later. Only a
 * READY ref (project or profile) is a declaration in machine — and `lerConfig` rejects it.
 */
function resolve(projeto, perfil, dir, nomeProjeto, key_scope) {
  const cfg = { _origem: {} }
  const camadas = [['projeto', projeto], ['perfil', perfil]]
  for (const [campo, def] of Object.entries(CAMPOS)) {
    for (const [camada, tabela] of camadas) {
      if (tabela[campo] !== undefined && tabela[campo] !== null) {
        cfg[campo] = tabela[campo]
        cfg._origem[campo] = camada
        break
      }
    }
    if (def.ref && campo === 'age_key_ref' && key_scope === 'machine' && cfg[campo] === undefined) {
      cfg._origem[campo] = 'n/a (machine)'
      continue
    }
    if (def.ref && cfg[campo] === undefined) {
      for (const [camada, tabela] of camadas) {
        const padrao = tabela[`${campo}_pattern`]
        if (padrao === undefined || padrao === null) continue
        cfg[campo] = expandePadrao(campo, padrao, nomeProjeto)
        cfg._origem[campo] = `${camada}(padrao)`
        break
      }
    }
    if (cfg[campo] === undefined && def.padrao) {
      cfg[campo] = def.padrao(dir)
      cfg._origem[campo] = 'embutido'
    }
  }
  return cfg
}

/** The field's `op://` ref, from ANY layer — missing SHOUTS naming the field. */
function exigeRef(cfg, campo, env = process.env) {
  if (!cfg[campo]) {
    throw new ErroConfig(
      `[secrets] \`${campo}\` nao declarado em nenhuma camada (${CAMADAS.join(' | ')}): declare a ref \`op://\` (ou \`${campo}_pattern\` com \`{projeto}\`) no perfil (${perfilFile({ env })}) ou no \`.ai/tars.toml [secrets]\` do projeto`,
    )
  }
  return validaRef(cfg[campo])
}

/**
 * Validates the `[secrets]` table and resolves the paths. EVERY design rule lives here (a single
 * one), and each violation SHOUTS naming what is missing (R4) — a missing `source` cannot
 * become "use whatever works".
 */
export function lerConfig(secrets = {}, { project = process.cwd(), env = process.env, perfil, identityBot = null } = {}) {
  const dir = configDir({ project, env })
  const emPerfil = perfil ?? lerPerfil({ env })
  const key_scope = secrets.key_scope ?? 'project'
  if (!ESCOPOS.includes(key_scope)) {
    throw new ErroConfig(`[secrets] key_scope invalido: '${key_scope}' (use ${ESCOPOS.join(' | ')})`)
  }
  // `source` has NO default: choosing on our own would decide whether the vault opens
  // NON-INTERACTIVELY (automation) or with the owner's hand (owner) — a decision, not a default.
  if (!secrets.source) {
    throw new ErroConfig(`[secrets] source e' OBRIGATORIO (use ${FONTES.join(' | ')}; nao ha' fallback entre as fontes)`)
  }
  if (!FONTES.includes(secrets.source)) {
    throw new ErroConfig(`[secrets] source invalido: '${secrets.source}' (use ${FONTES.join(' | ')})`)
  }
  const cfg = resolve(secrets, emPerfil, dir, path.basename(dir), key_scope)
  const sops_config = secrets.sops_config ?? null
  // The key ref comes from ANY layer (ready ref OR per-project pattern), but never from the
  // template (see `confereTemplate`).
  if (key_scope === 'project') exigeRef(cfg, 'age_key_ref', env)
  // In machine the PATTERN is ignored in the merge (see `resolve`): what remains here is an
  // EXPLICIT ref declaration (project or profile) — that one is an error, because the key is generated on the machine.
  if (key_scope === 'machine' && cfg.age_key_ref) {
    throw new ErroConfig('[secrets] key_scope=machine PROIBE age_key_ref: a chave e\' gerada NA MAQUINA, nunca lida do cofre')
  }
  // A VERSIONED `.sops.yaml` with machine scope would be a second source of truth: the
  // encryption recipe would travel in git and the local key would not explain it. Loud refusal.
  if (key_scope === 'machine' && sops_config) {
    throw new ErroConfig('[secrets] key_scope=machine PROIBE sops_config versionado (a receita mora so\' na chave gerada aqui)')
  }
  for (const campo of Object.keys(CAMPOS)) {
    if (CAMPOS[campo].ref && cfg[campo]) validaRef(cfg[campo])
  }
  // The vault write strategy is a DECLARED choice: a name outside the list would fail far away,
  // midway through the rotation, with the vault already open — so the list is checked here (R4).
  if (cfg.age_key_write && !Object.keys(ESTRATEGIAS_COFRE).includes(cfg.age_key_write)) {
    throw new ErroConfig(
      `[secrets] age_key_write invalido: '${cfg.age_key_write}' (use ${Object.keys(ESTRATEGIAS_COFRE).join(' | ')})`,
    )
  }
  // `sops_files` is the LIST of versioned files to re-encrypt in the rotation (glob, relative to the
  // PROJECT). It is neither ref nor local path: it gets its own treatment, like `sops_config`.
  const sops_files = secrets.sops_files ?? null
  const projetoAbs = path.resolve(project)
  // The `[secrets]` block that `init` writes carries the PROVENANCE: it is what lets `init`
  // see what IT already assembled, instead of comparing with the resolved config (which mixes profile and
  // patterns). It is not a behavior field: no execution path reads it.
  const gerado = secrets.gerado ?? null
  // `template` is the only field that the PROJECT table declares with its own relative path
  // (the rest of the paths only come from the embedded default, which already returns absolute): without this, a
  // `template = "config/secrets.tpl"` would depend on the working directory — it would work from the root
  // and fail from a subdirectory, far from the cause (R4). Absolute and `~` pass intact.
  if (secrets.template !== undefined && secrets.template !== null) {
    cfg.template = caminhoDoProjeto(secrets.template, projetoAbs)
  }
  // The identity bot lives in `[identity].bot`; refs said "nenhum" with it declared (Kerr, 01/11).
  if (!cfg.bot && identityBot) {
    cfg.bot = identityBot
    cfg._origem = { ...(cfg._origem ?? {}), bot: 'identity' }
  }
  return { ...cfg, key_scope, source: secrets.source, sops_config, sops_files, gerado, projeto: projetoAbs, dir }
}

/**
 * Who can open the vault. `automation` reads the service account token from the DECLARED file;
 * `owner` only the 1Password app session — and that is why it REQUIRES a human hand: with ator=agent or without
 * a TTY there is no session to use, and pretending there is would fail far from the cause (R4).
 */
export function podeAbrirCofre(cfg, { env = process.env, tty = process.stdin.isTTY } = {}) {
  if (cfg.source !== 'owner') return
  if (actor({ env }) === 'agent') {
    throw new ErroConfig('[secrets] source=owner com ator=agent: o cofre abre pela sessao do app 1Password — agente NAO abre (use source=automation)')
  }
  if (!tty) {
    throw new ErroConfig('[secrets] source=owner sem TTY: a sessao do app 1Password nao existe aqui — rode no terminal do dono (use source=automation)')
  }
}

/** The service account token: owner's file. Missing/empty = LOUD failure, never "goes on without". */
export function lerToken(cfg, { fs: fsm = fs } = {}) {
  if (!fsm.existsSync(cfg.token_file)) {
    throw new ErroConfig(
      `[secrets] token da service account ausente em ${cfg.token_file}\n` +
        `[secrets] Com source=automation ele e' o unico passo manual: deixe o token em 0400 nesse caminho.`,
    )
  }
  const token = fsm.readFileSync(cfg.token_file, 'utf8').trim()
  if (!token) throw new ErroConfig(`[secrets] token VAZIO em ${cfg.token_file}`)
  registra(token) // if `op` spits the token on stderr, it comes out as `***`
  return token
}

/**
 * The environment with which `op` is SPAWNED: SA token (automation) and Connect OUT — it FAILS
 * instead of falling back to a nonexistent Connect. In `automation` biometric unlock is
 * FORCED to `false`: there is no owner nor finger in front of the reader on this path, and leaving it
 * on would make `op` ask for a human hand — failure far from the cause. With `owner` NOTHING is forced:
 * the app session is the owner's, and biometrics is his choice.
 */
export function envDoCofre(cfg, base = process.env) {
  const env = { ...base }
  delete env.OP_CONNECT_HOST
  delete env.OP_CONNECT_TOKEN
  if (cfg.source === 'automation') {
    env.OP_SERVICE_ACCOUNT_TOKEN = lerToken(cfg)
    env.OP_BIOMETRIC_UNLOCK_ENABLED = 'false'
  }
  return env
}

/** Real 0600: on Windows the ACL rules (`chmod` from there protects nothing). */
export function protegeArquivo(file) {
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o600)
    return
  }
  const r = spawnSync('icacls', [file, '/inheritance:r', '/grant:r', `${os.userInfo().username}:F`], { encoding: 'utf8' })
  if (r.status !== 0) {
    throw new ErroConfig(`[secrets] nao consegui restringir a ACL de ${file}: ${(r.stderr || r.error?.message || '').trim()}`)
  }
}

/** The age key recipient (`age-keygen -y`) — what sops uses to encrypt the cache. */
export function recipient(keyFile) {
  const r = roda('age-keygen', ['-y', keyFile])
  if (r.status !== 0 || !r.stdout.trim()) {
    throw new ErroConfig(`[secrets] nao consegui derivar o recipient de ${keyFile}: ${(r.stderr || r.error?.message || '').trim()}`)
  }
  return r.stdout.trim()
}

/**
 * The scope key. `machine`: generated HERE and, if it already exists, not redone (the local key is the
 * source — reopening the vault for it would be the second source of truth). `project`: comes from the vault and
 * is read ON EVERY refresh run — `existsSync` does NOT apply here: the key in 1Password may
 * have been swapped (rotation, another machine), and an early return would keep the cache encrypted for a
 * recipient that no longer exists — failure far from the cause, on the next decryption.
 *
 * `op read` writes to a 0600 TEMP file next to the key and only the rename (if ok) replaces it:
 * the current key never vanishes nor is left half-written if `op` fails.
 */
function garanteChave(cfg, env = process.env) {
  if (cfg.key_scope === 'machine') {
    if (fs.existsSync(cfg.age_key_file)) return
    fs.mkdirSync(path.dirname(cfg.age_key_file), { recursive: true, mode: 0o700 })
    // `age-keygen` inherits the umask: the 0600 is explicit right after.
    const r = roda('age-keygen', ['-o', cfg.age_key_file])
    if (r.status !== 0) {
      throw new ErroConfig(`[secrets] age-keygen nao gerou a chave da maquina em ${cfg.age_key_file}: ${(r.stderr || r.error?.message || '').trim()}`)
    }
    protegeArquivo(cfg.age_key_file)
    return
  }
  fs.mkdirSync(path.dirname(cfg.age_key_file), { recursive: true, mode: 0o700 })
  // `--out-file`, NEVER stdout (segtools' ADR-013): key material in a pipe leaks into the
  // log of whoever called `op`. The ref comes from one of the LAYERS — `validaRef` already checked it.
  validaRef(cfg.age_key_ref)
  const tmp = `${cfg.age_key_file}.novo`
  fs.rmSync(tmp, { force: true }) // leftover of a refresh killed midway does not contaminate the reader
  try {
    const r = spawnOp(['read', '--out-file', tmp, cfg.age_key_ref], envDoCofre(cfg, env))
    if (r.status !== 0 || !fs.existsSync(tmp)) {
      throw new ErroConfig(
        `[secrets] o 1Password nao entregou a chave age (${cfg.age_key_ref}) em ${cfg.age_key_file}: ${(r.stderr || r.error?.message || '').trim()}`,
      )
    }
    protegeArquivo(tmp)
    fs.renameSync(tmp, cfg.age_key_file) // ATOMIC swap: the current key only goes when the new one is in hand
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }
}

/**
 * The template is an `op run` env-file: the ONLY place for a secret is `KEY=op://...` — the ref
 * as the WHOLE VALUE of an assignment. NOT `{{ op://... }}` (`op run --env-file` delivers
 * to the child the literal WITH the braces, not the value) nor `# op://...` in a comment: `op run`
 * resolves ANY `op://` in the file, so a comment would become one more secret in the
 * encrypted material. And if the template cites the age KEY ref, the key goes into the cache. All REJECT.
 * Only an assignment `op://` counts — the other lines (comment without ref, `KEY=x` without op://)
 * pass. The message cites line and NAME, never the value.
 */
export function confereTemplate(cfg, { fs: fsm = fs } = {}) {
  if (!fsm.existsSync(cfg.template)) return { ok: false, detalhe: `ausente: ${cfg.template}` }
  const txt = fsm.readFileSync(cfg.template, 'utf8')
  const linhas = txt.split(/\r?\n/)
  // `export KEY=...` refused: the `op run` env-file has ONE format (KISS) — `KEY=valor`. An
  // `export` would work by accident in `op run` and lie about the format everywhere else.
  const iExport = linhas.findIndex((l) => /^\s*export\s+\S/.test(l))
  if (iExport !== -1) {
    return { ok: false, detalhe: `linha ${iExport + 1}: \`export\` nao e' aceito — use \`KEY=op://...\` (o env-file do \`op run\` tem formato unico)` }
  }
  // `KEY=op://...`: whole value, optionally quoted; the rest of the line (to the end) may
  // have spaces — a 1Password field may be called that (`op://v/i/private key`).
  const refValida = /^\s*[A-Z_][A-Z0-9_]*\s*=\s*"?op:\/\/[^"\r\n]+"?\s*$/
  let achadas = 0
  for (let i = 0; i < linhas.length; i++) {
    const refs = (linhas[i].match(/op:\/\//g) || []).length
    if (refs === 0) continue
    achadas += refs
    if (!refValida.test(linhas[i])) {
      const nome = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(linhas[i])?.[1]
      return {
        ok: false,
        detalhe: `linha ${i + 1}${nome ? ` (\`${nome}\`)` : ''}: \`op://\` so' vale como valor inteiro de \`KEY=op://...\` — nem em comentario, nem no meio do valor, nem dentro de \`{{ }}\``,
      }
    }
    if (refs > 1) return { ok: false, detalhe: `linha ${i + 1}: mais de uma \`op://\` — cada linha e' uma chave` }
  }
  if (cfg.age_key_ref && txt.includes(cfg.age_key_ref)) {
    return { ok: false, detalhe: 'o template cita a ref da CHAVE age — ela vem so\' do manifesto' }
  }
  return { ok: true, detalhe: `${achadas} referencia(s) \`op://\` no formato \`KEY=op://...\`` }
}

/** ATOMIC write (tmp + rename) and 0600: the cache never exists half-written. */
function gravaCache(destino, conteudo) {
  fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 })
  const tmp = `${destino}.novo`
  fs.writeFileSync(tmp, conteudo, { mode: 0o600 })
  protegeArquivo(tmp)
  fs.renameSync(tmp, destino)
}

// The PID in the name of the clear-text dir is what lets the NEXT refresh decide whether a dir
// was left by a process that already died — without guessing age and without deleting the dir of a
// concurrent refresh (which would be alive, and whose material would be truncated midway).
const TMP_PREFIX = (pid) => `tars-secrets-${pid}-`
const TMP_NOME = /^tars-secrets-(\d+)-/

/**
 * Reaps the clear text a PREVIOUS refresh left behind (port of segtools'
 * `reapResiduo`). It exists because the refresh's `finally` does NOT run when the process is killed midway
 * (`kill -9`, OOM, container reboot): the material would stay in tmp BEYOND the owner's lifetime.
 * The decision is by PID, not by age: a dir whose PID still exists may be being written
 * NOW. A name outside the pattern (old scheme, without PID) is NOT touched — it is unknown whose it is,
 * and deleting another process's dir is worse than leaving one extra file.
 */
export function reapResiduo(dir, { fs: fsm = fs } = {}) {
  let nomes
  try {
    nomes = fsm.readdirSync(dir)
  } catch {
    return // dir unavailable: there is no residue to clean
  }
  for (const n of nomes) {
    const m = TMP_NOME.exec(n)
    if (!m || Number(m[1]) === process.pid) continue
    let vivo = true
    try {
      process.kill(Number(m[1]), 0) // signal 0 = only checks whether it exists
    } catch (e) {
      vivo = e.code === 'EPERM' // EPERM = it exists, but it is not ours
    }
    if (vivo) continue
    fsm.rmSync(path.join(dir, n), { recursive: true, force: true })
  }
}

/**
 * `refresh` — the only one that opens the vault. Order: who can open (owner/automation) -> template
 * -> key -> `op run` of the template -> sops -e to the recipient -> cache. `op`/`sops` errors
 * APPEAR redacted (no `>/dev/null 2>&1` hiding the cause).
 */
export function refresh(cfg, { env = process.env, tty = process.stdin.isTTY } = {}) {
  podeAbrirCofre(cfg, { env, tty })
  // DEAD refresh residue leaves before creating the next: tmp does not survive a reboot, but
  // it survives a `kill` — and `finally` does not run on that path.
  reapResiduo(os.tmpdir())
  // The template is checked BEFORE opening the vault: a loose `op://` in it would only show up
  // as one more piece of material in the cache (including the age key), after already spending 1P quota.
  const t = confereTemplate(cfg)
  if (!t.ok) throw new ErroConfig(`[secrets] template reprovado: ${t.detalhe} (${cfg.template})`)
  garanteChave(cfg, env)
  const rec = recipient(cfg.age_key_file)

  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), TMP_PREFIX(process.pid))), 'secrets.json')
  fs.writeFileSync(tmp, '', { mode: 0o600 })
  try {
    // `op run` (and NOT `op inject`): `inject` resolves the reference INSIDE the text, and a
    // MULTILINE value breaks the format — in a dotenv template the `KEY=VALUE` parser truncates at
    // the first \n SILENTLY (broken signing key, far from the cause). `op run` delivers
    // the value INTACT in the child's environment, and the helper serializes the resolved env into JSON — which
    // is the only way for the line break to survive the cache.
    const inj = spawnOp(['run', `--env-file=${cfg.template}`, '--', ...comandoInject(), cfg.template, tmp], envDoCofre(cfg, env))
    if (inj.status !== 0) {
      throw new ErroConfig(
        `[secrets] o 1Password nao respondeu (ou uma referencia nao resolveu) — cache NAO atualizado: ${(inj.stderr || inj.error?.message || 'sem detalhe').trim()}\n` +
          `[secrets] Template: ${cfg.template}\n` +
          `[secrets] Confira: cofre/campo existem, quem le' tem acesso ao cofre, e a cota nao esgotou. Item por NOME falha de forma intermitente no 1Password: use o ID na ref. Cache anterior segue valido.`,
      )
    }
    const enc = roda('sops', ['--encrypt', '--input-type', 'json', '--output-type', 'json', '--age', rec, tmp])
    if (enc.status !== 0 || !enc.stdout.trim()) {
      throw new ErroConfig(`[secrets] sops nao cifrou o material do template: ${(enc.stderr || '').trim()} — cache NAO atualizado.`)
    }
    gravaCache(cfg.cache_file, enc.stdout)
  } finally {
    // The clear text lives only here: it leaves the disk on any path (success or error).
    fs.rmSync(path.dirname(tmp), { recursive: true, force: true })
  }
  return { cache_file: cfg.cache_file, chaves: Object.keys(decifraMapa(cfg)).length }
}

/** The sops env: the identity goes via a FILE (`SOPS_AGE_KEY_FILE`), never via the environment. */
export function envComChave(cfg) {
  if (!fs.existsSync(cfg.age_key_file)) {
    throw new ErroConfig(`[secrets] chave age ausente em ${cfg.age_key_file} — rode \`tars secrets refresh\``)
  }
  const env = { ...process.env }
  delete env.SOPS_AGE_KEY
  env.SOPS_AGE_KEY_FILE = cfg.age_key_file
  return env
}

/** Decrypts the cache into an in-memory MAP. Never writes the clear text to disk. */
export function decifraMapa(cfg) {
  const r = roda('sops', ['--decrypt', '--input-type', 'json', '--output-type', 'json', cfg.cache_file], {
    env: envComChave(cfg),
  })
  if (r.status !== 0) throw new ErroConfig(`[secrets] falha ao decifrar o cache: ${(r.stderr || r.error?.message || '').trim()}`)
  const mapa = Object.fromEntries(Object.entries(JSON.parse(r.stdout || '{}')).map(([k, v]) => [k, String(v)]))
  // The values enter the redaction: from here on, if one of them reappears in a stderr, it comes out as `***`.
  for (const v of Object.values(mapa)) registra(v)
  return mapa
}

/**
 * The CHILD's env: the cache secrets + the caller's environment, MINUS what points to the
 * source. Without this the child inherits the service account token and any process of it opens the
 * whole vault — the vault stops being the only path.
 */
export function envDoFilho(mapa, { env = process.env, cfg } = {}) {
  const out = { ...env, ...mapa }
  for (const k of Object.keys(out)) if (k.startsWith('OP_')) delete out[k]
  for (const k of ENV_PROIBIDO) delete out[k]
  if (cfg?.age_key_file) out.SOPS_AGE_KEY_FILE = cfg.age_key_file
  return out
}

/**
 * `--only`: only the requested names reach the child. A name outside the cache shouts: a silently
 * vanishing filter would leave the tool running without the credential and failing far from here.
 */
export function filtraMapa(mapa, only = null) {
  if (!only) return mapa
  const faltam = only.filter((k) => !(k in mapa))
  if (faltam.length) throw new ErroConfig(`[secrets] --only: fora do cache: ${faltam.join(', ')}`)
  return Object.fromEntries(only.map((k) => [k, mapa[k]]))
}

/**
 * `exec` — decrypts in memory and runs the child via ARGV (no shell). With `shell: true` Node
 * would reassemble the line into a string and every metacharacter (`;`, `|`, `$( )`) would stop being DATA
 * and become syntax — with the secrets already in the environment. Whoever needs a shell asks for one.
 */
export function exec(cfg, argv, { env = process.env, spawn = spawnSync, only = null } = {}) {
  if (!argv.length) throw new ErroConfig('uso: tars secrets exec -- <cmd> [args]')
  if (!fs.existsSync(cfg.cache_file)) {
    throw new ErroConfig(`[secrets] cache ausente em ${cfg.cache_file} — rode \`tars secrets refresh\``)
  }
  const r = spawn(argv[0], argv.slice(1), { stdio: 'inherit', env: envDoFilho(filtraMapa(decifraMapa(cfg), only), { env, cfg }), shell: false })
  if (r.error) throw new ErroConfig(`[secrets] nao consegui executar '${argv[0]}': ${r.error.message}`)
  return { status: r.status ?? 1 }
}

/**
 * The git protocol `stdin`: `git` sends `chave=valor\n` and NOTHING interactive — reads
 * fd 0 to the end, without echo and without a TTY. Separate from `leOculto` (which is the owner's
 * secret question) because the nature is another: here the text is the REQUEST, not the secret.
 */
export function leStdin() {
  try {
    return fs.readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

/**
 * The `git-credential` subcommand (dev.19): `git` calls this helper as
 * `tars secrets git-credential <get|store|erase>` and sends the request fields
 * (`protocol=`, `host=`, ...) through STDIN, one `chave=valor` line each. The helper answers on
 * stdout in the same format (`username=`, `password=`) — the protocol is at
 * https://git-scm.com/docs/gitcredentials#_helper_protocol.
 *
 * What holds here, without exception:
 *   1. The PAT comes from the ENCRYPTED CACHE (`decifraMapa`), never from `op` in real time: `git` opens
 *      one connection per fetch and cannot depend on biometrics/1Password for each one.
 *   2. The host is checked AGAINST the declared list (`git_hosts`) — a host without declaration gets
 *      no credential at all (empty answer, `git` decides). The list is the only thing
 *      between the whole cache and any server that asks for a password; it delivers only to the declared one.
 *   3. `store`/`erase` are NO-OP: the cache is the source and there is nothing to write nor delete at
 *      the `git`'s request (the `erase` of a 401 does NOT drop the cache). Exiting 0 is the contract.
 *   4. The `git` input is NOT echoed in error messages: it is externally sourced data, and the
 *      rule is not to echo untrusted input — the diagnosis cites the HOST, never the raw request.
 */
export function respostaCredential(cfg, entrada, { mapaLeitor = decifraMapa } = {}) {
  const campos = {}
  for (const bruta of String(entrada ?? '').split(/\r?\n/)) {
    const linha = bruta.replace(/\r$/, '')
    if (!linha.trim()) continue
    const i = linha.indexOf('=')
    if (i <= 0) continue
    campos[linha.slice(0, i).trim()] = linha.slice(i + 1).trim()
  }
  const host = campos.host || ''
  // The host list comes declared (`git_hosts`), resolved by the layer merge — there is no
  // default with a person's name. Missing = empty list = delivers to nobody (deny by default).
  const declarados = String(cfg.git_hosts ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
  if (!host || !declarados.includes(host.toLowerCase())) {
    return { saida: '', entregue: false, motivo: host ? 'host fora de `git_hosts`' : 'pedido sem `host`' }
  }
  if (!cfg.git_credential) {
    throw new ErroConfig('[secrets] `git_hosts` declarado mas `git_credential` (o NOME da chave do cache) nao — sem o nome nao ha o que ler')
  }
  // The cache key is the NAME (not an `op://` ref): the cache is flat (`KEY=valor`), and
  // `refresh` copied there the field the template resolved. An invalid name is not echoed.
  const nome = String(cfg.git_credential)
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nome)) {
    throw new ErroConfig('[secrets] git_credential precisa ser um NOME de variavel do cache (valor deliberadamente NAO ecoado)')
  }
  if (!fs.existsSync(cfg.cache_file)) {
    throw new ErroConfig(`[secrets] cache ausente em ${cfg.cache_file} — rode \`tars secrets refresh\``)
  }
  const mapa = mapaLeitor(cfg)
  const pat = mapa[nome]
  if (!pat) {
    throw new ErroConfig(`[secrets] \`${nome}\` nao esta' no cache — declare a ref no template e rode \`tars secrets refresh\``)
  }
  // The protocol format: `username=` + `password=` + empty line terminating.
  return { saida: `username=x-access-token\npassword=${pat}\n\n`, entregue: true, motivo: 'entregue' }
}

/**
 * What `check` flags in the caller's environment: ONLY what POINTS to the source — a session/SA
 * token, a Connect, the age identity. Any `OP_*` (e.g. `OP_BILLING`, app
 * preferences) opens no vault, and flagging it would be noise that teaches to ignore the line.
 */
export const AMBIENTE_ACUSADO = ['OP_SERVICE_ACCOUNT_TOKEN', 'OP_CONNECT_TOKEN', 'OP_CONNECT_HOST', 'SOPS_AGE_KEY']

/** Le SO os NOMES que apontam para a fonte — o valor nunca e' tocado. */
export const envSujoNomes = (env = process.env) =>
  Object.keys(env).filter((k) => k.startsWith('OP_SESSION_') || AMBIENTE_ACUSADO.includes(k))

/** Os recipients age declarados num `.sops.yaml` versionado (`creation_rules: age: ...`). */
export function recipientsDe(cfg, { fs: fsm = fs } = {}) {
  if (!cfg.sops_config || !fsm.existsSync(cfg.sops_config)) return []
  const txt = fsm.readFileSync(cfg.sops_config, 'utf8')
  return [...new Set([...txt.matchAll(/\bage\s*:\s*["']?([a-z0-9]{20,})["']?/gi)].map((m) => m[1]))]
}

/** O recipient gravado no cabecalho do cache cifrado (so' o METADADO sops: nunca o valor). */
export function recipientDoCache(cfg, { fs: fsm = fs } = {}) {
  if (!fsm.existsSync(cfg.cache_file)) return null
  try {
    const meta = JSON.parse(fsm.readFileSync(cfg.cache_file, 'utf8')).sops ?? {}
    return (meta.age ?? []).map((a) => a.recipient).filter(Boolean)
  } catch (e) {
    throw new ErroConfig(`[secrets] cache ilegivel como JSON sops: ${cfg.cache_file} (${e.message})`)
  }
}

/**
 * `check` — NAO abre o cofre: so' julga o que ja' esta' no disco e no ambiente. Cada linha e'
 * `{ nome, ok, detalhe }`; `ok:false` em qualquer uma = exit != 0.
 */
export function check(cfg, { env = process.env, fs: fsm = fs, decifra = decifraMapa } = {}) {
  const linhas = []
  const add = (nome, ok, detalhe = '') => linhas.push({ nome, ok, detalhe: redige(detalhe) })

  const temChave = fsm.existsSync(cfg.age_key_file)
  if (!temChave) add('chave', false, `ausente: ${cfg.age_key_file}`)
  else if (process.platform === 'win32') add('chave', true, `ACL do usuario (${cfg.age_key_file})`)
  else {
    const modo = fsm.statSync(cfg.age_key_file).mode & 0o777
    add('chave', modo === 0o600, modo === 0o600 ? '0600' : `modo ${modo.toString(8)} (esperado 600)`)
  }

  // The token is a SINGLE line: the FILE (source=automation) and the expiry DATE are facts of the
  // same token. `source=automation` without the file has no refresh, and the only symptom would be an
  // `op` refusing far from the cause — reads ONLY to know whether it is EMPTY (no content).
  if (cfg.source === 'automation' || cfg.token_expires) {
    let okToken = true
    let detalheToken = 'sem data'
    if (cfg.source === 'automation') {
      if (!fsm.existsSync(cfg.token_file)) {
        okToken = false
        detalheToken = `ausente: ${cfg.token_file}`
      } else if (!fsm.readFileSync(cfg.token_file, 'utf8').trim()) {
        okToken = false
        detalheToken = `VAZIO: ${cfg.token_file}`
      } else if (process.platform === 'win32') {
        detalheToken = `ACL do usuario (${cfg.token_file})`
      } else {
        const modo = fsm.statSync(cfg.token_file).mode & 0o777
        okToken = modo === 0o400 || modo === 0o600
        detalheToken = okToken ? modo.toString(8).padStart(3, '0') : `modo ${modo.toString(8)} (esperado 400 ou 600)`
      }
    }
    if (cfg.token_expires) {
      const dias = diasAte(cfg.token_expires)
      // Expired FAILS (the token died); near expiry WARNS (it still works — failing here
      // would stop automation that is alive because of a fact that has not happened yet).
      if (dias < 0) {
        okToken = false
        detalheToken = `vencido em ${cfg.token_expires}`
      } else if (dias < DIAS_AVISO_TOKEN) {
        detalheToken += ` — avisa: vence em ${dias} dia(s) (${cfg.token_expires})`
      } else {
        detalheToken += ` — vence em ${dias} dia(s) (${cfg.token_expires})`
      }
    } else if (okToken) {
      // Without `token_expires` the line SAYS there is no date — "sem data" is different from "it is
      // all right, I do not know until when". Silence here would be the date nobody notices missing.
      detalheToken = 'sem data'
    }
    add('token', okToken, detalheToken)
  }

  const t = confereTemplate(cfg, { fs: fsm })
  add('template', t.ok, t.detalhe)

  let rec = null
  if (temChave) {
    try {
      rec = recipient(cfg.age_key_file)
      add('recipient', true, rec)
    } catch (e) {
      add('recipient', false, e.message)
    }
  }

  if (!fsm.existsSync(cfg.cache_file)) add('cache', false, `ausente: ${cfg.cache_file}`)
  else {
    try {
      const doCache = recipientDoCache(cfg, { fs: fsm }) ?? []
      const bate = rec && doCache.length > 0 && doCache.every((r) => r === rec)
      add('cache', bate, bate ? 'recipient da chave' : `recipient do cache: ${doCache.join(', ') || '-'}`)
    } catch (e) {
      add('cache', false, e.message)
    }
  }

  if (cfg.sops_config) {
    const alvo = recipientsDe(cfg, { fs: fsm })
    const bate = rec && alvo.includes(rec)
    add('sops_config', bate, bate ? `${alvo.length} recipient(s)` : `nao declara o recipient da chave (${alvo.length} declarado(s))`)
  }

  if (fsm.existsSync(cfg.cache_file) && temChave) {
    try {
      decifra(cfg)
      add('decifra', true, `cache ok em ${cfg.cache_file}`)
    } catch (e) {
      add('decifra', false, e.message)
    }
  }

  const sujos = envSujoNomes(env)
  add('ambiente', sujos.length === 0, sujos.length ? `variaveis vazando: ${sujos.join(', ')}` : 'sem OP_*/SOPS_AGE_KEY')

  // The ORIGIN of each ref (embutido | perfil | projeto) — never the value: what is judged here is
  // WHERE the declaration came from, not what it says.
  const refs = Object.keys(CAMPOS).filter((c) => CAMPOS[c].ref)
  add('refs', true, refs.map((c) => `${c}=${cfg._origem?.[c] ?? 'nenhum'}`).join(' '))

  return { ok: linhas.every((l) => l.ok), linhas }
}

/** OK/FAIL table — the right path for each line, never a value. */
export function format(r) {
  const largura = Math.max(...r.linhas.map((l) => l.nome.length))
  return [
    `tars secrets check: ${r.ok ? 'ok' : 'FALHA'}`,
    ...r.linhas.map((l) => `  ${(l.ok ? 'OK    ' : 'FALHA ')}${l.nome.padEnd(largura)}  ${l.detalhe}`),
  ].join('\n')
}

// --- DOCTOR (S3, dev.9) -------------------------------------------------------------
// The `tars doctor` of a project that declares `[secrets]`/`[identity]` includes EVERYTHING from `check` and
// adds only what the ACTOR and TIME explain: the cache age, the transport of whoever
// commits (lesson 7), the push of whoever commits (lesson 9) and a FAST scan (env and rc; transcripts
// and git stay in the explicit `scan`). Everything here is PURE or injectable — `op` is never opened.

/** How many days the cache can age before the WARNING (the project can declare another). */
export const CACHE_MAX_DIAS = 30

/** Days since the cache's last write; `null` when there is no cache (`check` already rejects). */
export function idadeCache(cfg, { fs: fsm = fs, agora = new Date() } = {}) {
  if (!fsm.existsSync(cfg.cache_file)) return null
  return Math.floor((agora.getTime() - fsm.statSync(cfg.cache_file).mtimeMs) / 86400000)
}

/** The 1Password SSH agent socket — the OWNER's. Automation never uses this path. */
export const ehAgente1Password = (sock) => /(^|[\\/])\.1password[\\/]/i.test(String(sock ?? ''))

/** The clear-text `oauth_token:` in `gh`'s `hosts.yml`: only the key's PRESENCE, never the value. */
export function ghTokenEmTexto({ env = process.env, fs: fsm = fs } = {}) {
  // On win32 `gh` uses the keyring (wincred); the file path is WSL/Linux without a keyring.
  if (process.platform === 'win32') return false
  const f = path.join(env.HOME || os.homedir(), '.config', 'gh', 'hosts.yml')
  if (!fsm.existsSync(f)) return false
  return fsm.readFileSync(f, 'utf8').split(/\r?\n/).some((l) => /^\s*oauth_token:\s*\S/.test(l))
}

/** The remote doctor judges (default: `origin`); `null` when the repo has none. */
export function remoteDoProjeto({ cwd = process.cwd(), nome = 'origin', git = spawnSync } = {}) {
  const r = git('git', ['remote', 'get-url', nome], { cwd, encoding: 'utf8' })
  return r.status === 0 ? String(r.stdout ?? '').trim() : null
}

/** `git rev-list @{u}..HEAD` — how many local commits have not been pushed yet. */
export function commitsNaoEmpurrados({ cwd = process.cwd(), git = spawnSync } = {}) {
  const up = git('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { cwd, encoding: 'utf8' })
  if (up.status !== 0) return { semUpstream: true, n: null }
  const r = git('git', ['rev-list', '--count', '@{u}..HEAD'], { cwd, encoding: 'utf8' })
  return { semUpstream: false, n: Number(String(r.stdout ?? '').trim() || 0) }
}

/** Lesson 7: the TRANSPORT of whoever commits. A human actor is not judged (the transport is his). */
export function transportePorAtor({ ator, env = process.env, remote = null, ghTexto = false } = {}) {
  if (ator !== 'agent') return { nome: 'transporte', ok: true, detalhe: `ator ${ator} — transporte e' acao do dono` }
  if (/^(ssh:\/\/|git@)/.test(String(remote ?? ''))) {
    return { nome: 'transporte', ok: false, detalhe: `ator agente com remote SSH (${remote}) — use HTTPS com o token do bot (licao 7)` }
  }
  if (ehAgente1Password(env.SSH_AUTH_SOCK)) {
    return { nome: 'transporte', ok: false, detalhe: 'ator agente com SSH_AUTH_SOCK do agente do 1Password — esse agente SSH pertence ao dono (licao 7)' }
  }
  if (ghTexto) {
    return { nome: 'transporte', ok: false, detalhe: "gh com `oauth_token:` em texto no ~/.config/gh/hosts.yml (sem keyring) — use o credential helper do bot (licao 7)" }
  }
  return { nome: 'transporte', ok: true, detalhe: `HTTPS/sem agente do dono${remote ? ` (${remote})` : ''}` }
}

/** Lesson 9: agent actor with a local unpushed commit (or without upstream) = FAIL. */
export function pushPorAtor({ ator, commits } = {}) {
  if (ator !== 'agent') return { nome: 'push', ok: true, detalhe: `ator ${ator} — push so' com o dono presente (licao 9)` }
  if (!commits || commits.semUpstream) return { nome: 'push', ok: false, detalhe: 'branch sem upstream — o commit do agente nao foi empurrado (licao 9)' }
  if (commits.n > 0) return { nome: 'push', ok: false, detalhe: `${commits.n} commit(s) local(is) sem push (licao 9)` }
  return { nome: 'push', ok: true, detalhe: 'sem commit local pendente' }
}

/** The rc files the fast scan looks at — only shell files, never transcripts nor git. */
export const RC_FILES = ['.bashrc', '.zshrc', '.profile', '.bash_profile']

/** Lesson 5/11: FAST scan — only env and rc; reports NAMES, never the value. */
export function scanRapido({ env = process.env, fs: fsm = fs } = {}) {
  const alvos = Object.entries(env)
    .filter(([, v]) => findSecretsIds(String(v ?? '')).length)
    .map(([k]) => k)
  const home = env.HOME || os.homedir()
  for (const rc of RC_FILES) {
    const f = path.join(home, rc)
    if (fsm.existsSync(f) && findSecretsIds(fsm.readFileSync(f, 'utf8')).length) alvos.push(rc)
  }
  return { nome: 'scan', ok: alvos.length === 0, detalhe: alvos.length ? `segredo em: ${alvos.join(', ')}` : 'env e rc limpos' }
}

/**
 * The SECRETS doctor: everything from `check` + cache age + transport/push per actor + fast
 * scan. Same shape as `check` (`{ ok, linhas }`), so whoever already consumes one consumes the other.
 */
export function doctor(cfg, {
  env = process.env,
  fs: fsm = fs,
  decifra = decifraMapa,
  ator = actor({ env }),
  cwd = process.cwd(),
  remoteNome = 'origin',
  git = spawnSync,
  remote,
  commits,
  gh,
  agora,
} = {}) {
  const base = check(cfg, { env, fs: fsm, decifra })
  const linhas = [...base.linhas]

  const max = Number(cfg.cache_max_dias ?? CACHE_MAX_DIAS)
  const dias = idadeCache(cfg, { fs: fsm, agora })
  if (dias !== null) {
    linhas.push(
      dias > max
        ? { nome: 'cache_idade', ok: true, detalhe: `AVISO: cache com ${dias} dia(s) (max ${max}) — rode \`tars secrets refresh\`` }
        : { nome: 'cache_idade', ok: true, detalhe: `${dias} dia(s) (max ${max})` },
    )
  }

  const rem = remote ?? remoteDoProjeto({ cwd, nome: remoteNome, git })
  const ghTexto = gh ?? ghTokenEmTexto({ env, fs: fsm })
  linhas.push(transportePorAtor({ ator, env, remote: rem, ghTexto }))
  linhas.push(pushPorAtor({ ator, commits: commits ?? commitsNaoEmpurrados({ cwd, git }) }))
  linhas.push(scanRapido({ env, fs: fsm }))

  return { ok: linhas.every((l) => l.ok), linhas }
}

/**
 * Reads the PROJECT table and runs the secrets doctor. `null` when the project declares neither
 * `[secrets]` nor `[identity]` — without opt-in, the doctor invents no check at all. Invalid
 * config becomes FAIL (not exception): doctor is where the error must APPEAR, not crash.
 */
export function doctorDoProjeto(root, { env = process.env, fs: fsm = fs, ...rest } = {}) {
  const file = path.join(root, '.ai', 'tars.toml')
  if (!fsm.existsSync(file)) return null
  const tabs = parseToml(fsm.readFileSync(file, 'utf8'))
  // [identity] with only the author of the commits uses no vault: there is no secret to check.
  const author = Object.keys(tabs.identity ?? {}).every((k) => ['git_email', 'git_name'].includes(k))
  if (!tabs.secrets && author) return null
  try {
    const cfg = lerConfig(tabs.secrets ?? {}, { project: root, env, identityBot: tabs.identity?.bot })
    return doctor(cfg, { env, fs: fsm, cwd: root, remoteNome: tabs.identity?.remote ?? 'origin', ...rest })
  } catch (e) {
    if (e instanceof ErroConfig) return { ok: false, linhas: [{ nome: 'secrets', ok: false, detalhe: e.message }] }
    throw e
  }
}

// --- KEY ROTATION (rotate) AND TOKEN SWAP (token set) ---------------------------
// Two OWNER operations, with the same golden rule: the SECRET never goes through argv (`ps`
// exists), the state stays on DISK to resume (idempotency), and nothing local changes before the
// vault confirms. The real `op` is only exercised by the owner; here everything goes through the
// same `roda`/`spawnOp`, so the test stub covers the whole path.

/** How many days before expiry `check` WARNS (does not reject) that the token will expire. */
export const DIAS_AVISO_TOKEN = 14

/** Days until the `AAAA-MM-DD` date (negative = already expired). Invalid format SHOUTS (R4). */
export function diasAte(data, hoje = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(data ?? ''))
  if (!m) throw new ErroConfig(`[secrets] token_expires invalido: '${data}' (use AAAA-MM-DD)`)
  const alvo = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const base = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
  return Math.round((alvo - base) / 86400000)
}

/** The rotation STATE file: it is what makes `run again` RESUME, not restart. */
export const estadoRotate = (cfg) => path.join(cfg.dir, 'rotate.state')

function leEstado(cfg) {
  const f = estadoRotate(cfg)
  if (!fs.existsSync(f)) return { passo: 0, recipient_velho: null, recipient_novo: null }
  try {
    return { passo: 0, recipient_velho: null, recipient_novo: null, ...JSON.parse(fs.readFileSync(f, 'utf8')) }
  } catch {
    return { passo: 0, recipient_velho: null, recipient_novo: null }
  }
}

/** Writes the 0600 state ATOMICALLY: a half-written state would lie about the step. */
function gravaEstado(cfg, st) {
  const f = estadoRotate(cfg)
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.novo`
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2), { mode: 0o600 })
  protegeArquivo(tmp)
  fs.renameSync(tmp, f)
}

/** `op://cofre/item/campo` -> the ITEM (for `op item edit`) and the FIELD to swap. */
export function partesRef(ref) {
  const m = /^op:\/\/([^/]+)\/([^/]+)\/(.+)$/.exec(validaRef(ref))
  if (!m) {
    throw new ErroConfig("[secrets] a ref da chave precisa de `op://cofre/item/campo`: sem o campo nao da' para editar o item")
  }
  return { item: `op://${m[1]}/${m[2]}`, campo: m[3] }
}

/** The key file content (the `AGE-SECRET-KEY-1...` identity) — never echoed outside. */
const identidadeDe = (arquivo) => fs.readFileSync(arquivo, 'utf8').trim()

/** Reads the TTY's [s/N] answer (no secret echo: only `s`/`n` come in here). */
export function perguntaTty(msg) {
  process.stdout.write(`${msg} [s/N] `)
  const b = Buffer.alloc(64)
  let n = 0
  try {
    n = fs.readSync(0, b, 0, b.length, null)
  } catch {
    n = 0
  }
  const r = b.subarray(0, n).toString('utf8').trim().toLowerCase()
  return r === 's' || r === 'sim' || r === 'y' || r === 'yes'
}

/** Reads a secret from stdin WITHOUT echo (raw mode): the new token never goes through argv nor echo. */
export function leOculto(msg) {
  process.stdout.write(msg)
  const b = Buffer.alloc(1)
  const pedacos = []
  const cru = process.stdin.isTTY && typeof process.stdin.setRawMode === 'function'
  if (cru) process.stdin.setRawMode(true)
  try {
    for (;;) {
      let n = 0
      try {
        n = fs.readSync(0, b, 0, 1, null)
      } catch {
        break
      }
      if (!n) break
      const c = b.toString('utf8')
      if (c === '\n' || c === '\r') break
      if (c === String.fromCharCode(3)) {
        process.stdout.write('\n')
        process.exit(130)
      }
      if (c === String.fromCharCode(127) || c === '\b') {
        pedacos.pop()
        continue
      }
      pedacos.push(c)
    }
  } finally {
    if (cru) process.stdin.setRawMode(false)
    process.stdout.write('\n')
  }
  return pedacos.join('')
}

/** A 0600 file inside a tmp that dies in `finally`: the material is never left behind. */
export function comTmp(nome, conteudo, fn) {
  reapResiduo(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TMP_PREFIX(process.pid)))
  try {
    const f = path.join(dir, nome)
    fs.writeFileSync(f, conteudo, { mode: 0o600 })
    protegeArquivo(f)
    return fn(f)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** The vault item as JSON (`op item get --format json`) — what the ITEM strategies read. */
function itemDoCofre(cfg, item, env) {
  const g = spawnOp(['item', 'get', item, '--format', 'json'], envDoCofre(cfg, env))
  if (g.status !== 0) {
    throw new ErroConfig(`[secrets] nao consegui ler o item ${item} do cofre: ${(g.stderr || g.error?.message || '').trim()}`)
  }
  try {
    return JSON.parse(g.stdout)
  } catch (e) {
    throw new ErroConfig(`[secrets] o item ${item} nao voltou como JSON: ${e.message}`)
  }
}

/**
 * The item field, shouting when the ref points to a field that does not exist.
 *
 * `criar` exists for ONE case: the `import` of a `.env` — there the new field IS the job, and
 * refusing a name that is not in the item yet would make the command useless. On the rotation
 * path nothing changes: without `criar`, a missing field keeps failing loudly (a ref that points
 * to nothing cannot become a silent write).
 */
function campoDoItem(doc, item, campo, { criar = false } = {}) {
  const alvo = (doc.fields || []).find((f) => f.id === campo || f.label === campo)
  if (alvo) return alvo
  if (!criar) {
    throw new ErroConfig(`[secrets] o item ${item} nao tem o campo '${campo}' — confira a ref \`age_key_ref\``)
  }
  const novo = { id: campo, label: campo, type: 'CONCEALED', value: '' }
  doc.fields = [...(doc.fields || []), novo]
  return novo
}

/**
 * Step 3 — writes the NEW identity into the 1Password item. NEVER via argv: `op` only sees the
 * PATH of a 0600 template, which dies in `finally`. If `op item edit` fails, the item stays
 * as it was (`op` is transactional per item) — no intermediate state.
 *
 * `template` (DEFAULT): the JSON of the WHOLE item with the field swapped — today's path.
 */
function escreveItem(cfg, ref, identidade, env, opts) {
  const { item, campo } = partesRef(ref)
  const doc = itemDoCofre(cfg, item, env)
  campoDoItem(doc, item, campo, opts).value = identidade
  comTmp('item.json', JSON.stringify(doc), (tpl) => {
    const e = spawnOp(['item', 'edit', item, `--template=${tpl}`], envDoCofre(cfg, env))
    if (e.status !== 0) {
      throw new ErroConfig(`[secrets] o 1Password recusou gravar o item ${item}: ${(e.stderr || e.error?.message || '').trim()}`)
    }
  })
}

/**
 * Step 3 — `template_parcial`: ONLY the changed field in the template. The item is read to check
 * that the field exists (loud failure like the one above), but what GOES BACK to the vault is the minimum: the
 * rest of the item neither leaves nor comes back over the network.
 */
function escreveItemParcial(cfg, ref, identidade, env, opts) {
  const { item, campo } = partesRef(ref)
  const alvo = campoDoItem(itemDoCofre(cfg, item, env), item, campo, opts)
  comTmp('item.json', JSON.stringify({ fields: [{ id: alvo.id, value: identidade }] }), (tpl) => {
    const e = spawnOp(['item', 'edit', item, `--template=${tpl}`], envDoCofre(cfg, env))
    if (e.status !== 0) {
      throw new ErroConfig(`[secrets] o 1Password recusou gravar o item ${item}: ${(e.stderr || e.error?.message || '').trim()}`)
    }
  })
}

/** The DOCUMENT ref (`op://cofre/documento`), with or without a field behind it — the field does not apply. */
export function refDocumento(ref) {
  const m = /^op:\/\/([^/]+)\/([^/]+)(?:\/.+)?$/.exec(validaRef(ref))
  if (!m) throw new ErroConfig('[secrets] a ref do documento precisa de `op://cofre/documento`')
  return `op://${m[1]}/${m[2]}`
}

/**
 * Step 3 — `documento`: `op document edit <doc> <arquivo>`, with the ref pointing to a
 * DOCUMENT (without a field). The value also goes via a 0600 FILE, never via argv.
 */
function escreveDocumento(cfg, ref, identidade, env) {
  const doc = refDocumento(ref)
  comTmp('age.key', `${identidade}\n`, (f) => {
    const e = spawnOp(['document', 'edit', doc, f], envDoCofre(cfg, env))
    if (e.status !== 0) {
      throw new ErroConfig(`[secrets] o 1Password recusou gravar o documento ${doc}: ${(e.stderr || e.error?.message || '').trim()}`)
    }
  })
}

/**
 * The WRITE to the vault, behind ONE interface (R3): each strategy does the only thing that changes —
 * the way of writing. The `age_key_write` field chooses, and the `template` default is
 * TODAY's path, until the real proof with the vault decides. None of them passes the value via argv.
 */
export const ESTRATEGIAS_COFRE = {
  template: escreveItem,
  template_parcial: escreveItemParcial,
  documento: escreveDocumento,
}

/**
 * Writes a value into a vault field using the declared strategy (`age_key_write`). `opts.criar`
 * only applies to `import` (a new field is the job there); the rest of the module calls without it.
 */
export function editaItemNoCofre(cfg, ref, identidade, env, opts) {
  return ESTRATEGIAS_COFRE[cfg.age_key_write ?? 'template'](cfg, ref, identidade, env, opts)
}

/** Reads the key from the vault and returns the recipient — `null` when the vault delivered NOTHING. */
function recipientDoCofre(cfg, env) {
  reapResiduo(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TMP_PREFIX(process.pid)))
  const out = path.join(dir, 'age.key')
  try {
    const r = spawnOp(['read', '--out-file', out, cfg.age_key_ref], envDoCofre(cfg, env))
    if (r.status !== 0 || !fs.existsSync(out) || !fs.readFileSync(out, 'utf8').trim()) return null
    return recipient(out)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Does the vault ALREADY have the NEW key? It is what makes step 3 (write) and the resume idempotent. */
const cofreJaTem = (cfg, recipientNovo, env) => !!recipientNovo && recipientDoCofre(cfg, env) === recipientNovo

/** Step 4 — CHECKS by reading the key back from the vault: only continues if the recipient is the NEW one. */
function confereCofre(cfg, recipientNovo, env) {
  const rec = recipientDoCofre(cfg, env)
  if (rec === null) {
    throw new ErroConfig(`[secrets] o cofre nao devolveu a chave (${cfg.age_key_ref}): nada local foi tocado`)
  }
  if (rec !== recipientNovo) {
    throw new ErroConfig('[secrets] o cofre devolveu uma chave com recipient DIFERENTE do novo — nada local foi tocado')
  }
}

/** The versioned files to re-encrypt: manifest glob, resolved at the PROJECT root. */
export function expandeArquivos(cfg, { fs: fsm = fs } = {}) {
  if (!cfg.sops_config) return []
  const lista = cfg.sops_files
  if (!Array.isArray(lista) || lista.length === 0) {
    throw new ErroConfig("[secrets] `sops_config` declarado SEM `sops_files`: sem a lista do que recifrar nao da' para rotacionar (nem para dizer o que mudou)")
  }
  const base = cfg.projeto ?? process.cwd()
  const casados = [...new Set(lista.flatMap((g) => fsm.globSync(g, { cwd: base })).map((f) => path.resolve(base, f)))]
  if (!casados.length) throw new ErroConfig(`[secrets] \`sops_files\` nao casou nenhum arquivo: ${lista.join(', ')}`)
  return casados
}

/** A temporary 0600 identity with BOTH keys (old + new) for `sops updatekeys`. */
function comIdentidades(cfg, arquivoNova, fn) {
  reapResiduo(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TMP_PREFIX(process.pid)))
  const kf = path.join(dir, 'identidades.key')
  try {
    fs.writeFileSync(kf, `${identidadeDe(cfg.age_key_file)}\n${identidadeDe(arquivoNova)}\n`, { mode: 0o600 })
    protegeArquivo(kf)
    return fn(kf)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Step 5 — re-encrypts the versioned files: `.sops.yaml` starts declaring the NEW recipient and each
 * file is re-encrypted with `sops updatekeys`. No list = loud failure (never "I re-encrypted what
 * I found"). The swap in `.sops.yaml` is the ONLY write to an owner file that rotate does.
 */
/**
 * Is the file ALREADY encrypted for the NEW recipient (and no longer cites the old one)? It is what makes
 * the step 5 resume cheap and safe: an `updatekeys` that aborted midway through the batch does not re-encrypt
 * again what already passed — only what is missing.
 */
function jaRecifrado(a, recVelho, recNovo) {
  let txt
  try {
    txt = fs.readFileSync(a, 'utf8')
  } catch {
    return false
  }
  return txt.includes(recNovo) && !(recVelho && txt.includes(recVelho))
}

function recifra(cfg, recVelho, recNovo, arquivos, env) {
  if (!cfg.sops_config) return []
  const cfgTxt = fs.readFileSync(cfg.sops_config, 'utf8')
  // The manifest starts declaring the NEW recipient BEFORE `updatekeys` (it is from it that sops
  // reads the encryption recipe) — and step 7 checks that no file was left behind. If the
  // swap was ALREADY done (resume of an updatekeys that aborted midway), it is not swapped again.
  if (!cfgTxt.includes(recNovo)) {
    if (!cfgTxt.includes(recVelho)) {
      throw new ErroConfig(`[secrets] o \`.sops.yaml\` (${cfg.sops_config}) nao declara nem o recipient VELHO nem o NOVO — confira antes de recifrar`)
    }
    fs.writeFileSync(cfg.sops_config, cfgTxt.split(recVelho).join(recNovo))
  }
  return comIdentidades(cfg, `${cfg.age_key_file}.rotate`, (kf) => {
    const envSops = { ...env, SOPS_AGE_KEY_FILE: kf }
    for (const a of arquivos.filter((x) => !jaRecifrado(x, recVelho, recNovo))) {
      const u = roda('sops', ['updatekeys', '-y', a], { env: envSops, cwd: path.dirname(cfg.sops_config) })
      if (u.status !== 0) {
        throw new ErroConfig(`[secrets] \`sops updatekeys\` falhou em ${a}: ${(u.stderr || u.error?.message || '').trim()}`)
      }
    }
    return arquivos
  })
}

/**
 * Step 7 — VERIFIES without touching anything else: `check` passes, each file decrypts ONLY with the
 * NEW key (old identity OUT) and none cites the old recipient. Failure = stops with the state
 * preserved (the next `rotate` resumes from here).
 */
function verificaRotate(cfg, recVelho, arquivos, env) {
  reapResiduo(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TMP_PREFIX(process.pid)))
  const kf = path.join(dir, 'nova.key')
  try {
    fs.writeFileSync(kf, `${identidadeDe(cfg.age_key_file)}\n`, { mode: 0o600 })
    protegeArquivo(kf)
    for (const a of arquivos) {
      if (fs.readFileSync(a, 'utf8').includes(recVelho)) {
        throw new ErroConfig(`[secrets] ${a} ainda cita o recipient VELHO`)
      }
      const d = roda('sops', ['--decrypt', '--input-type', 'yaml', '--output-type', 'json', a], {
        env: { ...env, SOPS_AGE_KEY_FILE: kf },
      })
      if (d.status !== 0) throw new ErroConfig(`[secrets] ${a} nao decifra SO' com a chave nova — estado preservado para retomar`)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  const r = check(cfg, { env })
  if (!r.ok) throw new ErroConfig(`[secrets] o check reprovou depois da troca (estado preservado):\n${format(r)}`)
}

/** `key_scope=machine`: the key is LOCAL — there is no vault to edit, only delete and redo. */
function rotateMachine(cfg, { env, confirma }) {
  const onde = `chave ${cfg.age_key_file}\ncache ${cfg.cache_file}`
  if (!confirma(`tars secrets rotate (machine): apagar a chave e o cache desta MAQUINA e refazer?\n${onde}\n`)) {
    return { saida: 'tars secrets rotate: cancelado (nada foi tocado)', status: 0 }
  }
  fs.rmSync(cfg.age_key_file, { force: true })
  fs.rmSync(cfg.cache_file, { force: true })
  const r = refresh(cfg, { env, tty: true })
  return {
    saida: `tars secrets rotate (machine): chave e cache refeitos\n${onde}\ntars secrets rotate: ${r.chaves} chave(s) no cache`,
    status: 0,
  }
}

/**
 * `rotate` (project scope) — eight steps, RESUMABLE. The on-disk state keeps the step that
 * still needs to run: an error midway stops there, and running again continues FROM THAT step. The
 * old key only goes in step 6 (after the vault and the versioned files are already on the new one).
 *
 * RESUMING is PER STEP: dying right after the ACTION of any step (2..7) is a foreseen
 * path, and the second run ends in the SAME state as the first. For that each step
 * asks itself "has the action already happened?" before redoing it — the existing `.rotate` is reused
 * (step 2), a vault that already has the new key is not rewritten (3), an already re-encrypted versioned file
 * is skipped (5) and the rename only runs if the `.rotate` is still there (6, otherwise ENOENT and the
 * rotation got stuck). `hooks.aposPasso(n)` is the tests' death point.
 */
function rotateProject(cfg, { env, tty, confirma, hooks = {} }) {
  const st = leEstado(cfg)
  const arquivoNova = `${cfg.age_key_file}.rotate`
  const linhas = []
  const passo = (n) => {
    gravaEstado(cfg, { ...st, passo: n })
    st.passo = n + 1
  }
  // The tests' DEATH point: `hooks.aposPasso(n)` runs after the ACTION of step n (and before the
  // next marker) — it is the only way to prove that dying there does not block the resume.
  const apos = (n) => (hooks.aposPasso ? hooks.aposPasso(n) : undefined)
  // 1 PLAN — it is the only point where the owner SEES what will change before it changes.
  if (st.passo <= 1) {
    if (!cfg.age_key_ref) throw new ErroConfig('[secrets] rotate precisa de `age_key_ref` (escopo project)')
    const arquivos = expandeArquivos(cfg)
    const recVelho = fs.existsSync(cfg.age_key_file) ? recipient(cfg.age_key_file) : null
    linhas.push(`tars secrets rotate: ref ${cfg.age_key_ref}`)
    linhas.push(`tars secrets rotate: recipient atual ${recVelho ?? '(sem chave local)'}`)
    if (cfg.sops_config) linhas.push(`tars secrets rotate: recifrar ${arquivos.join(', ')}`)
    if (!confirma(`tars secrets rotate: gerar chave nova e trocar no cofre?\n${linhas.join('\n')}\n`)) {
      fs.rmSync(estadoRotate(cfg), { force: true })
      return { saida: 'tars secrets rotate: cancelado (nada foi tocado)', status: 0 }
    }
    st.recipient_velho = recVelho
    passo(1)
  }
  const arquivos = expandeArquivos(cfg)
  const recNova = () => {
    const r = st.recipient_novo ?? (fs.existsSync(arquivoNova) ? recipient(arquivoNova) : null)
    if (!r) throw new ErroConfig('[secrets] rotate sem a chave NOVA (nem no estado, nem no `.rotate`) — confira o estado antes de retomar')
    return r
  }
  // 2 GENERATE — the new key is born NEXT TO the old one (`.rotate`): the old one only goes in step 6. A
  // `.rotate` that ALREADY exists is THIS rotation's key (step 3 only uses it after the state
  // says 3): reuse it — generating another would make the vault and the versioned files point to a
  // key nobody has anymore, and the resume would have no way back.
  if (st.passo <= 2) {
    passo(2)
    fs.mkdirSync(path.dirname(cfg.age_key_file), { recursive: true, mode: 0o700 })
    if (!fs.existsSync(arquivoNova)) {
      const g = roda('age-keygen', ['-o', arquivoNova])
      if (g.status !== 0) throw new ErroConfig(`[secrets] age-keygen nao gerou a chave nova: ${(g.stderr || g.error?.message || '').trim()}`)
      protegeArquivo(arquivoNova)
    }
    st.recipient_novo = recipient(arquivoNova)
    gravaEstado(cfg, st)
    apos(2)
  }
  // 3 VAULT — the identity goes in via the TEMPLATE, never via argv. If the vault ALREADY has the new key
  // (died between the write and step 4), it is not written again; and if it STAYED with the old one
  // (step 4 failed and `op` refused the write), it is here that it becomes right again — step
  // 4 only checks, does not write, and without this rewrite the resume would never close.
  if (st.passo <= 3) passo(3)
  if (st.passo <= 4) {
    if (!cofreJaTem(cfg, recNova(), env)) editaItemNoCofre(cfg, cfg.age_key_ref, identidadeDe(arquivoNova), env)
    apos(3)
    // 4 CHECK — the vault must return the NEW recipient; otherwise it stops WITHOUT touching anything local.
    passo(4)
    confereCofre(cfg, recNova(), env)
    apos(4)
  }
  // 5 RE-ENCRYPT — versioned files + `.sops.yaml`; what is already on the NEW recipient is skipped.
  if (st.passo <= 5) {
    passo(5)
    recifra(cfg, st.recipient_velho ?? recipienteAtual(cfg), recNova(), arquivos, env)
    apos(5)
  }
  // 6 LOCAL SWAP — the rename is ATOMIC: the old key only disappears here, and the new one already is the vault's.
  // Without the `.rotate`, the rename ALREADY happened (died between it and the end of the refresh): renaming
  // again would give ENOENT and block the rotation — so it checks that the local key is the NEW one and continues.
  if (st.passo <= 6) {
    passo(6)
    if (fs.existsSync(arquivoNova)) {
      fs.renameSync(arquivoNova, cfg.age_key_file)
      protegeArquivo(cfg.age_key_file)
    } else if (recipient(cfg.age_key_file) !== recNova()) {
      throw new ErroConfig("[secrets] o `.rotate` sumiu e a chave local NAO e' a nova — estado inconsistente: confira antes de retomar")
    }
    const r = refresh(cfg, { env, tty })
    linhas.push(`tars secrets rotate: cache regravado (${r.chaves} chave(s))`)
    apos(6)
  }
  // 7 VERIFY — check ok, each versioned file decrypts ONLY with the new key, none cites the old one.
  if (st.passo <= 7) {
    passo(7)
    verificaRotate(cfg, st.recipient_velho, arquivos, env)
    apos(7)
  }
  // 8 END — the state and the identities' tmp go away; only what the owner commits remains.
  fs.rmSync(estadoRotate(cfg), { force: true })
  fs.rmSync(arquivoNova, { force: true })
  reapResiduo(os.tmpdir())
  const aCommitar = [cfg.sops_config, ...arquivos].filter(Boolean)
  linhas.push(`tars secrets rotate: pronto (recipient ${st.recipient_novo})`)
  if (aCommitar.length) linhas.push(`tars secrets rotate: commite ${aCommitar.join(', ')}`)
  linhas.push('tars secrets rotate: as outras maquinas pegam no proximo refresh; ate la o check delas acusa recipient desatualizado')
  linhas.push('tars secrets rotate: o historico do item no 1Password guarda o valor velho (esperado)')
  return { saida: linhas.join('\n'), status: 0 }
}

/** The local key's recipient — used only as a fallback if the state lost the old one. */
const recipienteAtual = (cfg) => (fs.existsSync(cfg.age_key_file) ? recipient(cfg.age_key_file) : null)

/**
 * `rotate` — only the OWNER runs it (automation has no reason to swap its own key). A `source`
 * other than `owner` REFUSES loudly; `owner` still goes through `podeAbrirCofre` (actor + TTY).
 */
export function rotate(cfg, { env = process.env, tty = process.stdin.isTTY, confirma = perguntaTty, hooks = {} } = {}) {
  if (cfg.source !== 'owner') {
    throw new ErroConfig("[secrets] rotate e' do dono: `source=automation` nao rotaciona (a automacao consome a chave, nao a troca)")
  }
  podeAbrirCofre(cfg, { env, tty })
  return cfg.key_scope === 'machine' ? rotateMachine(cfg, { env, confirma }) : rotateProject(cfg, { env, tty, confirma, hooks })
}

/**
 * A path declared in `[secrets]` is RELATIVE to the PROJECT (the `.ai/tars.toml` root), not
 * to the working directory: `template = "config/secrets.tpl"` holds the same running from the root or
 * from a subdirectory. Absolute and `~` keep working — `~` is the only one `path.resolve`
 * does not expand, so it leaves here already expanded.
 */
export function caminhoDoProjeto(valor, projeto) {
  const s = String(valor)
  if (s === '~') return os.homedir()
  if (s.startsWith('~/')) return path.join(os.homedir(), s.slice(2))
  if (path.isAbsolute(s)) return path.normalize(s)
  return path.resolve(projeto, s)
}

/** The `[secrets]` table of the project manifest — what `init` copies/organizes. */
function lerTabelaDoProjeto(manifest) {
  try {
    return parseToml(fs.readFileSync(manifest, 'utf8')).secrets ?? {}
  } catch {
    return null
  }
}

/** Walks up from `de` until it finds the root of a Tars project (`.ai/tars.toml`). */
function raizDoProjeto(de) {
  let d = path.resolve(de)
  for (;;) {
    if (fs.existsSync(path.join(d, '.ai', 'tars.toml'))) return d
    const pai = path.dirname(d)
    if (pai === d) return null
    d = pai
  }
}

/**
 * `KEY: op://...` on a YAML line — the format of the project's refs file
 * (`config/secrets.refs.yaml`). Accepts quoted `KEY: "op://..."` and the list form `- KEY: op://...`.
 * Returns `null` for a comment, empty line, structure key without value and for
 * any value that is NOT an `op://` ref (a clear-text value in the refs file is a defect
 * that `validaRef` denounces, not something to carry over).
 */
function linhaDeRef(linha) {
  const m = /^\s*(?:-\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*?)\s*$/.exec(linha)
  if (!m) return null
  const valor = m[2].replace(/^["']|["']$/g, '').trim()
  return /^op:\/\/\S+$/.test(valor) ? { key: m[1], ref: valor } : null
}

/**
 * The keys that the `[secrets]` section of a `.ai/tars.toml` ALREADY declares. Reads the text, section by
 * section, because what decides whether a ref enters the manifest is the MANIFEST — never the merge
 * (a key that only exists in the profile is not declared here).
 */
function chavesDaSecao(txt) {
  const chaves = []
  let dentro = false
  for (const l of String(txt).split(/\r?\n/)) {
    const cab = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/.exec(l)
    if (cab) {
      dentro = cab[1].trim() === 'secrets'
      continue
    }
    if (!dentro) continue
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l)
    if (m) chaves.push(m[1])
  }
  return chaves
}

/**
 * Assembles the `[secrets]` block of `.ai/tars.toml` from the project's REFS file
 * (`secrets.refs.yaml`: `KEY: op://...`). Only STRUCTURE — refs and paths; NO secret
 * value enters here, nor exists in the input file (R3: the value lives in the vault).
 *
 * IDEMPOTENT by construction: a field the manifest ALREADY declares is PRESERVED (with the owner's line and
 * comment) — running again changes not a single byte. A declaration that `lerConfig`
 * would refuse (without `source`, ref outside `op://`) fails LOUDLY BEFORE writing: a half-written
 * manifest would be worse than no manifest (R4).
 */
export function initManifest(_cfg, { project = process.cwd(), refs } = {}) {
  // The ROOT comes from `.ai/tars.toml` (walking up from the given directory) or, in a project that does NOT
  // have a manifest yet — the normal `init` case —, from the given directory itself: requiring the manifest
  // here would be requiring the file the command exists to create.
  const raiz = raizDoProjeto(project) ?? path.resolve(project)
  const manifest = path.join(raiz, '.ai', 'tars.toml')
  // The WORKING table is read HERE, from the file: the `cfg` that reaches `run` already went through
  // `lerConfig`, which FLATTENS the three layers into a flat object and adds resolved paths
  // (`age_key_file`, `template`, `_origem`...). Writing that object into the manifest would copy
  // patterns and machine paths into the versioned file. Whoever calls `initManifest` directly
  // passes the table in `tabela` (the test does that); the CLI only passes `cfg`.
  const secrets = _cfg?.tabela ?? lerTabelaDoProjeto(manifest) ?? _cfg ?? {}
  const arquivo = refs ? caminhoDoProjeto(refs, raiz) : path.join(raiz, 'config', 'secrets.refs.yaml')
  if (!fs.existsSync(arquivo)) {
    throw new ErroConfig(`[secrets] init: arquivo de refs ausente em ${arquivo} (use \`--refs <arquivo>\` para apontar outro)`)
  }
  const refsLidas = []
  const linhas = fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i]
    if (!l.trim() || /^\s*#/.test(l)) continue
    if (/op:\/\//.test(l) && !linhaDeRef(l)) {
      throw new ErroConfig(`[secrets] init: ${arquivo}:${i + 1} tem \`op://\` fora de \`KEY: op://...\` — ref invalida nao entra no manifesto (valor nao ecoado)`)
    }
    const r = linhaDeRef(l)
    if (r) refsLidas.push(r)
  }
  if (!refsLidas.length) {
    throw new ErroConfig(`[secrets] init: nenhuma ref \`KEY: op://...\` em ${arquivo} — nada a montar`)
  }
  // Validates BEFORE writing: `source` is mandatory by contract and `validaRef` refuses
  // (without echoing) what is not `op://`. A manifest that `lerConfig` itself rejects would be
  // an invitation to "just fill it in by hand".
  if (!secrets.source) throw new ErroConfig("[secrets] init precisa de `source` (automation | owner) para escrever um manifesto valido")
  for (const r of refsLidas) validaRef(r.ref)

  const existe = fs.existsSync(manifest)
  const txt = existe ? fs.readFileSync(manifest, 'utf8') : ''
  // "Already declared" comes from the PROVENANCE the block carries (`gerado`), not from the text nor the
  // resolved config: the text does not distinguish field from ref, and the config mixes profile and patterns
  // (a profile `source` would make the project `source` vanish from the block). A manifest WITHOUT the mark
  // is the owner's: the `[secrets]` keys stay as they are and only what is missing enters.
  const gerado = Array.isArray(secrets.gerado) ? new Set(secrets.gerado) : null
  // A manifest THIS command already assembled (has the `gerado` mark): the next run only READS.
  const montado = gerado !== null && existe && /^\s*\[secrets\]\s*$/m.test(txt)
  // What is already declared: the `gerado` mark when the manifest is this command's; otherwise the
  // keys the owner wrote in `[secrets]` — they stay as they are and only what is missing enters.
  const declarado = montado ? gerado : new Set(chavesDaSecao(txt))
  const camposDoBloco = montado ? [] : Object.entries(secrets).filter(([c]) => c !== 'gerado' && !declarado.has(c))
  const refsEntram = refsLidas.filter((r) => !declarado.has(r.key))
  const preservadas = refsLidas.filter((r) => !refsEntram.includes(r)).map((r) => r.key)
  const adicionadas = refsEntram.map((r) => r.key)
  const jaMontado = [...new Set([...(gerado ?? []), ...refsEntram.map((r) => r.key)])]

  if (existe && montado && !adicionadas.length && camposDoBloco.length === 0) {
    return { ok: true, manifest, adicionadas: [], preservadas, saida: `tars secrets init: nada a fazer em ${manifest} (${preservadas.length} ref(s) ja' declarada(s))`, status: 0 }
  }
  // Assembled: only the NEW refs are appended to the block that is already there (without repeating the header).
  // The first time (or in an owner's manifest), the block is born whole: `[secrets]`, the declared
  // fields, the mark and the refs file header.
  const linhasNovas = montado
    ? refsEntram.map((r) => `${r.key} = "${r.ref}"`)
    : [
        '# Refs do projeto (dev.19): montado de ' + path.relative(raiz, arquivo).split(path.sep).join('/') + ' — nenhum valor aqui, so\' o endereco no cofre.',
        ...refsEntram.map((r) => `${r.key} = "${r.ref}"`),
      ]
  const partes = txt ? [...txt.replace(/\s+$/, '').split('\n'), ''] : []
  if (!montado) {
    partes.push('[secrets]')
    for (const [campo, valor] of camposDoBloco) partes.push(`${campo} = ${JSON.stringify(valor)}`)
    partes.push(`gerado = ${JSON.stringify(jaMontado)}`)
  } else if (adicionadas.length) {
    // An already assembled manifest that GAINED a new ref: the mark grows along, otherwise the next run
    // would think the new ref was never assembled and repeat it forever.
    const i = partes.findIndex((l) => /^\s*gerado\s*=/.test(l))
    if (i !== -1) partes[i] = `gerado = ${JSON.stringify(jaMontado)}`
  }
  for (const l of linhasNovas) partes.push(l)
  fs.mkdirSync(path.dirname(manifest), { recursive: true })
  fs.writeFileSync(manifest, `${partes.join('\n').replace(/\n+$/, '')}\n`)
  const saida = [
    `tars secrets init: ${adicionadas.length ? adicionadas.join(', ') : '(nenhuma)'} em ${manifest}`,
    ...(preservadas.length ? [`tars secrets init: preservado o que ja' existia (${preservadas.join(', ')})`] : []),
    'tars secrets init: o VALOR vai para o cofre (`tars secrets set`); aqui so\' mora o endereco',
  ]
  return { ok: true, manifest, adicionadas, preservadas, saida: saida.join('\n'), status: 0 }
}

/**
 * `token set` — swaps the service account token. The NEW token comes from HIDDEN stdin (never
 * argv, never echo) and only replaces the old one after `op whoami` accepts it ON ITS OWN (without
 * app session, biometrics off): if it does not validate, the old one stays and the `.novo` goes away.
 */
export function tokenSet(cfg, { env = process.env, le = leOculto, spawn = spawnOp } = {}) {
  const novo = String(le('tars secrets token set: cole o TOKEN NOVO (nao aparece no terminal): ') ?? '').trim()
  if (!novo) throw new ErroConfig('[secrets] token VAZIO — nada foi trocado')
  registra(novo)
  const alvo = `${cfg.token_file}.novo`
  fs.mkdirSync(path.dirname(cfg.token_file), { recursive: true, mode: 0o700 })
  fs.rmSync(alvo, { force: true })
  fs.writeFileSync(alvo, `${novo}\n`, { mode: 0o600 })
  protegeArquivo(alvo)
  const envNovo = { ...env, OP_SERVICE_ACCOUNT_TOKEN: novo, OP_BIOMETRIC_UNLOCK_ENABLED: 'false' }
  for (const k of Object.keys(envNovo)) if (k.startsWith('OP_SESSION_')) delete envNovo[k]
  delete envNovo.OP_CONNECT_HOST
  delete envNovo.OP_CONNECT_TOKEN
  let ok = false
  let causa = ''
  try {
    const w = spawn(['whoami'], envNovo)
    ok = w.status === 0
    causa = (w.stderr || w.error?.message || '').trim()
  } catch (e) {
    causa = e.message
  }
  if (!ok) {
    fs.rmSync(alvo, { force: true })
    throw new ErroConfig('[secrets] o token novo NAO validou (`op whoami` recusou: ' + causa + ') — o antigo continua em uso')
  }
  fs.renameSync(alvo, cfg.token_file)
  protegeArquivo(cfg.token_file)
  return {
    saida:
      'tars secrets token set: token novo em uso nesta maquina; revogue o antigo no 1Password SO depois de rodar isto em todas as maquinas de automacao',
    status: 0,
  }
}

/** The OWNER module of the subcommand: the CLI only calls; the judgment stays here. */
export function run({ sub, rest = [], cfg, tabela, env = process.env, tty = process.stdin.isTTY, confirma, le }) {
  if (sub === 'rotate') return rotate(cfg, { env, tty, confirma })
  if (sub === 'token') {
    const acao = rest[0]
    if (acao !== 'set') throw new ErroConfig(`uso: tars secrets token set (recebi '${acao ?? ''}')`)
    return tokenSet(cfg, { env, le })
  }
  if (sub === 'init') {
    // `--refs` is the ONLY option: the default is `config/secrets.refs.yaml` at the project root.
    let refs = null
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--refs') refs = rest[++i]
      else if (rest[i]?.startsWith('--refs=')) refs = rest[i].slice(7)
      else throw new ErroConfig(`uso: tars secrets init [--refs <arquivo>] (recebi '${rest[i]}')`)
    }
    const r = initManifest(tabela === undefined ? cfg : { ...cfg, tabela }, { project: cfg.projeto, refs })
    return { saida: r.saida, status: r.status }
  }
  if (sub === 'refresh') {
    const r = refresh(cfg, { env, tty })
    return { saida: `tars secrets refresh: cache atualizado em ${r.cache_file} (${r.chaves} chave(s))`, status: 0 }
  }
  if (sub === 'exec') {
    const argv = rest[0] === '--' ? rest.slice(1) : rest
    return { status: exec(cfg, argv, { env }).status }
  }
  if (sub === 'check') {
    const r = check(cfg, { env })
    return { saida: format(r), status: r.ok ? 0 : 1 }
  }
  // `git-credential` (dev.19): the helper that `git` calls. The protocol input comes through
  // STDIN — `le` is injectable so the test does not depend on the console.
  if (sub === 'git-credential') {
    const verb = rest[0]
    if (verb === 'store' || verb === 'erase') return { saida: '', status: 0 } // no-op: the cache is the source
    if (verb !== 'get') throw new ErroConfig(`uso: tars secrets git-credential <get|store|erase> (recebi '${verb ?? ''}')`)
    const r = respostaCredential(cfg, (le ?? leStdin)())
    return { saida: r.saida, status: 0 }
  }
  throw new ErroConfig(`uso: tars secrets <init|refresh|exec|check|rotate|token|git-credential> (recebi '${sub ?? ''}')`)
}

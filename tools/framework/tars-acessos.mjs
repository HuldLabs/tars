#!/usr/bin/env node
// `tars acessos daneel` — GENERATES Daneel's access inventory (`acessos/daneel.md`).
// Phase 3 of the "Daneel as a real agent" task (source: /workspace/.cache/daneel-arquitetura.md
// section 4). The pattern comes from the market (Steampipe/nhi-scan inventory `diff`): the inventory is
// GENERATED, never hand-written, and the divergence between two generations is the DRIFT.
//
// WHY IT EXISTS: the `.ai/skills/daneel/SKILL.md` skill POINTS to the inventory; if the inventory
// were a hand-maintained list, it would become a second source of truth about access (dies from drift).
//
// GUARANTEES (what makes the script safe to run against the vault):
//   1. READ-ONLY: only GET/list/read. Never creates, edits or deletes anything in GitHub/1Password/host.
//   2. NEVER prints a secret VALUE: GitHub uses the API (does not show the token); 1Password lists
//      vaults/items/fields by NAME (never `op read`); the output goes through `assertSemSegredo`.
//   3. Missing credential = section becomes "(indisponivel: <motivo>)", never a lying inventory.
//
// Usage:
//   tars acessos daneel [--out <arquivo.md>] [--json]   GENERATES the inventory
//   tars acessos check  [--out <arquivo.md>]            tests each access and compares with the
//                                                       committed one (drift); != 0 when it diverges
//   node tools/framework/tars-acessos.mjs daneel --out /tmp/acessos/daneel.md
//
// Tests run WITHOUT NETWORK: the collectors receive `run`/`gh`/`op` injected (the default talks to the
// real world). See `tars-acessos.test.mjs`.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { findSecrets } from './secrets-patterns.mjs'

/** Orgs that Daneel serves today (source: `.cache/gh-daneel-push.sh`). Configurable by the caller. */
export const ORGS_PADRAO = ['HuldLabs', 'growthsbr', 'FabberLabs']
/**
 * Homelab SSH hosts. The name resolves via DNS (`nuc.czul.net`) and the IP is the LAN one
 * (`10.0.0.x`) — both are included because resolution changes with the network. Source:
 * `daneel-arquitetura.md` (`nuc` 10.0.0.220, `hermes` 10.0.0.200, `pve` 10.0.0.3).
 */
export const HOSTS_PADRAO = ['nuc.czul.net', '10.0.0.220', '10.0.0.200', '10.0.0.3']
/** Tools whose version goes into the inventory. */
export const FERRAMENTAS_PADRAO = ['op', 'gh', 'git', 'docker', 'uv']

/**
 * The default command: runs a process and returns `{ ok, out }` trimmed (never throws).
 * Extra `env` lets `OP_SERVICE_ACCOUNT_TOKEN` be injected without touching the global environment.
 */
function runnerDefault(cmd, args, { env, input, timeout = 20000 } = {}) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout,
    input,
    env: env ? { ...process.env, ...env } : process.env,
  })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim()
  return { ok: r.status === 0, out }
}

/**
 * Content guard: the output can NEVER match a secret pattern. Reuses Tars' single list
 * (`secrets-patterns.mjs`, R3) — the same file the pre-commit uses. Rejects LOUDLY if it matches.
 */
export function assertSemSegredo(texto) {
  const hits = findSecrets(texto)
  if (hits.length) throw new Error(`inventario contem padrao de SEGREDO (${hits.join(', ')}): recusado antes de gravar`)
}

/** `gh api <rota>` -> parsed JSON; `null` when it fails (the section reports "(indisponivel)"). */
function ghJson(gh, rota) {
  const r = gh(['api', rota, '--paginate'])
  if (!r.ok) return null
  // `--paginate` concatenates arrays; when the API returns a single object, there is nothing to join.
  try {
    return JSON.parse(r.out)
  } catch {
    return null
  }
}

/** Visible accounts/orgs/repos + pending invitations. Never prints the token (the API authenticates itself). */
export function coletarGitHub({ gh }) {
  const eu = gh(['api', 'user', '--jq', '.login'])
  const login = eu.ok ? eu.out.trim() : null
  if (!login) return { ok: false, motivo: 'sem credencial do gh (rode como Daneel)' }

  const orgs = (ghJson(gh, 'user/orgs') ?? []).map((o) => o.login)
  const repos = []
  for (const org of orgs) {
    const lista = ghJson(gh, `orgs/${org}/repos?per_page=100&type=all`) ?? []
    for (const r of lista) {
      const p = r.permissions ?? {}
      repos.push({
        org,
        nome: r.full_name,
        visibilidade: r.private ? 'privado' : 'publico',
        nivel: p.admin ? 'admin' : p.push ? 'push' : p.pull ? 'pull' : 'nenhum',
      })
    }
  }
  // User (non-org) repos come in with the login as "org".
  const meus = ghJson(gh, 'user/repos?per_page=100&affiliation=owner') ?? []
  for (const r of meus) {
    if (repos.some((x) => x.nome === r.full_name)) continue
    const p = r.permissions ?? {}
    repos.push({ org: login, nome: r.full_name, visibilidade: r.private ? 'privado' : 'publico', nivel: p.admin ? 'admin' : p.push ? 'push' : 'pull' })
  }
  const convites = (ghJson(gh, 'user/repository_invitations') ?? []).map((i) => ({ repo: i.repository?.full_name ?? '?', expira: i.expires_at?.slice(0, 10) ?? '-' }))
  const convitesOrg = (ghJson(gh, 'user/memberships/orgs') ?? []).filter((m) => m.state === 'pending').map((m) => ({ org: m.organization?.login ?? '?' }))
  return { ok: true, login, orgs, repos, convites, convitesOrg }
}

/**
 * Vaults and item/field NAMES that the SA can see (`op vault list`, `op item list`, `op item get
 * --format=json`). NEVER `op read`/`--reveal`: no value leaves the vault. A failure on one item does not
 * take down the rest.
 */
export function coletar1Password({ op }) {
  const vaults = op(['vault', 'list', '--format=json'])
  if (!vaults.ok) return { ok: false, motivo: 'sem service account do 1Password' }
  let lista
  try {
    lista = JSON.parse(vaults.out)
  } catch {
    return { ok: false, motivo: 'resposta ilegivel do op vault list' }
  }
  const cofres = []
  for (const v of lista) {
    const itens = op(['item', 'list', '--vault', v.id, '--format=json'])
    let arr = []
    try {
      arr = itens.ok ? JSON.parse(itens.out) : []
    } catch {
      arr = []
    }
    const comCampos = []
    for (const it of arr) {
      const det = op(['item', 'get', it.id, '--format=json', '--fields', 'label'])
      let campos = []
      try {
        const obj = det.ok ? JSON.parse(det.out) : null
        if (Array.isArray(obj)) campos = obj.map((f) => f.label).filter(Boolean)
        else if (obj?.fields) campos = obj.fields.map((f) => f.label).filter(Boolean)
      } catch {
        campos = []
      }
      comCampos.push({ titulo: it.title, campos })
    }
    cofres.push({ nome: v.name, itens: comCampos })
  }
  return { ok: true, cofres }
}

/** SSH hosts: can it get in? passwordless sudo? — tested with `true` and `sudo -n true`, never with a secret. */
export function coletarHosts({ ssh, hosts = HOSTS_PADRAO }) {
  const lista = []
  for (const host of hosts) {
    const entra = ssh(host, ['true'])
    if (!entra.ok) {
      lista.push({ host, entra: false, sudo: null, motivo: 'sem acesso com a chave da Daneel' })
      continue
    }
    const sudo = ssh(host, ['sudo', '-n', 'true'])
    lista.push({ host, entra: true, sudo: sudo.ok })
  }
  return { ok: true, hosts: lista }
}

/** Tool versions (one line each). A missing tool does not take down the section. */
export function coletarFerramentas({ run, ferramentas = FERRAMENTAS_PADRAO }) {
  return {
    ok: true,
    ferramentas: ferramentas.map((f) => {
      const r = run(f, ['--version'])
      return { nome: f, versao: r.ok ? r.out.split('\n')[0].trim() : '(ausente)' }
    }),
  }
}

/**
 * Assembles the inventory as DATA (not markdown) — the markdown is only the projection. Thus the same
 * result serves `--json` and the drift `diff` between two generations.
 */
export function montarInventario({ gh, op, ssh, run, orgs = ORGS_PADRAO, hosts = HOSTS_PADRAO, ferramentas = FERRAMENTAS_PADRAO } = {}) {
  return {
    gerado_em: new Date().toISOString().slice(0, 10),
    github: coletarGitHub({ gh }),
    onepassword: coletar1Password({ op }),
    hosts: coletarHosts({ ssh, hosts }),
    ferramentas: coletarFerramentas({ run, ferramentas }),
    orgs_consultadas: orgs,
  }
}

/** Projection of the inventory into markdown. Sorts repos so the drift `diff` is stable. */
export function renderInventario(inv) {
  const L = ['# Acessos da Daneel', '', `Gerado em ${inv.gerado_em} — NAO editar a mao (rode \`tars acessos daneel\`).`, '']

  L.push('## GitHub')
  if (!inv.github.ok) L.push(`- _(indisponivel: ${inv.github.motivo})_`)
  else {
    L.push(`- Conta: \`${inv.github.login}\``)
    L.push(`- Orgs: ${inv.github.orgs.join(', ') || '-'}`)
    L.push('', '| Repo | Visibilidade | Permissao |', '|---|---|---|')
    for (const r of [...inv.github.repos].sort((a, b) => a.nome.localeCompare(b.nome))) {
      L.push(`| \`${r.nome}\` | ${r.visibilidade} | ${r.nivel} |`)
    }
    L.push('', `- Convites pendentes (repo): ${inv.github.convites.map((c) => c.repo).join(', ') || '-'}`)
    L.push(`- Convites pendentes (org): ${inv.github.convitesOrg.map((c) => c.org).join(', ') || '-'}`)
  }

  L.push('', '## 1Password')
  if (!inv.onepassword.ok) L.push(`- _(indisponivel: ${inv.onepassword.motivo})_`)
  else {
    for (const v of inv.onepassword.cofres) {
      L.push(`- **\`${v.nome}\`** (${v.itens.length} itens)`)
      for (const it of v.itens) L.push(`  - \`${it.titulo}\` — campos: ${it.campos.join(', ') || '-'}`)
    }
    L.push('', '_Somente nomes: nenhum valor de campo e lido ou registrado._')
  }

  L.push('', '## Hosts SSH')
  if (!inv.hosts.ok) L.push('- _(indisponivel)_')
  else {
    L.push('| Host | Entra | sudo (NOPASSWD) |', '|---|---|---|')
    for (const h of inv.hosts.hosts) L.push(`| ${h.host} | ${h.entra ? 'sim' : 'nao'} | ${h.sudo === null ? '-' : h.sudo ? 'sim' : 'nao'} |`)
  }

  L.push('', '## Ferramentas')
  for (const f of inv.ferramentas.ferramentas) L.push(`- \`${f.nome}\`: ${f.versao}`)
  L.push('')
  return L.join('\n')
}

/**
 * Full flow: collect -> assemble -> RENDER -> GUARD against secrets -> write.
 * The guard runs on the FINAL TEXT (the artifact), not on the input — it is what actually goes to disk.
 */
export function gerarAcessos({ gh, op, ssh, run, hosts, ferramentas, out, log = console.log } = {}) {
  const inv = montarInventario({ gh, op, ssh, run, hosts, ferramentas })
  const md = renderInventario(inv)
  assertSemSegredo(md)
  if (out) {
    const alvo = resolve(out)
    mkdirSync(dirname(alvo), { recursive: true })
    writeFileSync(alvo, md)
    log(`inventario escrito em ${alvo}`)
  }
  return { inv, md }
}

/**
 * The real dependencies (they talk to the world) — the tests inject their own.
 * The GitHub PAT comes in by ENV (`GH_TOKEN`/`GITHUB_TOKEN`), never in a config file nor
 * in the remote URL: `gh` reads the variable by itself. Same for the 1Password SA token. No
 * value is printed — `gh`/`op` authenticate internally.
 * SSH: the default path is the session's `nuc.sh`/`daneel-ssh.sh` helper (reads the key via the SA,
 * `IdentityAgent=none`); `DANEEL_SSH` points to the helper when it is not in the project cwd.
 * Without the helper, it falls back to a plain `ssh daneel@host` — which only works if the key is already
 * in the ssh-agent, which is NOT Daneel's POP (that is why the helper exists).
 */
export function depsReais(env = process.env) {
  const opEnv = env.OP_SERVICE_ACCOUNT_TOKEN ? { OP_SERVICE_ACCOUNT_TOKEN: env.OP_SERVICE_ACCOUNT_TOKEN } : undefined
  const ghEnv = env.GH_TOKEN ? { GH_TOKEN: env.GH_TOKEN } : env.GITHUB_TOKEN ? { GITHUB_TOKEN: env.GITHUB_TOKEN } : undefined
  const helper = env.DANEEL_SSH
  return {
    gh: (args) => runnerDefault('gh', args, { env: ghEnv }),
    op: (args) => runnerDefault('op', args, { env: opEnv }),
    ssh: helper
      ? (host, cmd) => runnerDefault('bash', [helper, host, ...cmd])
      : (host, cmd) => runnerDefault('ssh', ['-o', 'BatchMode=yes', '-o', 'IdentityAgent=none', '-o', 'ConnectTimeout=8', `daneel@${host}`, ...cmd]),
    run: (cmd, args) => runnerDefault(cmd, args),
  }
}

/**
 * DRIFT: the new generation against the COMMITTED one. The generation DATE is noise (changes every time) and is left out
 * of the comparison — what matters is the access list. Returns `null` when there is nothing to
 * compare (committed file missing = first commit, not drift), otherwise the list of
 * diverging lines (with the `+`/`-` sign), in the order of the new file.
 */
export function compararDrift({ commitado, novo }) {
  if (commitado == null) return null
  const limpa = (s) => String(s).split('\n').filter((l) => !/^Gerado em /.test(l))
  const a = limpa(commitado)
  const b = limpa(novo)
  if (a.join('\n') === b.join('\n')) return []
  const setA = new Set(a)
  const setB = new Set(b)
  const divergentes = []
  for (const l of a) if (!setB.has(l)) divergentes.push(`- ${l}`)
  for (const l of b) if (!setA.has(l)) divergentes.push(`+ ${l}`)
  return divergentes
}

/** Reads the committed inventory at the given path (or `null` when the file does not exist yet). */
export function lerCommitado(arquivo) {
  if (!arquivo || !existsSync(resolve(arquivo))) return null
  return readFileSync(resolve(arquivo), 'utf8')
}

/**
 * `tars acessos check [--out <arquivo.md>]` — TESTS each access for real (same collection as
 * `daneel`) and compares with the COMMITTED inventory. Divergence = drift: someone changed access
 * (org/repo/host/vault) without regenerating. Output != 0 when there is drift (R4 — loud failure).
 * Without a committed file, the check does not invent drift: it reports "nada a comparar".
 */
export function checarDrift({ commitado, novo } = {}) {
  const divergentes = compararDrift({ commitado, novo })
  if (divergentes === null) return { ok: true, motivo: 'sem inventario commitado para comparar (rode `tars acessos daneel --out <arquivo>`)', divergentes: [] }
  return { ok: divergentes.length === 0, motivo: divergentes.length ? `${divergentes.length} linha(s) divergem do commitado` : 'inventario em dia (nenhum drift)', divergentes }
}

/** `tars acessos <sub>` — thin dispatch; the judgment lives in the functions above. */
export function runAcessos({ sub, rest = [], env = process.env, log = console.log } = {}) {
  const i = rest.indexOf('--out')
  const out = i === -1 ? null : rest[i + 1]
  if (sub === 'daneel') {
    const { md } = gerarAcessos({ ...depsReais(env), out, log })
    if (!out || rest.includes('--json')) log(md)
    return { md }
  }
  if (sub === 'check') {
    const { md } = gerarAcessos({ ...depsReais(env) })
    const commitado = out ? lerCommitado(out) : null
    const r = checarDrift({ commitado, novo: md })
    log(`tars acessos check — ${r.motivo}`)
    for (const d of r.divergentes) log(`  ${d}`)
    if (!r.ok) process.exitCode = 1
    return r
  }
  throw new Error(`use \`tars acessos daneel|check [--out <arquivo.md>]\` (recebi '${sub ?? ''}')`)
}

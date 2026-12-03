// `tars self-update` (dev.23) — update Tars with ONE command, without `gh` and without compiling.
//
// Downloads the newest Release (or `--version V`), picks the machine's binary (x86/ARM, glibc
// or musl), checks the sha256 against the `sha256sums` of the same Release, swaps the executable
// itself (atomic rename) and runs `sync --upgrade` in the current project, if it has
// `.ai/tars.toml`. Already at the requested version = nothing changes (idempotent).
//
// Repo: `TARS_REPO` (default HuldLabs/tars). Public repo: downloads WITHOUT a token. If the anonymous
// request fails (rate limit, private repo), it retries with GH_TOKEN > GITHUB_TOKEN >
// `gh auth token`. The token never goes to argv, log or URL — only in the request header.
//
//   tars self-update [--version 0.0.1-dev.23] [--no-sync] [--check]
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { compareVersions } from './tars-upgrade.mjs'

const REPO = process.env.TARS_REPO ?? 'HuldLabs/tars'
const API = 'https://api.github.com'

/** Asset name for the machine. musl = Alpine (no glibc). */
export function assetName({ arch = process.arch, musl = isMusl() } = {}) {
  const a = { x64: 'amd64', arm64: 'arm64' }[arch]
  if (!a) throw new Error(`self-update: arquitetura sem binario publicado: ${arch}`)
  return `tars-linux-${a}${musl ? '-musl' : ''}`
}

export function isMusl() {
  if (existsSync('/etc/alpine-release')) return true
  const r = spawnSync('ldd', ['--version'], { encoding: 'utf8' })
  return /musl/i.test(`${r.stdout ?? ''}${r.stderr ?? ''}`)
}

/** sha256 of `nome` inside the `sha256sums` text; absent = loud error. */
export function shaDe(sums, nome) {
  const linha = sums.split('\n').find((l) => l.trim().split(/\s+/)[1]?.replace(/^\*/, '') === nome)
  if (!linha) throw new Error(`self-update: ${nome} ausente do sha256sums da Release`)
  return linha.trim().split(/\s+/)[0]
}

export function token(env = process.env) {
  if (env.GH_TOKEN) return env.GH_TOKEN
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN
  const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8', env })
  return r.status === 0 ? r.stdout.trim() : null
}

/** Picks the Release: the requested version, or the newest (pre-release included — the ecosystem lives on them). */
export function escolher(releases, version) {
  const tag = version ? `v${version.replace(/^v/, '')}` : null
  const r = tag ? releases.find((x) => x.tag_name === tag) : releases.find((x) => !x.draft)
  if (!r) throw new Error(`self-update: Release ${tag ?? '(nenhuma)'} nao encontrada em ${REPO}`)
  return r
}

export async function selfUpdate({ atual, version = null, exe = process.execPath, fetchFn = fetch, env = process.env, log = console.log, nome = assetName() } = {}) {
  // Running from source (`node tars.mjs`), the execPath is node: swapping would overwrite the runtime.
  if (/(^|\/)(node|bun)(\.exe)?$/.test(exe)) throw new Error("self-update: so' o binario publicado se atualiza (rodando pelo fonte: git pull).")
  // mise owns what is under its installs: a swapped binary is undone in silence by the next `mise install` (B6).
  if (/\/mise\/installs\//.test(exe)) throw new Error(`self-update: ${exe} belongs to mise; change the version there (\`mise use -g <tool>@<version>\`) or install the binary outside mise.`)
  const h = { 'X-GitHub-Api-Version': '2022-11-28' }
  let tk // so' buscado se a anonima falhar; depois disso vale para o resto
  const get = async (url, accept) => {
    let r = tk ? null : await fetchFn(url, { headers: { ...h, Accept: accept } })
    if (!r?.ok) {
      tk ??= token(env)
      if (!tk) throw new Error(`self-update: ${r.status} em ${url.replace(/\?.*/, '')} sem token (limite de taxa? defina GH_TOKEN ou faca \`gh auth login\` e tente de novo).`)
      r = await fetchFn(url, { headers: { ...h, Authorization: `Bearer ${tk}`, Accept: accept } })
    }
    if (!r.ok) throw new Error(`self-update: ${r.status} em ${url.replace(/\?.*/, '')}`)
    return r
  }
  const rel = escolher(await (await get(`${API}/repos/${REPO}/releases?per_page=20`, 'application/vnd.github+json')).json(), version)
  const alvo = rel.tag_name.replace(/^v/, '')
  // Without `--version`, only FORWARD: whoever is on a newer version than the last Release stays.
  if (alvo === atual || (!version && atual && compareVersions(alvo, atual) < 0)) {
    log(`self-update: ja' em ${atual} (nada muda).`)
    return { mudou: false, versao: atual }
  }
  const asset = (n) => {
    const a = rel.assets.find((x) => x.name === n)
    if (!a) throw new Error(`self-update: ${rel.tag_name} nao tem o asset ${n}`)
    return a.url
  }
  const sums = await (await get(asset('sha256sums'), 'application/octet-stream')).text()
  const bin = Buffer.from(await (await get(asset(nome), 'application/octet-stream')).arrayBuffer())
  const got = createHash('sha256').update(bin).digest('hex')
  if (got !== shaDe(sums, nome)) throw new Error(`self-update: sha256 de ${nome} NAO bate com o sha256sums — nada trocado.`)
  // pid in the name: two self-updates on the same HOME (shared container) do not fight over the same .tmp
  const tmp = join(dirname(exe), `.tars-${alvo}.${process.pid}.tmp`)
  writeFileSync(tmp, bin)
  chmodSync(tmp, 0o755)
  renameSync(tmp, exe) // atomico: quem roda o binario velho nao ve arquivo pela metade
  log(`self-update: ${atual} -> ${alvo} (${nome}, sha256 conferido) em ${exe}`)
  return { mudou: true, versao: alvo }
}

/** The new binary is in place and its sync failed: say why, not only that (TARS-BUG-6). */
export const syncFailure = (r) =>
  `self-update: binary replaced, but \`sync --upgrade\` failed (${r.error?.message ?? (r.signal ? `signal ${r.signal}` : `exit ${r.status}`)}): ${(r.stderr ?? '').trim() || 'no error output'}`

// --- CLI (thin dispatch in tars.mjs) ---------------------------------------
export async function cli(rest, { atual, project = process.cwd() } = {}) {
  const i = rest.indexOf('--version')
  const version = i === -1 ? null : rest[i + 1]
  const r = await selfUpdate({ atual, version })
  if (!r.mudou || rest.includes('--no-sync')) return r
  if (!existsSync(join(project, '.ai', 'tars.toml'))) return r
  // The NEW binary does the sync: it is the one that loads the new version's catalog.
  const s = spawnSync(process.execPath, ['sync', '--upgrade'], { cwd: project, encoding: 'utf8' })
  process.stdout.write(s.stdout ?? '')
  if (s.status !== 0) throw new Error(syncFailure(s))
  return r
}

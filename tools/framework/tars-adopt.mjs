// `tars adopt` — the adoption ROADMAP for a PRE-EXISTING repo (dev.19).
//
// WHY IT EXISTS: `tars init` creates a minimal `.ai/tars.toml` in a repo that already exists, and
// `tars sync` pushes what is declared — but whoever arrives with a years-old repo does not know WHAT is missing
// nor the ORDER. The roadmap was scattered in the head of whoever adopted segtools (R3): here
// it becomes data, one item per capability, with the command line alongside.
//
// READ-ONLY (owner's rule): diagnoses and names the command of each item. NEVER changes
// anything — not `.githooks/`, not `core.hooksPath`, not the manifest. What changes things is `tars
// sync`/`tars secrets init`, cited in the roadmap and run by the owner.
//
// The judgment lives HERE (R3); `tars.mjs` only dispatches. The probes reuse the owner's
// primitives (`hooksPathOf`, `effectiveHooksPath`, `declaredGitHooks`, `OWNED`, `GIT_HOOKS`), so
// that the roadmap and sync never diverge on what a Tars hook is.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { lerDecisoes } from './tars-catalog.mjs'
import { join, resolve } from 'node:path'
import {
  OWNED,
  GIT_HOOKS,
  declaredGitHooks,
  effectiveHooksPath,
  findTarsSafely,
  hooksPathOf,
  parseToml,
  readVersion,
} from './tars-sync.mjs'

/** Reads the project's `.ai/tars.toml` (empty if absent/unreadable — the roadmap flags what is missing). */
export function lerManifest(project) {
  const file = join(project, '.ai', 'tars.toml')
  if (!existsSync(file)) return { file, manifest: null }
  try {
    return { file, manifest: parseToml(readFileSync(file, 'utf8')) }
  } catch {
    return { file, manifest: null, ilegivel: true }
  }
}

/** The project's `git` when there is one; outside a repo there is no hook or `core.hooksPath` to judge. */
function temGit(project) {
  return existsSync(join(project, '.git'))
}

/**
 * Git hooks OUTSIDE Tars: a file that exists in `core.hooksPath` but does NOT carry the sync's
 * authorship mark (`OWNED`). It is the manual hook that `writeGitHooks` refuses to overwrite —
 * the roadmap must FLAG IT before the owner runs sync and hits the error.
 *
 * `prepared` is what sync would write (the target declared in `[gates]` + the twin
 * `prepare-commit-msg`); a foreign file OUTSIDE that target also counts (a live manual hook that
 * sync would not even try to touch).
 */
export function hooksAlheios(project, manifest) {
  if (!temGit(project)) return []
  const hp = effectiveHooksPath(project)
  const dir = join(project, hp)
  if (!existsSync(dir)) return []
  const alvos = new Set(GIT_HOOKS)
  // The `prepare-commit-msg` goes with the `commit-msg` (the pair is a single thing, §writeGitHooks).
  if (declaredGitHooks(manifest ?? {}).includes('commit-msg')) alvos.add('prepare-commit-msg')
  const out = []
  for (const hook of [...alvos].sort()) {
    const file = join(dir, hook)
    if (!existsSync(file)) continue
    let corpo
    try {
      corpo = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    if (!corpo.includes(OWNED)) out.push(`${hp}/${hook}`)
  }
  return out
}

/** Roadmap item: stable `id`, `estado` (`ok`|`falta`|`aviso`) and the COMMAND that closes it. */
function item(id, titulo, estado, detalhe, comando) {
  return { id, titulo, estado, detalhe, comando }
}

/**
 * Builds the adoption roadmap — READ-ONLY. Each item declares the current state (what already exists
 * in the repo) and the command that closes what is missing; `falta` drops the exit code, `aviso` does not.
 *
 * The ORDER is the execution order: without the manifest there is no `[gates]` to declare, and without
 * `core.hooksPath` enabled the hooks on disk never run (git swallows the commit silently).
 */
export function adopt({ project } = {}) {
  const root = resolve(project ?? process.cwd())
  const { file, manifest, ilegivel } = lerManifest(root)
  const itens = []

  // 1. Manifest — the root of everything: without `.ai/tars.toml` sync does not know what to pull.
  const temManifesto = manifest !== null
  itens.push(
    item(
      'manifesto',
      '.ai/tars.toml (manifesto do consumidor)',
      temManifesto ? 'ok' : 'falta',
      temManifesto
        ? file.replace(`${root}/`, '')
        : ilegivel
          ? `.ai/tars.toml ilegivel: ${file}`
          : 'sem `.ai/tars.toml` — o sync nao tem o que puxar',
      'tars init',
    ),
  )

  // 2. Catalog base — `.ai/base/` is what sync copies; without a lock there is no pinned version.
  const temLock = existsSync(join(root, '.ai', 'tars.lock'))
  const locked = temLock ? JSON.parse(readFileSync(join(root, '.ai', 'tars.lock'), 'utf8')).tars?.version : null
  const tars = findTarsSafely()
  const engine = tars && readVersion(tars)
  const stale = Boolean(locked && engine && locked !== engine) // B5: plain `tars sync` refuses this case
  const temBase = existsSync(join(root, '.ai', 'base')) || temManifesto
  itens.push(
    item(
      'base',
      'base sincronizada do catalogo (.ai/base + .ai/tars.lock)',
      temManifesto && temBase ? (temLock && !stale ? 'ok' : 'aviso') : 'falta',
      !temManifesto
        ? 'depende do manifesto (item anterior)'
        : stale
          ? `lock on ${locked}, engine on ${engine}`
          : temLock
          ? 'tars.lock presente'
          : 'sem `.ai/tars.lock` — a versao do catalogo nao esta pinada',
      stale ? 'tars sync --upgrade' : 'tars sync',
    ),
  )

  // 3. Git hooks + core.hooksPath — declaring the gate IS asking for the hook (TARS-BUG-4).
  const gits = declaredGitHooks(manifest ?? {})
  const hp = hooksPathOf(root)
  const usando = hp !== null || existsSync(join(root, '.githooks'))
  const alheios = hooksAlheios(root, manifest)
  const hooksEstado = !temManifesto || !gits.length
    ? 'falta'
    : alheios.length
      ? 'aviso'
      : hp === null
        ? 'falta'
        : 'ok'
  itens.push(
    item(
      'hooks',
      `hooks do git (.githooks + core.hooksPath) [${gits.length ? gits.join(', ') : 'nenhum gate declarado'}]`,
      hooksEstado,
      !gits.length
        ? 'nenhum `[gates].<hook git>` declarado no `.ai/tars.toml`'
        : alheios.length
          ? `hook MANUAL fora do Tars (sem a marca de autoria): ${alheios.join(', ')} — o sync nao sobrescreve; use \`tars sync --adopt <hook>\``
          : hp === null
            ? `core.hooksPath nao aponta para os hooks (${effectiveHooksPath(root)})`
            : `core.hooksPath=${hp}`,
      'tars sync (com --adopt <hook> quando houver hook manual)',
    ),
  )

  // 4. Project-local gates — the policy only the consumer has (a gate with `/` in the name).
  const locais = Array.isArray(manifest?.gates?.local) ? manifest.gates.local : []
  itens.push(
    item(
      'gates-locais',
      '[gates].local (gates do proprio projeto)',
      !temManifesto ? 'falta' : locais.length ? 'ok' : 'aviso',
      locais.length ? locais.join(', ') : 'nenhum gate local declarado — so` a base (aceitavel para adotar)',
      'declarar `[gates].local` no .ai/tars.toml',
    ),
  )

  // 5. Project doctrines (the doctrine->gate->proof pair that `tars doctor` enforces). The catalog
  // base already brings the ones of the `catalogo` scope; the project declares ITS OWN in `[[doctrine]]`.
  const doutrinasProjeto = Array.isArray(manifest?.doctrine) ? manifest.doctrine.length : 0
  const temDoutrinas = existsSync(join(root, '.ai', 'doctrines.toml')) || doutrinasProjeto > 0
  itens.push(
    item(
      'doutrinas',
      'doutrinas do projeto ([[doctrine]] no .ai/tars.toml)',
      temManifesto ? (temDoutrinas ? 'ok' : 'aviso') : 'falta',
      doutrinasProjeto
        ? `${doutrinasProjeto} doutrina(s) [[doctrine]] declarada(s)`
        : 'sem doutrina propria — as do escopo `catalogo` ja` valem (rodar `tars doctor` para ver)',
      'tars doctor',
    ),
  )

  // 5b. Baseline of the gates (B3.3): a pre-existing repo already has debt; without the baseline the
  // first commit fails everything and the way out becomes `--no-verify`. The baseline names the old debt
  // and the gate only fails what is NEW.
  const temLinhaBase = existsSync(join(root, '.ai', 'gates-baseline.json'))
  itens.push(
    item(
      'baseline',
      'linha de base dos gates (.ai/gates-baseline.json)',
      temManifesto ? (temLinhaBase ? 'ok' : 'aviso') : 'falta',
      temLinhaBase ? 'linha de base gravada — o gate reprova so` o que e` novo' : 'sem linha de base — a divida que ja` existe reprova o primeiro commit',
      'tars gates baseline',
    ),
  )

  // 6. Secrets vault — only when the repo has secrets; the manifest's `[secrets]` declares it.
  const temSecrets = manifest?.secrets != null && typeof manifest.secrets === 'object'
  itens.push(
    item(
      'secrets',
      '[secrets] (cofre cifrado do projeto)',
      temManifesto ? (temSecrets ? 'ok' : 'aviso') : 'falta',
      temSecrets ? 'tabela [secrets] declarada' : 'sem `[secrets]` — so` se o repo tiver segredo',
      temSecrets ? 'tars secrets check' : 'tars secrets init --refs <arquivo-de-refs>',
    ),
  )

  // 7. AI-layer memory — the index that boot reads (`.ai/memory/INDEX.md`).
  const temMemoria = existsSync(join(root, '.ai', 'memory'))
  const temIndice = existsSync(join(root, '.ai', 'memory', 'INDEX.md'))
  itens.push(
    item(
      'memoria',
      'memoria da camada .ai (.ai/memory/INDEX.md)',
      temMemoria ? (temIndice ? 'ok' : 'aviso') : 'aviso',
      temMemoria ? (temIndice ? '.ai/memory/INDEX.md presente' : 'pasta .ai/memory sem INDEX.md') : 'sem `.ai/memory/`',
      'tars memory audit (ou criar .ai/memory/INDEX.md)',
    ),
  )

  // 8. BACKLOG and HANDOFF — the pair the method requires of a repo that is already running (novo-repo §3/§7).
  const temBacklog = existsSync(join(root, 'BACKLOG.md'))
  const temHandoff = existsSync(join(root, 'HANDOFF.md'))
  itens.push(
    item(
      'backlog',
      'BACKLOG.md + HANDOFF.md (o par do metodo)',
      temBacklog && temHandoff ? 'ok' : 'aviso',
      [temBacklog ? 'BACKLOG.md' : 'falta BACKLOG.md', temHandoff ? 'HANDOFF.md' : 'falta HANDOFF.md'].join(' · '),
      'tars handoff check',
    ),
  )

  // 9. `.cache/` is the only disposable place: it must be out of git (seld, 2026-12-03).
  const ignorado = git(root, ['check-ignore', '-q', '.cache/x']) === 0
  itens.push(item('cache-fora-do-git', '.cache/ ignorado pelo git', ignorado ? 'ok' : 'falta', ignorado ? '.cache/ ignorado' : '.cache/ pode ser commitado', 'pôr `.cache/` no .gitignore'))

  // 10. Boot of the agent: rules on top of the boot files, and where this repo runs.
  const boot = ['CLAUDE.md', 'AGENTS.md'].filter((f) => !existsSync(join(root, f)) || !readFileSync(join(root, f), 'utf8').includes('tars:boot'))
  itens.push(item('boot', 'rules no topo de CLAUDE.md e AGENTS.md', boot.length ? 'aviso' : 'ok', boot.length ? `sem as marcas tars:boot: ${boot.join(', ')}` : 'marcas presentes', 'declarar `rules` e rodar `tars sync`'))
  const rt = manifest?.runtime ?? {}
  const semRt = ['container', 'user', 'path'].filter((k) => !rt[k])
  itens.push(item('runtime', '[runtime] (onde o agente opera este repo)', semRt.length ? 'aviso' : 'ok', semRt.length ? `faltam: ${semRt.join(', ')}` : `${rt.user}@${rt.container}:${rt.path}`, 'declarar [runtime] container, user e path no .ai/tars.toml'))

  // A warning is a decision only when its reason is written (`adopt/<id>` in catalog-decisions.json).
  const decisoes = lerDecisoes(root)
  for (const i of itens) {
    const porque = String(decisoes[`adopt/${i.id}`]?.because ?? '').trim()
    if (i.estado === 'aviso' && porque.length >= 20) Object.assign(i, { decidido: true, detalhe: `${i.detalhe} · decidido: ${porque}` })
  }
  const semMotivo = itens.filter((i) => i.estado === 'aviso' && !i.decidido)
  const falta = itens.filter((i) => i.estado === 'falta')
  const aviso = itens.filter((i) => i.estado === 'aviso')
  return { project: root, itens, falta, aviso, semMotivo, ok: falta.length === 0 && semMotivo.length === 0, hooksAlheios: alheios }
}

/** One line per item: `ESTADO  id  titulo` + the detail and the command below. */
export function format({ project, itens, falta, aviso, semMotivo = [] }, log = console.log) {
  log(`tars adopt — roteiro de adocao (SO' LEITURA) · ${project}`)
  const rotulo = { ok: 'OK', falta: 'FALTA', aviso: 'AVISO' }
  for (const i of itens) {
    log(`${rotulo[i.estado].padEnd(6)} ${i.id.padEnd(13)} ${i.titulo}`)
    if (i.detalhe) log(`       ${i.detalhe}`)
    if (i.estado !== 'ok') log(`       -> ${i.comando}`)
  }
  if (semMotivo.length) log(`\n${semMotivo.length} aviso(s) sem motivo escrito (${semMotivo.map((i) => i.id).join(', ')}): corrija, ou registre "adopt/<id>": { "porque": "..." } em .ai/catalog-decisions.json.`)
  log(
    falta.length
      ? `\n${falta.length} item(ns) FALTANDO (${falta.map((i) => i.id).join(', ')}); ${aviso.length} aviso(s). Nada foi alterado — rode os comandos acima.`
      : `\nnenhum item faltando${aviso.length ? ` (${aviso.length} aviso(s))` : ''}. Nada foi alterado.`,
  )
}

const git = (cwd, args) => spawnSync('git', args, { cwd, stdio: 'ignore' }).status

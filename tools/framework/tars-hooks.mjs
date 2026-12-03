#!/usr/bin/env node
// `tars hooks <hook>` — the gates ENGINE (docs/TARS.md §Modelo, slice 4).
//
// Reads `[gates]` from the consumer project's `.ai/tars.toml` and runs, IN THE DECLARED ORDER, the
// base gates (`.ai/base/gates/<nome>/`) and the LOCAL ones (project path). It stops at the
// first that fails (rc != 0), prints its output and exits != 0. A declared gate that is ABSENT
// = a LOUD failure (a gate that vanishes cannot become a commit that passes).
//
// WHY BASE FIRST: the base is the common floor (message, secret, broad add) and cheap; the
// local one is the project policy, which can be expensive. `local` in the manifest only runs in the
// `local` and `pre-commit` hooks — in `pre-push` it stays out on purpose: pre-push is
// the EXPENSIVE gate (the whole tree) and segtools does not repeat the local gate there.
//
// Usage:
//   node <tars>/tools/framework/tars-hooks.mjs <hook> [hook args...]
//   TARS_PROJECT=<dir>  consumer project root (default: climbs from cwd until it finds .ai/)
//
// What the gate receives: the hook arguments as they are (e.g.: the message file in
// `commit-msg`, §1 of segtools' `.githooks/`), `TARS_PROJECT` in the environment, `TARS_GATE`
// with the name, `TARS_GATE_PARAMS` with the JSON of the manifest's `[gates.params.<nome>]` and
// `TARS_ACTOR` ('agent'|'human') — who writes the commit, decided ONCE here
// (`tars-actor.mjs`).
//
// CONDITIONAL GATE (dev.8): `[gates.params.<nome>.when]` in the manifest, e.g. `actor = "agent"`,
// makes the gate run ONLY when the context matches; outside that it is skipped WITH LOG (never in
// silence). Without `[gates.params.<nome>.when]` the gate runs as always.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOOKS, parseToml } from './tars-sync.mjs'
import { actor, avalia, descreveWhen } from './tars-actor.mjs'
import { jsRuntime } from './tars-runtime.mjs'

export const HERE = dirname(fileURLToPath(import.meta.url))
export const BASE = 'base'

/** Climbs from `start` until it finds the consumer project's `.ai/tars.toml`. */
export function findProject(start = process.cwd()) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    const file = join(dir, '.ai', 'tars.toml')
    if (existsSync(file)) return { project: dir, file }
    if (dirname(dir) === dir) throw new Error('nao achei `.ai/tars.toml` (use TARS_PROJECT=<dir>)')
  }
}

/**
 * What is left to run, in the declared order: base first, then local. An item with `/`
 * is a PROJECT path (local gate); a simple name is a catalog item. A local gate listed in
 * `pre-commit` stays out of `pre-push` (the expensive gate).
 */
export function planGates(manifest, alvo) {
  // `prepare-commit-msg` is the TWIN of `commit-msg`: it has no list of its own in the manifest — it
  // runs the SAME gates as `commit-msg`, but in the `--inject` step (the emoji goes in before the
  // message is validated). Without its own manifest, the pair stays a single thing (R3).
  if (alvo === 'prepare-commit-msg') alvo = 'commit-msg'
  if (!HOOKS.includes(alvo)) throw new Error(`hook desconhecido: '${alvo}' (use ${HOOKS.join(', ')})`)
  // `gates.params` is configuration, not a gate list: out of the scan.
  const listas = (nome) => (Array.isArray(manifest.gates?.[nome]) ? manifest.gates[nome] : [])
  const base = HOOKS.filter((h) => h === alvo && h !== 'local').flatMap((h) =>
    // An item with `/` is a gate of the project and runs in the hook that lists it; it was dropped in silence (B1, TARS-BUG-30).
    listas(h).map((g) => (g.includes('/') ? { nome: g, origem: 'local', caminho: g } : { nome: g, origem: 'base' })),
  )
  // In `local`, simple names are accepted for symmetry (a local gate may be bare);
  // in the other hooks, a bare item in `local` does not exist in `.ai/base/` and would be a phantom.
  const doLocal = (alvo === 'pre-commit' ? ['local'] : []).flatMap((h) =>
    listas(h).filter((g) => g.includes('/')).map((nome) => ({ nome, origem: 'local', caminho: nome })),
  )
  const local = alvo === 'local' ? listas('local').map((g) => ({ nome: g, origem: 'local', caminho: g })) : doLocal
  return [...base, ...local]
}

/**
 * The project IS the catalog (Tars consuming itself, sync's `self` mode): `.ai/VERSION`
 * marks the Tars root. Here the base is not `.ai/base/` — it IS `.ai/` itself (copying
 * `.ai/gates/` to `.ai/base/` would be the duplication R3 forbids).
 */
export function isCatalog(project) {
  // The consumer may also have `.ai/VERSION` (segtools does, an inheritance from when Tars was born from it):
  // only whoever has the VERSION and does NOT have `tars.lock` is the catalog — every synced consumer has the lock.
  return existsSync(join(project, '.ai', 'VERSION')) && !existsSync(join(project, '.ai', 'tars.lock'))
}

/** Where the gate lives: base in `.ai/base/gates/<nome>/` (or `.ai/gates/` in the catalog), local in the project. */
export function target(project, hook, item) {
  if (item.origem === 'local') return join(project, item.caminho)
  const base = isCatalog(project) ? join(project, '.ai', 'gates') : join(project, '.ai', BASE, 'gates')
  return join(base, item.nome)
}

/** Gate command: folder => its `gate.mjs` (or the single `.mjs`/`.sh`); file => itself.
 *  The JS runtime comes from the SINGLE resolver (`tars-runtime.mjs`): in the compiled binary
 *  `process.execPath` is `tars` itself, not a runtime — building the command with it made the
 *  binary swallow the gate path as an argument and exit 0 (Incident: silent gate). */
export function command(dir, hook, runtime) {
  const js = (alvo) => [runtime.cmd, alvo]
  if (!statSync(dir).isFile()) {
    // `prepare-commit-msg`: the step is the validator's `--inject` (injects the type emoji),
    // not the `gate.mjs` that only VALIDATES. The validator travels with the gate (catalog item = folder).
    if (hook === 'prepare-commit-msg') {
      const inject = join(dir, 'validate-commit.mjs')
      if (existsSync(inject)) return [...js(inject), '--inject']
    }
    const gate = join(dir, 'gate.mjs')
    if (existsSync(gate)) return js(gate)
    // Gate with a same-named command tip (`no-add-all/no-add-all.mjs`, BUG-16).
    const homonimo = join(dir, `${basename(dir)}.mjs`)
    if (existsSync(homonimo)) return js(homonimo)
    return null
  }
  if (dir.endsWith('.mjs')) return js(dir)
  if (dir.endsWith('.sh')) return ['sh', dir]
  // Python always runs through `uv` (never the host python3); without `uv` the spawn fails and the gate fails LOUD.
  if (dir.endsWith('.py')) return ['uv', 'run', '--no-project', 'python', dir]
  return null
}

/** The commit message: git passes its file in the hook's `$1`. Unreadable = no msg. */
function mensagemDoHook(hook, args) {
  const arquivo = hook === 'commit-msg' ? args[0] : null
  return arquivo && existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
}

/**
 * Runs the whole hook. Returns {ok, rodados, falhou}; the CLI translates it to the exit code.
 * `log`/`err` are injectable for the test (each gate's output goes to the terminal, inherited).
 * `env` is the caller's environment (default: the process's) — it is what says whether whoever
 * writes is the AGENT or the human, and it goes along to the gate.
 */
export function runHooks({ hook, manifest, project, args = [], log = console.log, err = console.error, spawn = spawnSync, env = process.env } = {}) {
  const rodados = []
  // The `when` context: who called (env) + the message (the `$1` file in commit-msg).
  // The actor is resolved ONCE (R3) and travels in the gate's env — the gate does not recompute what the
  // engine already knows, and a `lesson = "agent"` in the manifest judges by the SAME actor.
  const ctx = { env, msg: mensagemDoHook(hook, args) }
  ctx.actor = actor(ctx)
  // An agent commits only as the declared bot: a worker's `git config user.email` in a worktree changes every worktree
  // of the repo, and the signature stays valid (03/12: nine commits authored by `t <a@b>` reached main).
  const bot = manifest.identity?.git_email
  if (hook === 'commit-msg' && ctx.actor === 'agent' && bot) {
    const ident = spawnSync('git', ['var', 'GIT_AUTHOR_IDENT'], { cwd: project, env, encoding: 'utf8' }).stdout ?? ''
    const email = /<([^>]*)>/.exec(ident)?.[1]
    if (email !== bot) {
      err(`identity: an agent commits as ${bot}, but git would author as ${email || 'nobody'}; check \`git config --show-origin user.email\`.`)
      return { ok: false, rodados, falhou: { nome: 'identity', motivo: 'author' } }
    }
  }
  // The runtime of the `.mjs` gates is resolved ONCE (R3) and passed to whoever builds the command.
  // With NO runtime, it fails before touching any gate: an "ok" here would be the silent gate.
  const runtime = jsRuntime()
  if (!runtime) {
    const nome = planGates(manifest, hook).find((g) => g.origem === 'base')?.nome ?? hook
    err(`gate ${nome}: nenhum runtime JS (node/bun) — os gates .mjs NAO rodam (instale node ou bun).`)
    return { ok: false, rodados, falhou: { nome, motivo: 'sem-runtime' } }
  }
  for (const item of planGates(manifest, hook)) {
    const dir = target(project, hook, item)
    if (!existsSync(dir)) {
      err(`gate ${item.nome}: NAO ENCONTRADO em ${dir} — o manifesto declara e o arquivo nao existe (rode tars sync).`)
      return { ok: false, rodados, falhou: { nome: item.nome, motivo: 'ausente' } }
    }
    const cmd = command(dir, hook, runtime)
    if (!cmd) {
      err(`gate ${item.nome}: nao sei executar ${dir} (esperado pasta com gate.mjs, ou arquivo .mjs/.sh/.py).`)
      return { ok: false, rodados, falhou: { nome: item.nome, motivo: 'sem-exec' } }
    }
    const params = manifest.gates?.params?.[item.nome] ?? {}
    // `when` in the manifest = gate CONDITIONAL on the context (e.g.: `actor = "agent"`). No match:
    // SKIP, saying the reason — skipping silently would be the gate that vanishes, only on purpose.
    // Without `when`, `avalia` returns true and the behavior is as always.
    if (!avalia(params.when, ctx)) {
      log(`gate ${item.nome}: pulado (when ${descreveWhen(params.when)})`)
      continue
    }
    log(`gate ${item.nome}`)
    const r = spawn(cmd[0], [...cmd.slice(1), ...args], {
      stdio: 'inherit',
      env: { ...env, ...runtime.env, TARS_PROJECT: project, TARS_GATE: item.nome, TARS_GATE_PARAMS: JSON.stringify(params), TARS_ACTOR: ctx.actor },
    })
    rodados.push(item.nome)
    if (r.error) {
      err(`gate ${item.nome}: FALHOU — nao consegui executar (${r.error.message}).`)
      return { ok: false, rodados, falhou: { nome: item.nome, motivo: 'exec' } }
    }
    if (r.status !== 0) {
      err(`\ngate ${item.nome}: FALHOU (exit ${r.status}).`)
      return { ok: false, rodados, falhou: { nome: item.nome, motivo: 'rc', rc: r.status } }
    }
  }
  log(`tars hooks ${hook}: ${rodados.length} gate(s) ok.`)
  return { ok: true, rodados }
}

// --- CLI -------------------------------------------------------------------
// `TARS_AS_MODULE` turns off auto-run when `tars.mjs` imports the module in
// `bun build --compile` mode (there the import.meta.url of every embedded module becomes the entrypoint's).
// `TARS_GATE` marks the gate run by `command()`: there `argv[1]` is the GATE's (e.g.:
// `.ai/gates/gitleaks/gate.mjs`), not ours — without this exclusion the guard fires in the gate
// and our CLI swallows its arguments.
if (!process.env.TARS_AS_MODULE && !process.env.TARS_GATE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const [hook, ...args] = process.argv.slice(2)
  if (!hook) {
    console.error(`uso: tars-hooks.mjs <${HOOKS.join('|')}> [args do hook]`)
    process.exit(2)
  }
  try {
    // TARS_PROJECT points to the project root; the `.ai/` directory comes in as a shortcut (whoever writes
    // the hook body has `.ai` at hand via `$(git rev-parse --show-toplevel)/.ai`).
    let start = process.env.TARS_PROJECT ?? process.cwd()
    if (existsSync(join(start, 'tars.toml'))) start = dirname(start)
    const found = findProject(start)
    const manifest = parseToml(readFileSync(found.file, 'utf8'))
    const r = runHooks({ hook, manifest, project: found.project, args })
    process.exit(r.ok ? 0 : 1)
  } catch (e) {
    console.error(`tars hooks: ${e.message}`)
    process.exit(1)
  }
}

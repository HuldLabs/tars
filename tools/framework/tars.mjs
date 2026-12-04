#!/usr/bin/env node
// `tars` — the Tars's single ENTRY POINT (docs/TARS.md §Agnóstico de runtime).
//
// Why it exists: the consumer may be a Python-ONLY repo (uv/venv, no Node), and the README
// asked for `node <tars>/tools/framework/tars-sync.mjs`. There is no new logic here (R3): the
// file only DISPATCHES to what already exists — `tars-sync.mjs` (init/sync/check),
// `tars-hooks.mjs` (gate note) and `tars-promote.mjs` (promotion). This file is also
// the target of `bun build --compile`, and the binary runs without Node installed.
//
// Usage:
//   tars init [--tars <dir>] [--project <dir>]
//   tars sync [--check] [--adopt <hook>]... [--tars <dir>] [--project <dir>]
//   tars check [--tars <dir>] [--project <dir>]      # shortcut for `sync --check`
//   tars hooks <pre-commit|commit-msg|pre-push|local> [hook args...]
//   tars promote --area <memory|skill|gate> --item <nome> [--project <dir>] [--tars <dir>]
//   tars --help
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
// Each command's owners come in through a STATIC import: `bun build --compile` only embeds
// what it sees at build time — `await import(join(home(), 'tars-sync.mjs'))` became
// `/$bunfs/root/tars-sync.mjs` and the binary died at runtime (Incident: dist/tars perde modulo).
// This import comes FIRST and on purpose: it sets `TARS_AS_MODULE`, which turns off the
// auto-run of the OWNER modules (under `--compile` the import.meta.url of every embedded module becomes
// the entrypoint's, and their guard fired main on import — `--help` answered `sync`).
import './tars-as-module.mjs'
import * as promote from './tars-promote.mjs'
import * as curationMod from './tars-curation.mjs'
import * as hooks from './tars-hooks.mjs'
import * as syncMod from './tars-sync.mjs'
import * as gitMod from './tars-git.mjs'
import * as doctorMod from './tars-doctrines.mjs'
import * as verifyMod from './tars-verify.mjs'
import * as memoryMod from './tars-memory.mjs'
import * as aiMemory from './ai-memory.mjs'
import * as refsMod from './tars-check-refs.mjs'
import * as handoffMod from './tars-handoff.mjs'
import { sessionAudit } from './tars-session-audit.mjs'
import * as upgradeMod from './tars-upgrade.mjs'
// `tars release-notes` (dev.20): the Release notes generated from the CHANGELOG + artifacts.
import * as releaseNotesMod from './tars-release-notes.mjs'
// `tars release prepare` (dev.31): prints the body of the final version PR (template + top section of
// the CHANGELOG). It only prints; the owner lives in its own module (R3).
import * as releasePrepareMod from './tars-release-prepare.mjs'
// `tars self-update` (dev.23): downloads the Release, checks the sha256, swaps the binary and runs sync.
import * as selfUpdateMod from './tars-self-update.mjs'
// `tars gates baseline` (item B3.3 of the gates axis): the adoption baseline — the old
// debt stays named and the gate only fails what is new. The owner lives in its own module.
import * as gatesBaselineMod from './tars-gates-baseline.mjs'
// `tars incident` (TARS-INCIDENTE-AUTO): the ledger is no longer written by hand. The OWNER module
// lives in tars-incident.mjs; here only the thin dispatch (R3).
import * as incidentMod from './tars-incident.mjs'
// `tars secrets` (dev.9): the PROJECT vault, declared in `[secrets]` of `.ai/tars.toml`.
// Like doctor, the owner lives in the `tars-secrets.mjs` module; here only the thin dispatch (R3).
import * as secretsMod from './tars-secrets.mjs'
import { injetar } from './tars-secrets-inject.mjs'
// The everyday operations (compare/fingerprint/set/copy/move/rm/scan/import) live in
// their own module and reuse the owner's primitives — here one only chooses WHO dispatches (R3).
import * as secretsOps from './tars-secrets-ops.mjs'
// `tars acessos daneel` (phase 3 of the automation identity): GENERATES the Daneel's access
// inventory. Read-only and with no secret value; the judgment lives in the owner module (R3).
import * as acessosMod from './tars-acessos.mjs'
// `tars identity` (TARS-BUG-5): the project's automation identity (bot SSH key,
// provision/revoke/verify). Reuses the `tars secrets` vault; the judgment lives in the owner
// module (R3) — here only the thin dispatch and the reading of `[identity]`.
import * as identityMod from './tars-identity.mjs'
// `tars adopt` (dev.19): the adoption PLAYBOOK for a pre-existing repo — READ-ONLY. The
// judgment lives in the owner module (tars-adopt.mjs); here only the thin dispatch (R3).
import * as adoptMod from './tars-adopt.mjs'
import * as adoptionMod from './tars-adoption.mjs'
import * as catalogMod from './tars-catalog.mjs'
// SLICE 2A: the catalog EMBEDDED in the binary. The STATIC import is what makes
// `bun build --compile` see and embed it (`tars-embedded.mjs` is GENERATED at build by
// `tars-embed-catalog.mjs`; see `defaultTars`). Only `materializar` is used here.
import { firstDifference, materializar } from './tars-embedded-runtime.mjs'

// The compiled binary's `import.meta.url` points at the embedded module; `process.execPath`
// covers the rest. In both cases the base is the SIBLING of `tars.mjs`.
const HERE = dirname(fileURLToPath(import.meta.url))
const COMPILED = fileURLToPath(import.meta.url).startsWith('/$bunfs/')

/** Walks up from `start` until it finds a Tars repo (`.ai/VERSION`); `null` if there is none. */
function findRoot(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.ai', 'VERSION'))) return dir
    if (dirname(dir) === dir) return null
  }
}

// When COMPILED, the module lives in `/$bunfs/root/...` — worthless. The catalog root
// becomes the repo where the BINARY lives (`process.execPath`), walking up until it finds `.ai/VERSION`.
// Order: `--tars` > `TARS_HOME` > this default > cwd (source). Without it, running the binary outside
// the Tars repo died with "nao achei a raiz do Tars" (Incident: dist/tars perde modulo).
//
// SLICE 2A (binary without checkout): when the binary does NOT live in a checkout (release asset,
// `FROM scratch` image with only `/tars`), there is no repo above it. It falls back to the EMBEDDED CATALOG
// (`tars-embedded.mjs`, generated at build): materialized in the user cache, it becomes the TARS_HOME.
function defaultTars() {
  if (!COMPILED) return null
  // A binary inside a checkout only adopts its catalog at the SAME version: at another one, it lied about
  // its own version (dev.29 candidate answered dev.28, Kerr 01/11).
  // Same version is not enough: a checkout on an older branch with the same version number gave its catalog to a
  // candidate built from `main` (dev.31-rc.2, 04/12). The checkout wins only with the same files as the binary.
  const embutido = materializar()
  const raiz = findRoot(dirname(process.execPath))
  if (!raiz || !embutido || syncMod.readVersion(raiz) !== syncMod.readVersion(embutido)) return embutido ?? raiz
  const diff = firstDifference(raiz)
  if (diff === null) return raiz
  console.error(`aviso: o checkout ${raiz} difere do catalogo do binario (${diff}); uso o catalogo do binario`)
  return embutido
}

const args = process.argv.slice(2)
const cmd = args[0] ?? '--help'

/** The CATALOG root, when it can be known: `TARS_HOME` > repo found from the binary. */
function tarsHome() {
  // In the binary, a checkout of another version in TARS_HOME lied in --version and check (BUG-14).
  if (COMPILED && process.env.TARS_HOME) {
    const proprio = defaultTars()
    if (syncMod.readVersion(process.env.TARS_HOME) === syncMod.readVersion(proprio)) return process.env.TARS_HOME
    console.error(`aviso: TARS_HOME (${process.env.TARS_HOME}) e' de outra versao; ignorado, uso o catalogo do binario`)
    return proprio
  }
  if (process.env.TARS_HOME) return process.env.TARS_HOME
  const d = defaultTars()
  return d && !d.startsWith('/$bunfs/') ? d : null
}

/** Resolves the modules' base path: sibling of the script or of the compiled binary. */
function home() {
  // `TARS_HOME` (docs/README) wins; otherwise this file's directory.
  const base = process.env.TARS_HOME ? join(process.env.TARS_HOME, 'tools', 'framework') : HERE
  return base
}

const USAGE = [
  'uso: tars <comando> [opcoes]',
  '',
  '  init                       cria .ai/tars.toml minimo e sincroniza o declarado',
  '  sync [--check|--upgrade]   puxa o declarado para .ai/base/ (--check: so valida;',
  '                             --upgrade: troca DECLARADA de versao, motor != lock)',
  '    --adopt <hook>           adota o hook do projeto (guarda o original em <hook>.bak); sem',
  '                             ele, hook sem a marca de autoria do Tars NAO e sobrescrito',
  '  check                      atalho de `sync --check` (o gate)',
  '  adopt [--prove|--verify]          roteiro de adocao de repo PRE-EXISTENTE: lista o que falta e',
  '                             o comando de cada item (hooks, gates, baseline, secrets,',
  '                             memoria, doutrinas) e acusa hook manual fora do Tars.',
  '                             SO` LEITURA: diagnostica, nao altera (exit != 0 se falta algo).',
  '  catalog [--json|--md]      o catalogo x este repo: adotado, recusado ou pendente',
  '    --migrate                renames the old decisions file and its Portuguese keys',
  '    --refuse <area/item> --because <motivo>  grava a recusa com o hash da ficha lida',
  '  hooks <hook> [args...]     roda os gates do hook (pre-commit|commit-msg|pre-push|post-commit|local)',
  '  promote --area <> --item   sobe um item comprovado do projeto para o catalogo',
  '  curation [--advance --reviewed <r,..>] [--json]  rotina por PONTEIRO: le so` o delta de conhecimento',
  '                             (<ponteiro>..HEAD) dos repos vizinhos e lista o que andou',
  '  upgrade-notes [--from <>]  imprime as notas de upgrade entre a versao do lock e a atual',
  '  release-notes --version V  notas da Release (CHANGELOG + --dist/--image/--repo/--run/--prev)',
  '  self-update [--version V]  baixa a Release, confere o sha256, troca o binario e roda sync --upgrade',
  '  --version                  imprime a versao do Tars',
  '  doctor [--json]            confere doutrina x gate x prova (exit != 0 em PHANTOM/DRIFT)',
  '  gates baseline [--prune]   grava a LINHA DE BASE da adocao (.ai/gates-baseline.json): o',
  '                             gate reprova so` o que NAO esta` na base. `--prune` aplica o',
  '                             ratchet (tira o que ja` nao reprova — a base so` encolhe)',
  '  verify <arquivo>           roda os `verify` de um bloco de claims e cobra o `expect` (exit',
  '                             != 0 em PHANTOM/sem negativo/excesso de [ASSUMED]); `-` le stdin',
  '  check-refs <prompt.md>     cobra que a DECISAO citada no despacho exista na arvore: sha',
  '                             ancestral de HEAD e caminho presente (exit != 0 se invisivel)',
  '  session audit <transcript> <out>   what the owner asked and the agent measured that is not in the repo',
  '  handoff check [HANDOFF.md] valida a secao do TOPO (proximo passo, sha, data, branch no git;',
  '                             intencao opcional); exit != 0 quando o cursor esta morto',
  '  memory audit [--file]      cobra a FONTE de cada fato (arquivo/ancora/hash): reprova em',
  '                             MISSING, ancora ausente ou DRIFT do trecho; sem hash = aviso',
  '  memory migrate             renames the Portuguese keys of the ledger and of the memory',
  '  incident add --title T     registra a falha no ledger de incidentes do PROJETO (id/data/repo',
  '    --what X --cause C         gerados; recusa campo vazio nomeando-o). Marca `recurrence` e',
  '    --fix R                    imprime RECORRENTE: <ids> quando ja repetiu (>= 2 -> lembrete',
  '    [--tags a,b] [--source F]  de harness-postmortem). Tudo em uma linha so.',
  '',
  '  secrets init [--refs <f>]  monta o bloco [secrets] do .ai/tars.toml do arquivo de refs',
  '  secrets refresh            abre o cofre (1Password) e regrava o cache cifrado do projeto',
  '  secrets exec -- <cmd...>   roda <cmd> com o cache decifrado no env SO do filho (sem shell)',
  '  secrets check              julga chave/token/cache/recipient/ambiente SEM abrir o cofre',
  '  secrets rotate             DONO: gera a chave age nova, troca no cofre e recifra os',
  '                             versionados; retomavel por `<dir>/rotate.state`',
  '  secrets token set          DONO: troca o token da service account (lido do stdin oculto)',
  '  secrets compare <a> <b>    compara dois enderecos em tempo constante; imprime so` igual ou',
  '                             diferente (exit 0/1). Enderecos: op://cofre/item/campo, file:<cam>,',
  '                             env:<NOME> e cache:<NOME> (os dois ultimos so` como ORIGEM)',
  '  secrets fingerprint <a>    identidade PUBLICA de uma chave (recipient age / impressao SSH)',
  '  secrets set <op://...>     DONO: grava um valor no cofre (stdin oculto, --from-file 600 ou',
  '                             --from <endereco>); rele` e compara antes do ok',
  '  secrets copy|move <a> <b>  le`, grava e CONFIRMA; move so` apaga a origem apos o compare',
  '  secrets rm <a>             [s/N]: cofre ARQUIVA (--archive), file: apaga, env: tira a linha',
  '                             persistente (--em <arquivo> ou HKCU\\Environment no Windows)',
  '  acessos daneel             GERA o inventario de acessos da Daneel (--out <arquivo.md>): so',
  '                             nomes (cofres/campos/repos/hosts), nunca valor de segredo',
  '  acessos check [--out <f>]  TESTA cada acesso e compara com o inventario commitado;',
  '                             divergencia = drift (exit != 0)',
  '  identity show [--json]     IDENTIDADE de automacao do projeto: ator, ref do cofre,',
  '                             impressao PUBLICA da chave, hosts (nunca valor de segredo)',
  '  identity verify [--host H] confere chave (0600) x cofre x known_hosts (pinned) x',
  '                             autorizacao no host; read-only; exit != 0 no que faltar',
  '  identity provision         DONO (TTY): escreve a chave do bot (0600) a partir do cofre',
  '  identity revoke            DONO: apaga a chave local e NOMEIA os hosts a limpar',
  '  identity sign-setup        assinatura de commit por SSH: gpg.format/signingkey/',
  '                             allowedSignersFile no git do projeto; idempotente; --force',
  '                             --from-cache: chave do cache para key_file, .pub e allowed_signers;',
  '                             --global: grava no git global (container com .git compartilhado)',
  '',
  '  secrets scan [--onde X]    procura segredo em rc/profile, historico, transcripts, git',
  '                             (gitleaks) e templates; reporta so` arquivo:linha + o padrao',
  '  secrets import <env>       DONO: grava cada NOME=VALOR como campo do --item op://cofre/item',
  '  secrets exec -- <cmd...>   idem; fora de TTY (ou com --redact) a saida do filho e redigida;',
  '                             --only A,B entrega so` esses nomes ao filho',
  '',
  '  --help                     esta ajuda',
  '',
  'Opcoes comuns: --tars <dir> (raiz do catalogo), --project <dir> (raiz do consumidor).',
  'Sem Node instalado, e o que o binario compilado (`dist/tars`) responde.',
].join('\n')

/** Delegation: imports the command's OWNER module and calls the exported function (nothing reimplemented). */
async function sync(action, rest, project) {
  const mod = syncMod
  const opts = {
    tars: resolve(argValue(rest, '--tars') ?? tarsHome() ?? mod.findTars()),
    project: resolve(argValue(rest, '--project') ?? project),
  }
  if (action === 'init') return void (await mod.init(opts))
  const r = await mod.sync({ ...opts, check: rest.includes('--check'), upgrade: rest.includes('--upgrade'), adopt: argValues(rest, '--adopt') })
  if (rest.includes('--check')) {
    const bad = r.missing.length || r.stale.length || r.absent.length
    if (bad) {
      console.error('\nbase do Tars inconsistente (rode `tars sync`).')
      process.exit(1)
    }
    console.log('base do Tars ok.')
  }
}

async function runHooksCommand(rest, project) {
  const [hook, ...rawArgs] = rest
  if (!hook) throw new Error('falta o hook: use `tars hooks <pre-commit|commit-msg|prepare-commit-msg|pre-push|post-commit|local> [args]`')
  const mod = hooks
  const { parseToml } = syncMod
  // `--project` also applies here: without it the consumer repo could only be found via TARS_PROJECT.
  // And it leaves the args list: they go whole to the gate (the `--project` is not the gate's).
  const at = rawArgs.indexOf('--project')
  const hookArgs = at === -1 ? rawArgs : rawArgs.filter((_, i) => i !== at && i !== at + 1)
  let start = (at === -1 ? null : rawArgs[at + 1]) ?? project ?? process.env.TARS_PROJECT
  if (!start) {
    // The GIT hook lands here: it runs with the consumer's cwd and does not export any project
    // (incident 11/10: the `prepare-commit-msg` generated by sync died with "nao achei o
    // projeto"). The cwd IS the project when it has a manifest; beyond that, a loud error as before.
    if (existsSync(join(process.cwd(), '.ai', 'tars.toml'))) start = process.cwd()
  }
  if (!start) throw new Error('nao achei o projeto (use --project <dir> ou TARS_PROJECT=<dir>)')
  if (existsSync(join(start, 'tars.toml'))) start = dirname(start)
  const found = mod.findProject(start)
  const manifest = parseToml(readFileSync(found.file, 'utf8'))
  const r = mod.runHooks({ hook, manifest, project: found.project, args: hookArgs })
  process.exit(r.ok ? 0 : 1)
}

async function promoteCommand(rest, project) {
  const mod = promote
  const area = argValue(rest, '--area')
  const item = argValue(rest, '--item')
  if (!mod.AREA?.[area]) throw new Error(`use --area <memory|skill|gate> e --item <nome>`)
  if (!item) throw new Error('falta --item <nome>')
  await mod.AREA[area]({
    tars: resolve(argValue(rest, '--tars') ?? tarsHome() ?? mod.findTars()),
    project: resolve(argValue(rest, '--project') ?? project),
    item,
  })
  console.log('promocao escrita no working tree do Tars (nao commitada: revise antes).')
}

/** `tars curation` — routine by POINTER (docs/CURATION.md): measures the delta, does not generalize. */
async function curationCommand(rest, project) {
  const mod = curationMod
  const tars = resolve(argValue(rest, '--tars') ?? tarsHome() ?? syncMod.findTars())
  const reposDir = resolve(argValue(rest, '--repos') ?? join(tars, '..'))
  const stateFile = resolve(argValue(rest, '--state') ?? join(tars, '.ai', 'curation.json'))
  const reviewed = (argValue(rest, '--reviewed') ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const r = mod.curate({ reposDir, stateFile, reviewed, advance: rest.includes('--advance') })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else mod.report(r)
}

/** `tars git prune` — thin dispatch to the owner module (no git logic here). */
async function gitCommand(rest, project) {
  const sub = rest[0]
  if (sub !== 'prune') throw new Error(`use \`tars git prune [--remote] [--dry-run]\` (recebi '${sub ?? ''}')`)
  await gitMod.gitPrune({
    project: resolve(project ?? process.cwd()),
    remote: rest.includes('--remote'),
    dryRun: rest.includes('--dry-run'),
  })
}

/**
 * The doctor's OWNER module is loaded AT CALL TIME: the static `import` above enters the
 * `bun build --compile` bundle and, without Node, an old `./dist/tars doctor` does not see the new module
 * (Incident: dist/tars perde modulo — the static import family). In source it is identical; in the
 * binary, the file next to the executable wins. A failure here (no network/file) falls back to the static one.
 */
async function doctorModulo() {
  if (COMPILED && tarsHome()) {
    try {
      return await import(pathToFileURL(join(tarsHome(), 'tools', 'framework', 'tars-doctrines.mjs')).href)
    } catch {
      /* falls back to the static one */
    }
  }
  return doctorMod
}

/** `tars doctor` — thin dispatch to the owner module (the classification lives there, not here). */
async function doctorCommand(rest, project) {
  const r = (await doctorModulo()).doctor({
    tars: resolve(argValue(rest, '--tars') ?? tarsHome() ?? syncMod.findTars()),
    project: resolve(argValue(rest, '--project') ?? project ?? process.cwd()),
  })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else doctorMod.format(r)
  if (r.faltando.length) process.exit(1)
}

/**
 * `tars gates baseline [--prune] [--json]` — the adoption BASELINE (item B3.3).
 *
 * In an adoption the debt already exists: demanding everything green at once becomes `--no-verify`. Here the
 * violations of TODAY go to `.ai/gates-baseline.json` (versioned, per gate, `arquivo:linha` +
 * snippet hash) and the gate starts failing only what is NOT in the baseline. `--prune` applies the
 * ratchet: it removes from the baseline what no longer fails (the baseline only shrinks).
 *
 * What COLLECTS lives in the owner module (`tars-gates-baseline.mjs`); here one only dispatches (R3).
 */
async function gatesCommand(rest, project) {
  const root = resolve(argValue(rest, '--project') ?? project ?? process.cwd())
  const coleta = gatesBaselineMod.coletarProjeto(root)
  if (rest.includes('--prune')) {
    const base = gatesBaselineMod.podar(gatesBaselineMod.lerBaseline(root), coleta)
    const r = gatesBaselineMod.gravarBaseline(root, base)
    if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
    else console.log(`tars gates: base podada — ${r.itens} isencao(oes) em ${r.gates} gate(s) (${r.caminho})`)
    return
  }
  const base = gatesBaselineMod.consolidar(coleta)
  const r = gatesBaselineMod.gravarBaseline(root, base)
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else {
    console.log(`tars gates: linha de base gravada — ${r.itens} violacao(oes) em ${r.gates} gate(s)`)
    console.log(`  ${r.caminho}`)
    console.log('  O gate reprova so` o que NAO esta` na base. Conserte e rode --prune (a base encolhe).')
  }
}

/** `tars verify <arquivo>` — thin dispatch: the parser and the judgment live in the owner module. */
async function verifyCommand(rest) {
  const mod = verifyMod
  const cwd = argValue(rest, '--cwd')
  const arquivo = rest.filter((a, i) => !a.startsWith('--') && rest[i - 1] !== '--cwd')[0]
  if (!arquivo) throw new Error('uso: tars verify <arquivo|-> [--cwd <dir>] [--json]')
  const r = mod.verify({
    caminho: arquivo === '-' ? null : resolve(arquivo),
    texto: arquivo === '-' ? readFileSync(0, 'utf8') : undefined,
    cwd: resolve(cwd ?? process.cwd()),
  })
  if (rest.includes('--json')) console.log(JSON.stringify({ ...r, claims: r.claims.map(({ saida, ...c }) => c) }, null, 2))
  else mod.format(r)
  if (r.falhas.length) process.exit(1)
}

/** `tars memory audit [--file <jsonl>] [--json]` — thin dispatch (the judgment lives in the owner module). */
async function memoryCommand(rest, project) {
  const sub = rest[0]
  if (sub === 'migrate') {
    const memory = join(resolve(argValue(rest, '--project') ?? project ?? process.env.TARS_PROJECT ?? process.cwd()), '.ai', 'memory')
    for (const f of ['incident-ledger.jsonl', 'operational-memory.jsonl']) console.log(`${f}: ${aiMemory.migrateKeys(join(memory, f))} entries renamed`)
    return
  }
  if (sub !== 'audit') throw new Error(`use \`tars memory migrate\` or \`tars memory audit [--file <jsonl>] [--json]\` (recebi '${sub ?? ''}')`)
  const raiz = resolve(project ?? process.env.TARS_PROJECT ?? process.cwd())
  const file = resolve(argValue(rest, '--file') ?? join(raiz, '.ai', 'memory', 'operational-memory.jsonl'))
  const r = memoryMod.auditMemory(file, { root: raiz })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else console.log(memoryMod.format(r))
  if (!r.ok) process.exit(1)
}

/** `tars incident add ...` — thin dispatch: the judgment lives in the owner module (tars-incident). */
async function incidentCommand(rest, project) {
  const sub = rest[0]
  if (sub !== 'add') throw new Error(`use \`tars incident add --title T --what X --cause C --fix R [--tags a,b] [--source F]\` (recebi '${sub ?? ''}')`)
  const raiz = resolve(project ?? process.env.TARS_PROJECT ?? process.cwd())
  // The ledger belongs to the consumer PROJECT (`.ai/memory/incident-ledger.jsonl`), never the catalog's.
  const file = resolve(argValue(rest, '--file') ?? join(raiz, '.ai', 'memory', 'incident-ledger.jsonl'))
  const r = incidentMod.incidentAdd({
    title: argValue(rest, '--title'),
    what: argValue(rest, '--what'),
    cause: argValue(rest, '--cause'),
    fix: argValue(rest, '--fix'),
    tags: argValue(rest, '--tags'),
    source: argValue(rest, '--source'),
    repo: argValue(rest, '--repo') ?? basename(raiz),
    hoje: argValue(rest, '--date') ?? new Date().toISOString().slice(0, 10),
    file,
  })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else console.log(incidentMod.format(r))
}

/** `tars check-refs <prompt.md|->` — thin dispatch: the parse and the judgment live in the owner module. */
async function checkRefsCommand(rest, project) {
  const cwd = argValue(rest, '--cwd')
  const arquivo = rest.filter((a, i) => !a.startsWith('--') && rest[i - 1] !== '--cwd')[0]
  if (!arquivo) throw new Error('uso: tars check-refs <prompt.md|-> [--cwd <dir>] [--json]')
  const r = refsMod.checkRefs(arquivo === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(arquivo), 'utf8'), {
    cwd: resolve(cwd ?? project ?? process.cwd()),
  })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else console.log(refsMod.format(r))
  if (!r.ok) process.exit(1)
}

/** `tars session audit <transcript> <out dir>` */
async function sessionCommand([sub, transcript, out], project) {
  if (sub !== 'audit' || !transcript || !out) throw new Error('use `tars session audit <transcript.jsonl> <out dir>`')
  const r = await sessionAudit({ root: resolve(project ?? process.cwd()), transcript, out })
  console.log(`${r.owner} owner message(s) in owner.md, ${r.answers} answer(s) in unregistered.md, ${r.broken} unreadable line(s): ${resolve(out)}`)
}

/** `tars handoff check [HANDOFF.md]` — thin dispatch: the judgment lives in the owner module. */
async function handoffCommand(rest, project) {
  const sub = rest[0]
  if (sub !== 'check') throw new Error(`use \`tars handoff check [HANDOFF.md] [--cwd <dir>] [--json]\` (recebi '${sub ?? ''}')`)
  const arquivo = rest.slice(1).filter((a, i, l) => !a.startsWith('--') && l[i - 1] !== '--cwd')[0]
  // The git `cwd` is the PROJECT's (the HANDOFF talks about its repo's shas/branches), not the
  // caller's: running the binary from inside Tars over another repo's HANDOFF had to
  // judge the other repo. Without `--cwd`, the HANDOFF's own directory wins.
  const cwd = resolve(argValue(rest, '--cwd') ?? project ?? (arquivo ? dirname(resolve(arquivo)) : process.cwd()))
  const dias = argValue(rest, '--dias')
  const r = handoffMod.checkHandoff(resolve(arquivo ?? join(cwd, 'HANDOFF.md')), { cwd, dias: dias ? Number(dias) : undefined })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else console.log(handoffMod.format(r))
  if (!r.ok) process.exit(1)
}

/**
 * `tars secrets <refresh|exec|check>` — thin dispatch: the judgment lives in the owner module. The
 * `[secrets]` table is read from the PROJECT's `.ai/tars.toml` by the sync parser (R3: a single
 * parser); the resolved config is what goes to the module.
 */
async function secretsCommand(rest, project) {
  const start = resolve(project ?? process.env.TARS_PROJECT ?? process.cwd())
  const raiz = syncMod.nearestProject(start) ?? start
  const file = join(raiz, '.ai', 'tars.toml')
  const found = existsSync(file)
  const toml = found ? syncMod.parseToml(readFileSync(file, 'utf8')) : {}
  const tabela = toml.secrets ?? {}
  let cfg
  try {
    cfg = secretsMod.lerConfig(tabela, { project: raiz, identityBot: toml.identity?.bot })
  } catch (e) {
    if (!found) e.message += ` (no .ai/tars.toml in ${start} nor above it, up to the root of the git repo)`
    throw e
  }
  const sub = rest[0]
  // Two owners, one dispatch: the vault cycle (refresh/check/rotate/token) stays in the
  // original module; secret manipulation, in the operations one. `exec` is the second's because that is
  // where the REDACTION of the child's output lives.
  const mod = secretsOps.SUBCOMANDOS.includes(sub) ? secretsOps : secretsMod
  const r = await mod.run({ sub, rest: rest.slice(1), cfg, tabela, em: argValue(rest, '--em') })
  if (r.saida) console.log(r.saida)
  process.exit(r.status ?? 0)
}

/** `tars acessos daneel|check` — thin dispatch: the judgment lives in the owner module (tars-acessos). */
function acessosCommand(rest) {
  const mod = acessosMod
  const r = mod.runAcessos({ sub: rest[0], rest: rest.slice(1) })
  // `check` marks `ok:false` in the return; the module already set `process.exitCode = 1`.
  process.exit(r ? (r.ok === false ? 1 : 0) : 1)
}

function envDeIdentidade(secrets, project) {
  if (!secrets) return process.env
  // The identity vault is the `[secrets]` one, with the token declared there (BUG-19, Kerr). A token
  // still missing does not bring down `show`/`verify`: whoever needs the vault names what was missing.
  try {
    return secretsMod.envDoCofre(secretsMod.lerConfig(secrets, { project }))
  } catch {
    return process.env
  }
}

/**
 * `tars identity show|verify|provision|revoke` (TARS-BUG-5): the PROJECT's automation
 * identity. The `[identity]` table comes from `.ai/tars.toml` (the `bot` reuses the vault ref that
 * `tars secrets` already knows). The judgment lives in the owner module (tars-identity).
 */
function identityCommand(rest, project) {
  const raiz = resolve(argValue(rest, '--project') ?? project ?? process.env.TARS_PROJECT ?? process.cwd())
  const file = join(raiz, '.ai', 'tars.toml')
  const toml = existsSync(file) ? syncMod.parseToml(readFileSync(file, 'utf8')) : {}
  const cfg = toml.identity ?? {}
  // The `allowed_signers` is the vault one (same ref as `tars secrets`), read from the same table:
  // sign-setup has no config of its own (R3).
  const allowed_signers = toml.secrets?.allowed_signers ?? null
  const r = identityMod.runIdentity({
    sub: rest[0],
    rest: rest.slice(1),
    cfg: { ...cfg, raiz, allowed_signers },
    env: envDeIdentidade(toml.secrets, raiz),
    deps: { valorDoCache: (nome) => secretsMod.decifraMapa(secretsMod.lerConfig(toml.secrets ?? {}, { project: raiz }))[nome] },
  })
  process.exit(r && r.ok === false ? 1 : 0)
}

/** `tars adopt` — thin dispatch: the playbook (read-only) lives in the owner module (tars-adopt). */
function adoptCommand(rest, project) {
  const raiz = resolve(argValue(rest, '--project') ?? project ?? process.cwd())
  if (rest.includes('--prove') || rest.includes('--verify')) {
    const self = COMPILED ? [] : [process.argv[1]]
    const run = (step) => spawnSync(process.execPath, [...self, ...step], { cwd: raiz, encoding: 'utf8', env: { ...process.env, TARS_PROJECT: raiz } })
    const write = rest.includes('--prove')
    const r = adoptionMod.prove({ root: raiz, run, write })
    if (!r.ok) console.error(`\nadoption NOT proven, nothing written: ${r.missing.join(', ')}`)
    else if (r.deferred.length) console.log(`\nadoption proven, NOT complete: deferred ${r.deferred.join(', ')}`)
    else console.log(write ? `\nadoption proven: ${adoptionMod.ADOPTION_LOCK}` : '\nadoption verified: every probe passed')
    if (!r.ok) process.exit(1)
    return
  }
  const r = adoptMod.adopt({ project: raiz })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else adoptMod.format(r)
  if (!r.ok) process.exit(1)
}

/** Reads the value of `--nome <v>` from the rest list (the same `arg` as the original scripts). */
function argValue(list, name) {
  const i = list.indexOf(name)
  return i === -1 ? null : list[i + 1]
}

/** Reads ALL values of `--nome <v>` (repeatable) — `--adopt` may name several hooks. */
function argValues(list, name) {
  const out = []
  for (let i = 0; i < list.length; i++) if (list[i] === name && list[i + 1]) out.push(list[i + 1])
  return out
}

/** `tars upgrade-notes [--from <>]` — the catalog's upgrade notes (owner module). */
async function upgradeCommand(rest, project) {
  const r = upgradeMod.upgradeNotes({
    tars: resolve(argValue(rest, '--tars') ?? tarsHome() ?? syncMod.findTars()),
    project: resolve(argValue(rest, '--project') ?? project ?? process.cwd()),
    from: argValue(rest, '--from'),
  })
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else upgradeMod.format(r)
  if (r.faltando) process.exit(1)
}

/** `tars --version` — the catalog version (source: `package.json`). */
function versionCommand() {
  const tars = resolve(tarsHome() ?? syncMod.findTars())
  const v = syncMod.readVersion(tars)
  console.log(v ?? 'desconhecida')
}

/** `tars catalog [--json|--md]` — the catalog x the repo (read-only); pending gives exit != 0. */
async function catalogCommand(rest, project) {
  const tars = resolve(tarsHome() ?? syncMod.findTars())
  const itens = catalogMod.listar(tars)
  if (rest.includes('--migrate')) return console.log(`${catalogMod.migrateDecisions(resolve(argValue(rest, '--project') ?? project ?? process.cwd()))} decision(s) in .ai/catalog-decisions.json`)
  if (rest.includes('--md')) return console.log(catalogMod.markdown(itens))
  const raiz = resolve(argValue(rest, '--project') ?? project ?? process.cwd())
  const recusado = argValue(rest, '--refuse')
  if (recusado) return catalogMod.recusar(raiz, itens, recusado, argValue(rest, '--because') ?? '')
  const r = catalogMod.avaliar(itens, await syncMod.readManifest(raiz), catalogMod.lerDecisoes(raiz))
  if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2))
  else for (const i of r) console.log(`${i.estado.padEnd(9)} ${i.area}/${i.item}${i.porque ? ` (${i.porque})` : ''}  ${i.resumo}`)
  const pending = r.filter((i) => i.estado === 'pendente').map((i) => `${i.area}/${i.item}`)
  if (pending.length) {
    console.error(`${pending.length} pending: ${pending.join(', ')}`)
    process.exit(1)
  }
}

/** Prints what `divergenciasDeAdocao` finds; returns how many. Without a manifest there is nothing to judge. */
async function acusaDivergencias(project, proof) {
  const raiz = resolve(project ?? process.cwd())
  if (!existsSync(join(raiz, '.ai', 'tars.toml'))) return 0
  const lockFile = join(raiz, '.ai', 'tars.lock')
  const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : null
  const achados = syncMod.divergenciasDeAdocao(raiz, await syncMod.readManifest(raiz), lock)
  // The proof is required, not advised: without it the repo is not adopted (owner, 2026-12-03).
  if (proof && !syncMod.isCatalog(raiz)) {
    const { open, deferred } = adoptionMod.proofStatus(raiz)
    achados.push(...open, ...deferred.map((d) => `AVISO: ${d}`), ...(open.length ? ['AVISO: run `tars adopt --prove` (nothing is written while a step is missing)'] : []))
  }
  for (const a of achados) console.error(a.startsWith('AVISO') ? a : `FALHA: ${a}`)
  return achados.filter((a) => !a.startsWith('AVISO')).length
}

/** Builds the dispatch functions per command; `check` is `sync` with `--check` forced. */
const COMMANDS = {
  init: (rest, project) => sync('init', rest, project),
  sync: (rest, project) => sync('sync', rest, project),
  check: async (rest, project) => {
    const n = await acusaDivergencias(project, !rest.includes('--no-proof'))
    await sync('sync', [...rest, '--check'], project)
    if (n) process.exit(1)
  },
  adopt: adoptCommand,
  catalog: catalogCommand,
  hooks: runHooksCommand,
  promote: promoteCommand,
  curation: curationCommand,
  doctor: async (rest, project) => {
    const n = await acusaDivergencias(project)
    await doctorCommand(rest, project)
    if (n) process.exit(1)
  },
  gates: gatesCommand,
  verify: verifyCommand,
  memory: memoryCommand,
  incident: incidentCommand,
  secrets: secretsCommand,
  acessos: acessosCommand,
  identity: identityCommand,
  'check-refs': checkRefsCommand,
  session: sessionCommand,
  handoff: handoffCommand,
  'upgrade-notes': upgradeCommand,
  'release-notes': (rest) => releaseNotesMod.cli(rest),
  release: (rest, project) => {
    if (rest[0] !== 'prepare') throw new Error('uso: tars release prepare [--project <dir>] [--tars <dir>]')
    return releasePrepareMod.cli(rest.slice(1), { cwd: project })
  },
  'self-update': (rest, project) =>
    selfUpdateMod.cli(rest, { atual: syncMod.readVersion(resolve(tarsHome() ?? syncMod.findTars())), project }),
  git: gitCommand,
}

async function main() {
  // Internal: the child of `op run` in refresh (see `comandoInject`); it does not enter USAGE.
  if (cmd === '__secrets-inject') {
    injetar(args[1], args[2])
    return
  }
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    versionCommand()
    return
  }
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log(USAGE)
    return
  }
  // `<command> --help` never executes the command (Kerr: `identity sign-setup --help` ran the setup).
  const fim = args.indexOf('--')
  const antes = fim === -1 ? args : args.slice(0, fim)
  if (cmd !== 'hooks' && (antes.includes('--help') || antes.includes('-h'))) {
    console.log(USAGE)
    return
  }
  const handler = COMMANDS[cmd]
  // The gate runs `node .ai/gates/<nome>/gate.mjs`: that argv[1] is NOT our command — without this
  // guard the `TARS_GATE` (set by `runHooks`) would make the CLI try to dispatch the gate's path.
  if (!handler && !process.env.TARS_GATE) throw new Error(`comando desconhecido: '${cmd}' (use ${Object.keys(COMMANDS).join(' | ')})`)
  if (!handler) return
  // No `--project` and no TARS_PROJECT: when run as CLI the default is the cwd; imported
  // as a library there is no implicit project (the cwd there is the test runner's).
  const asCli = COMPILED || (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)))
  await handler(args.slice(1), process.env.TARS_PROJECT ?? (asCli ? process.cwd() : undefined))
}

// Runs only when called as a process (an import in a test does not trigger the dispatch).
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    await main()
  } catch (err) {
    console.error(`tars ${cmd}: ${err.message}`)
    process.exit(1)
  }
}

export { COMMANDS, USAGE, argValue, main }

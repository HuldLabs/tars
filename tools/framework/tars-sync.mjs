#!/usr/bin/env node
// `tars sync` — puxa do catalogo Tars SO' o declarado no `.ai/tars.toml` do PROJETO
// consumidor, para `.ai/base/`, e trava versao+sha256 em `.ai/tars.lock` (docs/TARS.md
// §Manifesto, fatias 2-3). Estende o formato do `ai-skills-sync.mjs` (mesmo lockfileVersion,
// mesmos nomes de flag) em vez de criar um terceiro fetcher: aqui a origem e' o PROPRIO
// Tars em disco (nao a API do GitHub), porque o consumidor tem a base local.
//
// O que ele faz:
//   * le `[tars]` (version/skills/rules/memory) e `[gates]` (pre-commit/commit-msg/pre-push/local) do
//     `.ai/tars.toml` do consumidor;
//   * copia cada item declarado de `<tars>/<area>/<item>` para `.ai/base/<area>/<item>`;
//   * escreve `.ai/tars.lock` com a versao do Tars, o commit resolvido e o sha256 de cada
//     arquivo copiado (arquivo de CONTEUDO, nao segredo);
//   * item declarado que nao existe no Tars -> falha RUIDOSA (exit 1, nomeando o item);
//   * base editada a mao no projeto -> drift ACUSA e nao sobrescreve calado (exit 1);
//   * rodar de novo sem mudanca -> nada muda (idempotente).
//
// SO' os gates DECLARADOS vem (a fatia 4): o catalogo tem varios; o consumidor paga o
// peso so' do que usa. O `local` do manifesto e' do PROJETO (moradia propria, nao entra no
// lock) — quem o roda e' o motor `tars-hooks.mjs`, nao o sync.
//
// Uso (dentro do projeto consumidor):
//   node <tars>/tools/framework/tars-sync.mjs [--tars <dir>] [--project <dir>] [--check]
//   --tars     raiz do Tars (default: $TARS_HOME, senao sobe daqui procurando `.ai/VERSION`)
//   --project  raiz do projeto consumidor (default: cwd)
//   --check    so' valida a base contra o lock, sem escrever nada (e' o gate)
//
// Sem TOML externo: o `.ai/tars.toml` e' um arquivo nosso, de chaves simples, e o parser
// aqui cobre so' o que ele usa (secoes, listas de string, escalares) — KISS, sem dependencia.

import { createHash } from 'node:crypto'
import { chmod, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// Caminho de ITEM (chave de lock, drift, poda) e' identificador: sempre `/`, nunca o
// separador da plataforma — senao o lock do Windows divergiria do Linux (tars-paths.mjs).
import { joinPosix, posix } from './tars-paths.mjs'

export const HERE = dirname(fileURLToPath(import.meta.url))
export const AREAS = ['skills', 'rules', 'memory', 'gates', 'guards', 'governance', 'contracts']
/** Nomes que o manifesto pode declarar em `[gates]` (docs/TARS.md §Modelo). */
export const HOOKS = ['pre-commit', 'commit-msg', 'pre-push', 'post-commit', 'local']

// ---------------------------------------------------------------------------
// Parser TOML minimo: secoes `[x]`, array de tabelas `[[x]]` (as doutrinas do doctor),
// `chave = valor` e listas de string (uma linha ou multilinha com `[` ... `]`). Comentario
// `#` fora de string e' descartado.
// ---------------------------------------------------------------------------
export function parseToml(text) {
  const out = {}
  let section = out
  let key = null // chave cuja lista ainda esta' aberta (multilinha)
  let buffer = ''

  const flush = () => {
    const m = buffer.match(/^\[([\s\S]*)\]$/)
    if (!m) throw new Error(`lista TOML nao fechada: ${buffer}`)
    const vals = list(m[1])
    section[key] = key in section ? [...section[key], ...vals] : vals
    key = null
    buffer = ''
  }

  for (const raw of text.split('\n')) {
    const line = stripComment(raw)
    if (key) {
      // Dentro de uma lista multilinha nao ha chave nem secao: so' mais valores e o `]`.
      buffer += ' ' + line.trim()
      if (!line.includes(']')) continue
      flush()
      continue
    }
    const trimmed = line.trim()
    if (!trimmed) continue
    const arr = trimmed.match(/^\[\[([^\]]+)\]\]$/)
    if (arr) {
      // Array de TABELAS: cada `[[doctrine]]` acrescenta um objeto a lista. O `doctor` le as
      // doutrinas do catalogo (`.ai/doctrines.toml`) e as do projeto por esta secao.
      const caminho = arr[1].split('.')
      let alvo = out
      for (const parte of caminho.slice(0, -1)) alvo = alvo[parte] ??= {}
      const lista = (alvo[caminho.at(-1)] ??= [])
      if (!Array.isArray(lista)) throw new Error(`'${arr[1]}' ja' existe como valor simples neste TOML`)
      section = {}
      lista.push(section)
      continue
    }
    const sec = trimmed.match(/^\[([^\]]+)\]$/)
    if (sec) {
      // Secao aninhada de verdade (`[gates.params.g2]` cria o objeto no caminho) — o
      // manifesto usa isso para os parametros por gate.
      const caminho = sec[1].split('.')
      let alvo = out
      for (const parte of caminho.slice(0, -1)) alvo = alvo[parte] ??= {}
      section = alvo[caminho.at(-1)] ??= {}
      continue
    }
    // Chave entre ASPAS (`"meu-guard" = "Edit|Write"`) e' a forma do TOML para chave com
    // hifen/ponto; o parser basico so' aceitava `[A-Za-z_][\w.-]*`, o que barraria o
    // `[hooks.guard]` no nome do guard (TARS-BUG-2).
    const kv = trimmed.match(/^(?:"([^"]+)"|([A-Za-z_][\w.-]*))\s*=\s*(.+)$/)
    if (!kv) throw new Error(`linha TOML nao entendida: ${trimmed}`)
    const k = kv[1] ?? kv[2]
    const rest = kv[3]
    if (rest.startsWith('[') && !rest.includes(']')) {
      key = k
      buffer = rest
      continue
    }
    section[k] = value(rest)
  }
  if (key) throw new Error(`lista TOML nao fechada: ${buffer}`)
  return out
}

const stripComment = (line) => {
  let inStr = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inStr = !inStr
    else if (c === '#' && !inStr) return line.slice(0, i)
  }
  return line
}

/** Desfaz os escapes do TOML basico dentro de uma string (`\"`, `\\`, `\n`). */
const unescape = (s) => s.replace(/\\(["\\/nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c)

function value(rest) {
  const t = rest.trim()
  if (t.startsWith('[')) {
    const m = t.match(/^\[([\s\S]*)\]$/)
    if (!m) throw new Error(`lista TOML nao fechada: ${t}`)
    return list(m[1])
  }
  const s = t.match(/^"(.*)"$/)
  return s ? unescape(s[1]) : t
}

const list = (inner) =>
  inner
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^"(.*)"$/)
      return m ? unescape(m[1]) : s
    })

// ---------------------------------------------------------------------------
// Manifesto do consumidor
// ---------------------------------------------------------------------------
export async function readManifest(project) {
  const file = join(project, '.ai', 'tars.toml')
  if (!existsSync(file)) throw new Error(`falta ${relative(project, file) || file} no projeto consumidor`)
  const cfg = parseToml(await readFile(file, 'utf8'))
  const tars = cfg.tars
  if (!tars) throw new Error('.ai/tars.toml sem secao [tars]')
  const gates = cfg.gates ?? {}
  // `local` e' a unica lista do manifesto que NAO vem do catalogo: gate que mora no projeto.
  // Chave desconhecida em `[gates]` e' erro de digitacao (ex.: `precommit`) e calaria o gate;
  // `params` e' a configuracao por gate (docs/TARS.md: "os parametros vem do config do projeto").
  for (const key of Object.keys(gates)) {
    if (key !== 'params' && !HOOKS.includes(key)) {
      throw new Error(`[gates] do .ai/tars.toml tem chave desconhecida: '${key}' (use ${HOOKS.join(', ')})`)
    }
  }
  return {
    version: tars.version ?? null,
    skills: tars.skills ?? [],
    rules: tars.rules ?? [],
    // Gates so' de agente (ponta `PreToolUse`), sem hook git: no-add-all, prod-guard, daneel-acoes.
    agentGates: tars.agent_gates ?? [],
    memory: tars.memory ?? [],
    guards: tars.guards ?? [],
    governance: tars.governance ?? [],
    // `[tars.contracts]` — os contratos do ADR-0002 (ex.: `binary-manifest/v1`) que o consumidor
    // puxa para `.ai/base/contracts/`. Area como as outras: o catalogo declara, o consumidor escolhe.
    contracts: tars.contracts ?? [],
    // `[tars.env]` — ambiente extra do agente (o sync sempre injeta o NAO INTERATIVO).
    env: cfg.env ?? {},
    // `[hooks.guard]` — em QUAIS ferramentas cada guard declarado roda (default
    // `Bash|PowerShell`). Guard de conteudo declara o proprio matcher (TARS-BUG-2).
    hooks: cfg.hooks ?? {},
    gates,
  }
}

/**
 * Dependencia IMPLICITA do catalogo: guard que `source`a um irmao (ex.: `lib-json.sh` do
 * `jget`) nao roda no consumidor se o irmao nao vier junto — foi o que a prova do binario
 * pegou em 07/10: o guard saia com `jget: command not found` e LIBERAVA o `git add -A`.
 * Declarar o guard traz a dependencia; o consumidor nao precisa saber que ela existe.
 */
export const GUARD_DEPS = ['lib-json']

/** Irmas de guard que o catalogo tem e o consumidor declarou um guard que usa. */
const guardDeps = (manifest, tars) =>
  (manifest.guards ?? []).some((g) => existsSync(join(tars, '.ai', 'guards', g.replace(/\.sh$/, '') + '.sh')))
    ? GUARD_DEPS.filter((dep) => existsSync(join(tars, '.ai', 'guards', dep + '.sh')))
    : []

/**
 * O mesmo buraco nos GATES (ensaio do binario isolado, 14/10): gate que importa uma lib irma
 * (`import ... from '../lib-staged.mjs'`) morria no consumidor com `Cannot find module`,
 * porque o sync copiava so' a pasta do gate. Aqui a dependencia nao e' lista fixa: sai do
 * proprio `import` relativo de cada `.mjs` do gate declarado (R3 — quem sabe do que precisa
 * e' o gate). So' `../<nome>.mjs` (irma direta em `.ai/gates/`); outro caminho nao e' do catalogo.
 */
const IMPORT_IRMA = /from\s+['"]\.\.\/([\w.-]+\.mjs)['"]/g

export const gateDeps = (gates, tars) => {
  const deps = new Set()
  for (const g of gates) {
    const dir = join(tars, '.ai', 'gates', g)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(IMPORT_IRMA)) {
        if (existsSync(join(tars, '.ai', 'gates', m[1]))) deps.add(m[1])
      }
    }
  }
  return [...deps].sort()
}

/**
 * Script de TESTE de guard (`test-*.sh`) e' prova, nao hook: roda no CI contra o guard,
 * nunca no harness do agente (item 1a). Ele e' COPIADO (o consumidor roda a suite local),
 * mas NAO vira comando do PreToolUse — senao cada Bash pagaria o teste inteiro e o
 * consumidor declara-o so' para ter a prova por perto.
 */
export const isGuardTest = (item) => /(^|\/)test-/.test(item)

/** Guard DECLARADO que de fato vira hook (o teste fica de fora). */
/**
 * So' o guard de FERRAMENTA vai no PreToolUse. Ficam de fora (seo-brain, 14/10: o sync ligou
 * tudo no Bash e travou todo comando):
 *   - lib (`lib-*`): e' `source`ada pelo guard, nao roda sozinha;
 *   - arquivo que nao e' shell (`ensure_memory_link.py`): e' chamado PELO guard `.sh`; o hook
 *     rodava `bash x.py` e saia com "import: command not found";
 *   - guard de outro evento (`BASE_HOOKS`: PreCompact, SessionStart e o `stop-unfinished-work`
 *     no Stop), que no PreToolUse bloqueava o proprio commit que pedia.
 */
const ehGuardDeFerramenta = (g) =>
  !g.startsWith('lib-') &&
  !/\.(py|mjs|js|ts)$/.test(g) &&
  !BASE_HOOKS.some((h) => h.file === `${g.replace(/\.sh$/, '')}.sh`)
const hookGuards = (manifest) => (manifest.guards ?? []).filter((g) => !isGuardTest(g) && ehGuardDeFerramenta(g))

/** Itens do catalogo a copiar (tudo, menos o `local`, que e' do projeto). */
export const declare = (manifest, { tars } = {}) =>
  AREAS.flatMap((area) => {
    if (area === 'gates') {
      const gates = [...new Set([...HOOKS.filter((h) => h !== 'local').flatMap((h) => manifest.gates[h] ?? []), ...(manifest.agentGates ?? [])])]
      const deps = tars ? gateDeps(gates, tars).filter((d) => !gates.includes(d)) : []
      return [...gates.map((item) => ({ area, item })), ...deps.map((item) => ({ area, item }))]
    }
    const items = manifest[area].map((item) => ({ area, item }))
    // Sem `tars` resolvido (teste de declaracao puro), as dependencias nao entram: quem
    // sincroniza SEMPRE passa o catalogo.
    return area === 'guards' && tars ? [...items, ...guardDeps(manifest, tars).map((item) => ({ area, item }))] : items
  })

// ---------------------------------------------------------------------------
// Tars de origem
// ---------------------------------------------------------------------------
function looksLikeTars(dir) {
  return existsSync(join(dir, '.ai', 'VERSION'))
}

export function findTars(start = HERE) {
  if (process.env.TARS_HOME && looksLikeTars(process.env.TARS_HOME)) return resolve(process.env.TARS_HOME)
  for (let dir = start; ; dir = dirname(dir)) {
    if (looksLikeTars(dir)) return dir
    if (dirname(dir) === dir) break
  }
  throw new Error('nao achei a raiz do Tars (use --tars <dir> ou TARS_HOME)')
}

/** `findTars` que nao explode: devolve `null` quando nao ha' catalogo acima do `start`. */
export function findTarsSafely(start = HERE) {
  try {
    return findTars(start)
  } catch {
    return null
  }
}

/**
 * Versao do Tars: `.ai/VERSION` e' a FONTE (o `ai-layer-check` a valida como SemVer) e o
 * `package.json` e' o espelho. `tars --version`, o `tars.lock` do consumidor e as notas de
 * upgrade leem daqui — um lugar so' (R3). Cai no `package.json` quando so' ele existe.
 */
export function readVersion(tars = findTars()) {
  const v = join(tars, '.ai', 'VERSION')
  if (existsSync(v)) return readFileSync(v, 'utf8').trim() || null
  try {
    return JSON.parse(readFileSync(join(tars, 'package.json'), 'utf8')).version ?? null
  } catch {
    return null
  }
}

function tarsCommit(tars) {
  try {
    return execFileSync('git', ['-C', tars, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Arquivos
// ---------------------------------------------------------------------------
export async function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)))
    else if (entry.isFile()) out.push(posix(relative(base, full)))
  }
  return out.sort((a, b) => a.localeCompare(b))
}

/** Content hash of what the catalog offers (the areas the sync copies). */
export async function catalogHash(tars) {
  const h = createHash('sha256')
  for (const area of AREAS) {
    const dir = join(tars, '.ai', area === 'memory' ? 'memory/agent' : area)
    for (const rel of (await listFiles(dir)).filter((f) => !/\.test\.mjs$/.test(f))) {
      h.update(`${area}/${rel}\0`)
      h.update(await readFile(join(dir, rel)))
    }
  }
  return h.digest('hex').slice(0, 16)
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

export async function hashSource(dest) {
  if (existsSync(dest) && statSync(dest).isFile()) return sha256(await readFile(dest))
  const h = createHash('sha256')
  const files = await listFiles(dest)
  // Pasta VAZIA nao e' copiavel: `cp` de um diretorio sem arquivo nao cria nada no destino,
  // entao o item ficaria eternamente "nao copiado" e o sync reescreveria a base a cada rodada.
  // O hash do diretorio existente (vazio) e' o hash do nada: casa com o lock e para o laco.
  if (!files.length) return sha256(Buffer.alloc(0))
  for (const rel of files) {
    h.update(rel)
    h.update('\0')
    h.update(await readFile(join(dest, rel)))
    h.update('\0')
  }
  return 'sha256-' + h.digest('hex')
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------
// Layout do catalogo no Tars (`.ai/`): skill e gate sao PASTA (`skills/<nome>/`,
// `gates/<nome>/`); regra e fato de memoria sao ARQUIVO (`rules/<nome>.md`,
// `memory/agent/<nome>.md`). O manifesto declara o NOME, sem extensao e sem pasta — quem
// sabe onde o item mora e' este mapa (SSOT).
const LAYOUT = {
  skills: (item) => ({ path: joinPosix('skills', item), ext: '' }),
  rules: (item) => ({ path: joinPosix('rules', item), ext: '.md' }),
  // Fato de memoria: o manifesto declara o nome do ARQUIVO como ele e' (`db` -> `db.md`);
  // `.jsonl` ja' vem com a extensao no nome (o manifesto nao a inventa).
  memory: (item) => ({ path: joinPosix('memory', 'agent', item), ext: item.endsWith('.jsonl') ? '' : '.md' }),
  gates: (item) => ({ path: joinPosix('gates', item), ext: '' }),
  // Guard e' ARQUIVO (`.ai/guards/<nome>.<ext>`): o manifesto declara o nome COM a extensao
  // quando ela nao e' `.sh` (o `ensure_memory_link.py` e' guard de verdade, nao sobra); sem
  // extensao assume `.sh`. O modo executavel vem junto (o `cp` preserva) — guard que nao
  // executa nao guarda.
  guards: (item) => ({ path: joinPosix('guards', item), ext: /\.[a-z0-9]+$/.test(item) ? '' : '.sh' }),
  // Governanca e' ARQUIVO markdown solto (`.ai/governance/<nome>.md`), igual a regra.
  governance: (item) => ({ path: joinPosix('governance', item), ext: '.md' }),
  // Contrato (ADR-0002 D8.3) e' PASTA com versao no nome (`contracts/binary-manifest/v1/`): o
  // item ja' traz a versao no proprio caminho, entao o manifesto declara `binary-manifest/v1`.
  contracts: (item) => ({ path: joinPosix('contracts', item), ext: '' }),
}

/** Fonte do item no Tars, relativa a `.ai/`. */
export const sourceOf = ({ area, item }) => {
  const { path: p, ext } = LAYOUT[area](item)
  return p + ext
}

/** Destino do item no projeto, relativo a `.ai/base/`. */
export const destOf = ({ area, item }) => {
  const { path: p, ext } = LAYOUT[area](item)
  return p + ext
}

/**
 * Compara o declarado com o que esta' em disco. Devolve:
 *   missing  — item declarado que o Tars nao tem (falha ruidosa)
 *   stale    — copiado com hash diferente do lock (base editada a mao = drift)
 *   absent   — declarado, ainda nao copiado
 *   copied   — copiado e batendo com o lock
 */
export async function plan({ tars, project, manifest, lock }) {
  const missing = []
  const stale = []
  const absent = []
  const copied = []
  for (const entry of declare(manifest, { tars })) {
    const src = join(tars, '.ai', sourceOf(entry))
    const dest = join(project, '.ai', 'base', destOf(entry))
    if (!existsSync(src)) {
      missing.push(entry)
      continue
    }
    if (!existsSync(dest)) {
      absent.push(entry)
      continue
    }
    const locked = lock?.files?.[destOf(entry)]?.sha256
    const got = await hashSource(dest)
    if (locked && got !== locked) stale.push({ ...entry, want: locked, got })
    else copied.push(entry)
  }
  return { missing, stale, absent, copied, removed: removedFromBase(project, manifest, lock, { tars }) }
}

/**
 * SIMETRIA do sync (TARS-BUG-3 / END-SYNC-2): o que SAI do `.ai/base` sai do consumidor.
 * Ate' aqui o sync so' ACRESCENTAVA — guard que deixou de ser declarado (ou saiu do
 * catalogo) ficava vivo no consumidor como guard FANTASMA, rodando no PreToolUse sem que
 * ninguem o tivesse declarado (Endurance, 14/10).
 *
 * A prova de posse e' a MESMA da poda de skill: o nome no lock de ANTES. So' remove o que o
 * sync escreveu um dia (`lock.files`), nunca arquivo que o consumidor pos na base copiada —
 * apagar o que nao e' nosso e' o incident de 07/10 esperando acontecer de novo. Roda com o
 * lock de ANTES (o novo ja' perdeu o item removido).
 */
export function removedFromBase(project, manifest, lock, { protegidos, tars = null } = {}) {
  // Com o catalogo, as deps implicitas (lib de guard/gate) contam como declaradas: a copia as
  // traz, a poda nao pode leva-las (Endurance, 14/10: o `lib-json.sh` sumia no 2o sync).
  const declarados = new Set(declare(manifest, { tars }).map((e) => destOf(e)))
  const citados = protegidos ?? referenciadosNaBase(project, manifest)
  const out = []
  for (const key of Object.keys(lock?.files ?? {})) {
    if (declarados.has(key)) continue
    if (citados.has(key)) continue
    const abs = join(project, '.ai', 'base', key)
    if (existsSync(abs)) out.push(key)
  }
  return out.sort((a, b) => a.localeCompare(b))
}

/**
 * Itens da base que um GUARD/GATE ainda CITA (TARS-BUG-5): o `lib-json.sh` nao e' declarado
 * no manifesto, mas e' `source`ado por quatro guards — apaga-lo deixa o guard quebrado na
 * sessao seguinte (`bash: no such file`). O `source` do guard COPIA a referencia porque ela
 * aponta o diretorio do PROPRIO guard (`dirname "$0"`), nunca `.ai/base/`.
 *
 * Fecha transitivamente: guard cita guard, que cita lib. A varredura roda sobre o manifesto
 * de AGORA e sobre a base de agora, antes de qualquer remocao.
 */
export function referenciadosNaBase(project, manifest) {
  const base = join(project, '.ai', 'base')
  const raizes = [
    ...new Set([
      ...declare(manifest, { tars: null }).map((e) => destOf(e)),
      ...declare(manifest, { tars: null }).map((e) => destOf(e)).filter((k) => k.endsWith('.sh')),
    ]),
  ]
  const citados = new Set()
  const fila = [...raizes]
  const vistos = new Set()
  while (fila.length) {
    const key = fila.pop()
    if (vistos.has(key)) continue
    vistos.add(key)
    const abs = join(base, key)
    if (!key.endsWith('.sh') || !existsSync(abs)) continue
    for (const ref of referenciasDe(abs, key)) {
      if (citados.has(ref)) continue
      citados.add(ref)
      fila.push(ref)
    }
  }
  return citados
}

/** Caminhos `source`/`.` citados por um arquivo de shell da base (`<algo>/nome.sh`). */
function referenciasDe(abs, key) {
  let txt
  try {
    txt = readFileSync(abs, 'utf8')
  } catch {
    return []
  }
  const dir = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : ''
  const out = new Set()
  for (const linha of txt.split('\n')) {
    if (!/^\s*(source|\.)\s+/.test(linha)) continue
    // `source "$(dirname "$0")/lib.sh"` (a forma do catalogo): irmao no diretorio do guard.
    for (const m of linha.matchAll(/\$\(dirname [^)]*\)\/([\w.-]+\.sh)/g)) out.add(collapseSegments(posix(dir ? `${dir}/${m[1]}` : m[1])))
    for (const m of linha.matchAll(/[^\s"'`()$]+\/[\w.-]+\.sh/g)) {
      // `a/lib.sh` e `./a/lib.sh` sao o MESMO item — normaliza antes de resolver.
      const limpo = m[0].replace(/^\.\//, '')
      const rel = dir && !limpo.includes('/') ? `${dir}/${limpo}` : limpo
      out.add(collapseSegments(posix(rel)))
    }
  }
  return [...out]
}

/** Colapsa `a/./b` e `a/b/../c` sem depender de uma lib de path do sistema. */
function collapseSegments(p) {
  const out = []
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}

/**
 * Fato da camada base ganha `source: "base"` na copia (TARS-MEM-2): o `ai-memory` do
 * consumidor le base+projeto e sem a marca nao distingue de onde veio o fato — o indice
 * do boot sairia sem procedencia. O catalogo (origem) fica intacto: so' a copia muda.
 * JSONL e' uma linha por fato; qualquer outra forma (agent/<name>.md) vai como esta'.
 */
export async function stampSource(dest) {
  if (!dest.endsWith('.jsonl')) return
  const out = []
  for (const line of (await readFile(dest, 'utf8')).split('\n')) {
    if (!line.trim()) continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      out.push(line) // linha ilegivel nao e' nossa para consertar (o gate do ai-memory acusa)
      continue
    }
    out.push(JSON.stringify(e?.source ? e : { ...e, source: 'base' }))
  }
  await writeFile(dest, out.length ? out.join('\n') + '\n' : '')
}

async function copyItem(tars, project, entry) {
  const src = join(tars, '.ai', sourceOf(entry))
  const dest = join(project, '.ai', 'base', destOf(entry))
  await mkdir(dirname(dest), { recursive: true })
  await rm(dest, { recursive: true, force: true })
  await cp(src, dest, { recursive: true })
  if (entry.area === 'memory') await stampSource(dest)
  return hashSource(dest)
}

/**
 * O projeto E' o proprio catalogo (o Tars consumindo a si mesmo). Nesse caso nao ha' o
 * que COPIAR: a base ja' e' o `.ai/` do catalogo — copiar `.ai/gates/` para `.ai/base/`
 * seria a duplicacao que a R3 proibe. O sync em modo `self` so' faz o wiring e os hooks
 * do git (o Tars e o seu primeiro consumidor — a doutrina vale para ele primeiro).
 */
export const isSelf = (tars, project) => Boolean(tars) && resolve(tars) === resolve(project)

/**
 * O projeto e' um checkout do CATALOGO (tem o motor ao lado do `.ai/VERSION`). O binario usa o
 * catalogo EMBUTIDO (materializado no cache) como `tars`, entao `isSelf` nunca casava no repo do
 * Tars: o sync o tratava como consumidor, criava `.ai/base` e `.ai/tars.lock` (TARS-SELF-1, 14/10).
 * `.ai/VERSION` sozinho nao basta: o segtools tambem versiona o `.ai/` dele.
 */
export const isCatalog = (dir) => existsSync(join(dir, '.ai', 'VERSION')) && existsSync(join(dir, 'tools', 'framework', 'tars-sync.mjs'))

/** Troca o `version` da tabela `[tars]` do `.ai/tars.toml`; o resto do arquivo fica intacto. */
export async function gravaVersaoDoManifesto(project, versao) {
  const file = join(project, '.ai', 'tars.toml')
  if (!existsSync(file)) return
  const txt = await readFile(file, 'utf8')
  const novo = txt.replace(/(\[tars\][^[]*?^version\s*=\s*)"[^"]*"/m, `$1"${versao}"`)
  if (novo !== txt) await writeFile(file, novo)
}

export async function sync({ tars = findTars(), project = process.cwd(), check = false, upgrade = false, adopt = [], log = console.log } = {}) {
  const manifest = await readManifest(project)
  const self = isSelf(tars, project) || isCatalog(project)
  const lockPath = join(project, '.ai', 'tars.lock')
  const lock = existsSync(lockPath) ? JSON.parse(await readFile(lockPath, 'utf8')) : null
  // RECUSA por divergencia de versao (TARS-BUG-4): o `tars` do PATH nem sempre e' o mesmo que
  // travou o lock. Sincronizar com OUTRO motor apagava item desta versao e deixava guard que o
  // `source`ava sem arquivo (seo-brain, 14/10). Duas versoes = para tudo, nada escrito.
  const doLock = lock?.tars?.version ?? null
  const doMotor = readVersion(tars)
  const divergente = !self && doLock && doMotor && doLock !== doMotor
  // `--check` NAO recusa: ele so' le e acusa. `--upgrade` e' a troca DECLARADA de versao: o
  // dono do repo diz "quero este motor", a base e o lock passam para ele. A dev.19 apontava um
  // `tars upgrade` que nao existia — nenhum consumidor conseguia atualizar (seo-brain, 14/10).
  if (divergente && !check && !upgrade) {
    throw new Error(
      `motor do Tars (${doMotor}) != versao travada no lock (${doLock}); nada foi escrito.\n` +
        `Para ATUALIZAR para ${doMotor}: \`tars sync --upgrade\` (reescreve .ai/base e .ai/tars.lock; ` +
        `depois \`tars upgrade-notes --from ${doLock}\`). Para manter ${doLock}: use o Tars dessa versao.`,
    )
  }
  if (divergente && upgrade) log(`upgrade declarado: Tars ${doLock} -> ${doMotor}.`)
  // A troca declarada vale tambem para o manifesto: sem isto o `check` seguia apontando a versao
  // antiga e mandava rodar o proprio `--upgrade` (Endurance e Kerr, 01/11).
  if (upgrade && !check && doMotor) await gravaVersaoDoManifesto(project, doMotor)
  const p = await plan({ tars, project, manifest, lock })
  // Modo `self`: a base E' o catalogo, nao ha' copia para faltar nem drift de lock. Sem isto o
  // `tars check` no proprio repo do Tars reprovava sempre com "nao copiado" (dev.28 e dev.29).
  const { missing, copied } = p
  const [stale, absent, removed] = self ? [[], [], []] : [p.stale, p.absent, p.removed]
  // Familia D: a saida gerada orfa e' calculada AQUI, com o manifesto de agora e o lock de
  // ANTES de a base ser reescrita (o lock novo ja' perdeu a skill removida).
  const { orphan, foreign } = prunePlan(project, manifest, lock)

  if (check) {
    const travado = lock?.tars?.catalogo
    if (!self && travado && !divergente && travado !== (await catalogHash(tars))) {
      log(`AVISO: mesmo numero de versao (${doMotor}), catalogo diferente do que o lock travou: um dos dois nao e' a release`)
    }
    if (missing.length) for (const e of missing) log(`falta no tars: ${e.area}/${e.item}`)
    if (stale.length) for (const e of stale) log(`drift: ${e.area}/${e.item} (${e.got} != lock ${e.want})`)
    if (absent.length) for (const e of absent) log(`nao copiado: ${e.area}/${e.item}`)
    if (orphan.length) for (const o of orphan) log(`saida gerada orfa (rode \`tars sync\`): ${o}`)
    if (removed.length) for (const r of removed) log(`sobrou na base (rode \`tars sync\`): ${r}`)
    return { missing, stale, absent, copied, wrote: [], pruned: orphan, foreign, removed }
  }

  // Falha RUIDOSA antes de escrever qualquer coisa: item declarado que o Tars nao tem.
  if (missing.length) {
    const names = missing.map((e) => `  - ${e.area}: ${e.item}`).join('\n')
    throw new Error(`item declarado que nao existe no Tars:\n${names}`)
  }
  // Drift: a base foi editada a mao no projeto. Nao sobrescreve calado.
  if (stale.length) {
    const names = stale.map((e) => `  - .ai/base/${e.area}/${e.item} (${e.got} != lock ${e.want})`).join('\n')
    throw new Error(`base editada a mao no projeto (drift, nada sobrescrito):\n${names}\n` +
      `Reverta com git ou apague .ai/base/<area>/<item> para recopiar do Tars.`)
  }

  const files = {}
  const wrote = []
  // Modo `self`: a base JA' e' o `.ai/` do catalogo — copiar `.ai/gates/` para `.ai/base/`
  // seria a duplicacao que a R3 proibe. O sync so' faz wiring + hooks (abaixo).
  for (const entry of self ? [] : declare(manifest, { tars })) {
    const key = destOf(entry)
    const locked = lock?.files?.[key]?.sha256
    const dest = join(project, '.ai', 'base', destOf(entry))
    const got = existsSync(dest) && locked ? await hashSource(dest) : null
    // Idempotente so' quando a base bate com o lock E o catalogo nao mudou. Comparar so' base x
    // lock deixava o `--upgrade` sem efeito: item ja' copiado nunca recebia a versao nova
    // (Endurance, 14/10: os guards fail-closed da dev.21 nao chegaram a consumidor nenhum).
    // `origem` = hash do item no CATALOGO (a copia pode transformar, ex.: JSONL ganha `source`).
    const origem = await hashSource(join(tars, '.ai', sourceOf(entry)))
    if (got === locked && lock.files[key].origem === origem) {
      files[key] = lock.files[key]
      continue
    }
    files[key] = { area: entry.area, item: entry.item, sha256: await copyItem(tars, project, entry), origem }
    wrote.push(key)
    log(`copia ${key}  ${files[key].sha256}`)
  }
  // SIMETRIA: item que saiu da declaracao (ou do catalogo) sai da base copiada. Depois da
  // copia e ANTES do lock novo, que ja' nasce sem ele — a prova de posse e' o lock de antes.
  for (const key of removed) {
    await rm(join(project, '.ai', 'base', key), { recursive: true, force: true })
    log(`remove .ai/base/${key} (fora do manifesto)`)
  }
  await pruneEmptyDirs(join(project, '.ai', 'base'))

  const next = {
    lockfileVersion: 1,
    tars: {
      version: readVersion(tars),
      commit: tarsCommit(tars),
      // Same version string, different content (a checkout past the tag): the hash tells them apart.
      catalogo: await catalogHash(tars),
      // De onde veio a ultima troca de versao: o `upgrade-notes` depois do `--upgrade` le daqui
      // (sem isto o lock ja' estava na versao nova e a origem se perdia; Endurance, 01/11).
      ...(lock?.tars?.version && lock.tars.version !== readVersion(tars)
        ? { de: lock.tars.version }
        : lock?.tars?.de ? { de: lock.tars.de } : {}),
    },
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))),
  }
  // Em modo `self` o lock nao existe: nao ha' item copiado para travar (a base e' o catalogo).
  const body = JSON.stringify(next, null, 2) + '\n'
  const before = existsSync(lockPath) ? await readFile(lockPath, 'utf8') : null
  if (!self && body !== before) await writeFile(lockPath, body)
  // O wiring por ferramenta e' a ponta que faz o guard RODAR: sem ele a base e' so' arquivo.
  const wired = await writeWiring(project, manifest)
  if (wired.length) log(`gera ${wired.join(', ')} (wiring do harness)`)
  // A outra ponta: os hooks do GIT. Sem eles um commit passa sem gate nenhum.
  const hooksWrote = await writeGitHooks(project, manifest, undefined, adopt)
  if (hooksWrote.length) log(`gera ${hooksWrote.join(', ')} (hooks do git)`)
  // Familia D: a saida gerada da skill que saiu do manifesto some (o gerador nao a remove).
  await pruneOrphans(project, orphan)
  if (orphan.length) for (const o of orphan) log(`poda ${o} (skill fora do manifesto)`)
  // Pasta de skill que o sync NUNCA declarou e' do projeto: alta e clara, mas nunca apagada.
  if (foreign.length) for (const f of foreign) log(`aviso: ${f} nao foi gerado por este sync (skill nao declarada) — nao podado`)
  // FALHA ALTA (R4): o consumidor que USA hooks proprios e fica sem NENHUM hook vivo tem o
  // git engolindo commit calado — o sync nao pode sair 0 achando que esta' tudo bem.
  const mortos = deadHooks(project, manifest)
  if (mortos) throw new Error(mortos)
  log(
    wrote.length
      ? `sync: ${wrote.length} item(ns), ${Object.keys(files).length} no lock (${relative(project, lockPath)}).`
      : `sync: nada mudou, ${Object.keys(files).length} item(ns) ja' em dia.`,
  )
  // A versao do catalogo subiu desde a ultima vez: o consumidor precisa das notas, nao de
  // decifrar o diff (foi o que custou turnos ao seo-brain). Uma linha, o detalhe fica la'.
  const antes = lock?.tars?.version ?? null
  if (antes && antes !== next.tars.version) log(`Tars ${antes} -> ${next.tars.version}: rode \`tars upgrade-notes\` para as notas de upgrade.`)
  return { missing, stale, absent, copied, wrote, wired, hooks: hooksWrote, lock: next, fromVersion: antes, pruned: orphan, foreign }
}

// ---------------------------------------------------------------------------
// Wiring por ferramenta (fatia 3a) — a fonte (`.ai/base/`) nao basta: sem a config do
// harness o guard nao RODA. O Tars gera a saida MINIMA para o Claude Code; as outras
// ferramentas (codex/opencode) e a traducao completa de regras/skills ficam para a
// fatia seguinte — R4: o menor caso que prova o caminho inteiro primeiro.
//
// Escopo do que o wiring chama: SO' os guards que o consumidor DECLAROU (`[tars].guards`).
// Chamar guard nao copiado quebraria a sessao; e' a mesma logica do sync — o consumidor
// paga o peso do que usa.
// ---------------------------------------------------------------------------
/** Um guard DECLARADO vira o comando que o harness roda (relativo ao projeto). */
const guardCommand = (item) => `bash "$CLAUDE_PROJECT_DIR/.ai/base/${destOf({ area: 'guards', item })}"`

/**
 * MATCHER do PreToolUse: em QUAIS ferramentas o guard roda. O default (`Bash|PowerShell`)
 * vale para guard de SHELL, que julga linha de comando; guard que julga CONTEUDO/arquivo
 * declarado pelo projeto traz o proprio matcher em `.ai/tars.toml`:
 *
 *   [hooks.guard]
 *   "meu-guard" = "Edit|Write"
 *
 * Sem isso o sync amarrava TODO guard ao Bash: um guard de conteudo (ex.: `daneel-acoes`,
 * que julga o ESCRITO) so' disparava em comando de shell — nunca na ferramenta que escreve
 * (TARS-BUG-2, reportado pelo coord do Endurance em 14/10). O matcher e' DECLARADO, nunca
 * inferido do nome do arquivo: adivinhar por prefixo quebraria no guard que muda de escopo.
 */
export const GUARD_MATCHERS = (manifest) => manifest.hooks?.guard ?? {}
export const DEFAULT_GUARD_MATCHER = 'Bash|PowerShell'
export const guardMatcher = (manifest, item) => GUARD_MATCHERS(manifest)[item] ?? DEFAULT_GUARD_MATCHER

/** Agrupa comandos por matcher, preservando a ordem de declaracao (hook e' ORDEM). */
function byMatcher(entries) {
  const grupos = new Map()
  for (const { matcher, command } of entries) {
    if (!grupos.has(matcher)) grupos.set(matcher, [])
    grupos.get(matcher).push({ type: 'command', command })
  }
  return [...grupos].map(([matcher, hooks]) => ({ matcher, hooks }))
}

/** PreToolUse: um comando por guard declarado, agrupado pelo matcher declarado. */
export function preToolUseFor(manifest) {
  return byMatcher(hookGuards(manifest).map((item) => ({ matcher: guardMatcher(manifest, item), command: guardCommand(item) })))
}

/**
 * Ambiente NAO INTERATIVO do agente: comando que abre prompt (senha de git, host key do
 * ssh) bloqueia sem TTY ate' o timeout — foi o `git fetch` de 8 min em 07/10. `GIT_TERMINAL_PROMPT=0`
 * faz o git FALHAR ALTO em vez de perguntar; `BatchMode` corta a senha no ssh; `GCM_INTERACTIVE=never`
 * idem no credential manager. Um passo do sync fecha a CLASSE inteira para todo consumidor.
 *
 * Cuidado ao estender: a LISTA DE CHAVES daqui e' o contrato do `wiring/settings` do doctor
 * (`tars-doctrines.mjs` cobra exatamente estas). Coisa que nao seja "nao travar esperando
 * prompt" vai numa constante propria — e' o caso do `ACTOR_ENV`.
 */
export const NONINTERACTIVE_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=15',
}

/**
 * QUEM escreve o commit. O harness do agente se declara ATOR ('agent'); o motor le' esse env
 * (`tars-actor.mjs`) para decidir se cobra a licao do gate condicional `[gates.params.<g>].when`.
 * Sem isso o gate nao distingue o commit do agente do commit humano — e o agente que nao se
 * declara e' tratado como humano por omissao, que e' o lado errado do erro.
 */
export const ACTOR_ENV = { TARS_ACTOR: 'agent' }

/**
 * Hooks que NAO dependem do manifesto: os da base. `guards` declara os do PROJETO e
 * `paths` diz onde o arquivo mora DE FATO (o consumidor pode ter `.ai/guards/` proprio).
 * Hook cujo arquivo nao existe e' OMITIDO: apontar para `.ai/guards/` ausente fazia o
 * harness rodar um `bash: no such file` em toda sessao (defeito do seo-brain, 07/10).
 */
export const BASE_HOOKS = [
  { event: 'PreCompact', matcher: 'manual|auto', file: 'precompact-persist-state.sh' },
  { event: 'SessionStart', matcher: 'startup|resume|clear|compact', file: 'sessionstart-context-digest.sh' },
  { event: 'SessionStart', matcher: 'startup|resume|clear|compact', file: 'ensure-memory-link.sh' },
  // Stop nao tem matcher. Antes ninguem o gerava: o `Stop` posto a mao ficava apontando para a
  // copia velha de `.ai/guards/` no consumidor (STOP-WIRING, segtools 14/10).
  { event: 'Stop', file: 'stop-unfinished-work.sh' },
]

/**
 * Acha o arquivo da base: na base COPIADA primeiro, depois em `.ai/guards/` (o catalogo em modo
 * `self` nao tem base). Com o projeto primeiro, a copia local que ninguem atualiza vencia a do
 * catalogo: o segtools rodava guards de 02/10 sem o fail-closed nem as regras de git (SEG-SELF, 14/10).
 */
export function resolveGuardFile(project, file) {
  for (const rel of [join('base', 'guards'), 'guards']) {
    const full = join(project, '.ai', rel, file)
    if (existsSync(full)) return full
  }
  return null
}

/**
 * O caminho que o hook DEVE citar: o mesmo que `resolveGuardFile` achou, relativo a raiz do
 * projeto (o comando usa `$CLAUDE_PROJECT_DIR/.ai/...`). Emitir `.ai/guards/` fixo enquanto o
 * arquivo mora em `.ai/base/guards/` fazia o harness rodar `bash: no such file` — e o projeto
 * que so' usa a base copiada nao tem `.ai/guards/` nenhum (defeito do seo-brain, 07/10).
 */
export function guardRelPath(project, file) {
  const full = resolveGuardFile(project, file)
  if (!full) return null
  const rel = posix(relative(join(project, '.ai'), full))
  return `.ai/${rel}`
}

/** Guard declarado pelo PROJETO (`[tars].guards`), na pasta propria ou na base copiada. */
export function projectGuardHooks(project, manifest) {
  const out = []
  // O catalogo consumindo a si mesmo guarda o guard em `.ai/guards/`, nao em `.ai/base/guards/`.
  // So' o checkout do catalogo usa `.ai/guards/`; `.ai/VERSION` sozinho nao o identifica (o
  // segtools tem um e rodava as copias velhas dele — SEG-SELF). `isCatalog` cobre o binario (TARS-SELF-1).
  const prefixo = isCatalog(project) ? '.ai' : '.ai/base'
  for (const item of hookGuards(manifest)) {
    const rel = destOf({ area: 'guards', item })
    if (!existsSync(join(project, prefixo, rel))) throw new Error(`guard '${item}' declarado mas ausente (${rel}) — rode \`tars sync\``)
    out.push({ matcher: guardMatcher(manifest, item), command: `bash "$CLAUDE_PROJECT_DIR/${prefixo}/${rel}"` })
  }
  return byMatcher(out)
}

/** Hooks da base, agrupados por evento; sem `project` (teste puro) todos entram. */
function baseHooks(project) {
  const eventos = { PreToolUse: [], PreCompact: [], SessionStart: [], Stop: [] }
  for (const h of BASE_HOOKS) {
    // O caminho do hook e' o que o `resolveGuardFile` ACHOU (projeto ou base copiada); fixo em
    // `.ai/guards/` o harness rodaria um arquivo que nao existe (defeito do seo-brain).
    const rel = project ? guardRelPath(project, h.file) : `.ai/guards/${h.file}`
    if (!rel) continue
    const entry = { ...(h.matcher && { matcher: h.matcher }), hooks: [{ type: 'command', command: `bash "$CLAUDE_PROJECT_DIR/${rel}"` }] }
    const slot = eventos[h.event] ??= []
    const same = slot.find((e) => e.matcher === h.matcher)
    if (same) same.hooks.push(...entry.hooks)
    else slot.push(entry)
  }
  return eventos
}

/**
 * `project` e' opcional: sem ele o settings sai completo (uso legado/teste). Com ele, hook
 * cujo arquivo nao existe no consumidor e' omitido — o sync faz o certo por padrao.
 *
 * PRESERVA o que nao e' do sync (merge sobre o arquivo atual): o sync e' dono de `$schema`,
 * `env` e dos eventos da base (PreToolUse/PreCompact/SessionStart); o resto — `permissions`,
 * evento que o projeto mantem a mao (Stop, ...) — fica intacto. Sem isso o `tars sync`
 * APAGAVA o `Stop` (stop-unfinished-work) e o bloco `permissions` do proprio Tars (07/10).
 */
/**
 * Posse do sync: so' o comando que ELE gera (`bash "$CLAUDE_PROJECT_DIR/.ai/[base/]guards/..."`).
 * Entrada de outro dono no mesmo evento (o `prod-guard` do Tars, hook posto a mao no consumidor)
 * fica — reescrever o evento inteiro derrubava o `prod-guard` calado (SYNC-PRE-TOOL, 14/10).
 * Guard que saiu do manifesto continua sendo do sync: some, como deve.
 */
const MANAGED = /^bash "\$CLAUDE_PROJECT_DIR\/\.ai\/((base\/)?guards|base\/gates)\//

/** Entradas de `atual` cujo comando nao e' do sync, no formato de `byMatcher`. */
export function alheios(entries = []) {
  return byMatcher(entries.flatMap((e) => (e.hooks ?? [])
    .filter((h) => !MANAGED.test(h.command ?? ''))
    .map((h) => ({ matcher: e.matcher, command: h.command }))))
}

/** `PreToolUse` end of the `agent_gates` (BUG-11). The gate script declares its tools: `matcher: X)`; default is Bash. */
export function agentGateHooks(project, manifest) {
  const entries = (manifest.agentGates ?? []).flatMap((g) => {
    const file = project && join(project, '.ai', 'base', 'gates', g, `${g}.sh`)
    if (!file || !existsSync(file)) return []
    const matcher = /^# .*\(matcher: ([^)]+)\)/m.exec(readFileSync(file, 'utf8'))?.[1] ?? 'Bash'
    return [{ matcher, command: `bash "$CLAUDE_PROJECT_DIR/.ai/base/gates/${g}/${g}.sh"` }]
  })
  return byMatcher(entries)
}

export function claudeSettings(manifest, project = null, atual = null) {
  const base = baseHooks(project)
  const fora = (ev) => alheios(atual?.hooks?.[ev])
  return {
    ...(atual ?? {}),
    $schema: 'https://json.schemastore.org/claude-code-settings.json',
    // `ACTOR_ENV` por ULTIMO de proposito: o harness e' quem sabe que o comando vem de um
    // agente. Um `[env]` de consumidor que declare `TARS_ACTOR='human'` isentaria o commit
    // da licao — que e' exatamente o que o guard barra na linha de comando; aqui a mesma
    // classe fecha no arquivo.
    env: { ...NONINTERACTIVE_ENV, ...(manifest.env ?? {}), ...ACTOR_ENV },
    hooks: {
      ...(atual?.hooks ?? {}),
      PreToolUse: [...base.PreToolUse, ...(project ? projectGuardHooks(project, manifest) : preToolUseFor(manifest)), ...agentGateHooks(project, manifest), ...fora('PreToolUse')],
      PreCompact: [...base.PreCompact, ...fora('PreCompact')],
      SessionStart: [...base.SessionStart, ...fora('SessionStart')],
      Stop: [...base.Stop, ...fora('Stop')],
    },
  }
}

/** Escreve `<project>/.claude/settings.json` — idempotente (mesmo conteudo, nada muda). */
/** The nearest folder with `.ai/tars.toml`, from `start` up to the root of the git repo; null when there is none. */
export function nearestProject(start) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.ai', 'tars.toml'))) return dir
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return null
  }
}

const BOOT_INI = '<!-- tars:boot (gerado pelo tars sync; nao edite) -->'
const BOOT_FIM = '<!-- /tars:boot -->'

/** Poe as regras declaradas no topo do arquivo de boot, entre marcas (BUG-9). Idempotente. */
export function blocoDeBoot(atual, regras) {
  const bloco = `${BOOT_INI}\n${regras.trim()}\n${BOOT_FIM}\n`
  const i = atual.indexOf(BOOT_INI)
  const f = atual.indexOf(BOOT_FIM)
  if (i !== -1 && f !== -1) return atual.slice(0, i) + bloco + atual.slice(f + BOOT_FIM.length + 1)
  return atual ? `${bloco}\n${atual}` : bloco
}

const BOOT_PATH = /(?<![\w./-])\.ai\/(?!base\/)([\w-]+\/[\w./-]*\w)/g

/** In a consumer the catalog lives in `.ai/base/`: the boot must cite the path that exists there (TARS-BUG-33). */
export function bootPaths(project, text) {
  return text.replace(BOOT_PATH, (cited, rest) =>
    !existsSync(join(project, cited)) && existsSync(join(project, '.ai', 'base', rest)) ? `.ai/base/${rest}` : cited,
  )
}

/** Catalog paths the boot block cites and the project does not have: an item not declared. */
export function missingBootPaths(project) {
  const file = join(project, 'CLAUDE.md')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const block = text.slice(Math.max(0, text.indexOf(BOOT_INI)), Math.max(0, text.indexOf(BOOT_FIM)))
  return [...new Set([...block.matchAll(BOOT_PATH)].map((m) => m[0]))].filter((p) => /\/(governance|gates|skills|guards|rules|contracts)\//.test(p) && !existsSync(join(project, p)))
}

async function writeBoot(project, manifest) {
  const textos = (manifest.rules ?? [])
    .map((r) => join(project, '.ai', 'base', 'rules', `${r}.md`))
    .filter(existsSync)
    .map((f) => readFileSync(f, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, ''))
  if (!textos.length) return
  for (const nome of ['CLAUDE.md', 'AGENTS.md']) {
    const file = join(project, nome)
    const atual = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const novo = blocoDeBoot(atual, bootPaths(project, textos.join('\n\n')))
    if (novo !== atual) await writeFile(file, novo)
  }
}

export async function writeWiring(project, manifest) {
  await writeBoot(project, manifest)
  const dir = join(project, '.claude')
  const file = join(dir, 'settings.json')
  let atual = null
  if (existsSync(file)) {
    try {
      atual = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      // Ilegivel NAO autoriza reescrever do zero (R4): o merge viraria perda calada das
      // chaves do dono. Falha alto nomeando o arquivo — quem quebrou o JSON conserta.
      throw new Error(
        `.claude/settings.json ilegivel (JSON invalido, nada sobrescrito): ${file}\n` +
          `Conserte o JSON ou apague o arquivo para o Tars gerar do zero.`,
      )
    }
  }
  const body = JSON.stringify(claudeSettings(manifest, project, atual), null, 2) + '\n'
  if (existsSync(file) && (await readFile(file, 'utf8')) === body) return []
  await mkdir(dir, { recursive: true })
  await writeFile(file, body)
  return ['.claude/settings.json']
}

// ---------------------------------------------------------------------------
// Hooks do GIT (fatia 3b): o Tars gera `.githooks/{pre-commit,commit-msg,pre-push}`
// apontando para os gates do manifesto. So' quando o consumidor JA' usa hooks proprios
// (`.githooks/` existe ou `core.hooksPath` ja' aponta para la'): o Tars nao troca o
// `core.hooksPath` de quem nao pediu — wiring silencioso quebrado e' pior que ausente.
// ---------------------------------------------------------------------------
export const GIT_HOOKS = ['pre-commit', 'commit-msg', 'pre-push', 'post-commit']
export const DEFAULT_HOOKS_PATH = '.githooks'

/** Onde os hooks do git moram: `core.hooksPath` do consumidor, ou `null` se ele nao declarou. */
export function hooksPathOf(project) {
  try {
    const p = execFileSync('git', ['-C', project, 'config', '--get', 'core.hooksPath'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return p || null
  } catch {
    return null
  }
}

/** Os hooks do git que o manifesto de fato declara (`[gates].pre-commit`, etc.). */
export function declaredGitHooks(manifest) {
  return GIT_HOOKS.filter((h) => (manifest.gates?.[h] ?? []).length)
}

/**
 * O Tars escreve os hooks do git quando o consumidor DECLAROU um `[gates]` de hook git —
 * o manifesto e' o pedido explicito, e o sync passa a ligar `core.hooksPath` sozinho.
 *
 * Antes o gatilho era a PASTA `.githooks/` ja' existir (ou o `core.hooksPath` ja' apontar
 * para la'): o consumidor novo declarava `pre-commit` e ficava SEM hook nenhum, calado
 * (TARS-BUG-4 / END-SYNC-3, Endurance 14/10). Pedir o gate no manifesto E' pedir o hook.
 *
 * Quem nao declara gate de hook git nao ganha pasta nova — o `core.hooksPath` de quem
 * nunca pediu continua intocado. Sem `manifest` (sonda pura) cai no sinal antigo da pasta.
 */
export function usesGitHooks(project, hooksPath = hooksPathOf(project), manifest = null) {
  if (manifest && declaredGitHooks(manifest).length) return true
  return hooksPath !== null || existsSync(join(project, DEFAULT_HOOKS_PATH))
}

/** A pasta efetiva dos hooks: o declarado, senao o default do projeto. */
/**
 * O que `check` e `doctor` acusam alem da base (Endurance, 01/11): manifesto em versao diferente
 * do lock e gate de hook git declarado com `core.hooksPath` desligado, em que nada roda no commit.
 */
export function divergenciasDeAdocao(project, manifest, lock) {
  const out = []
  const lockV = lock?.tars?.version
  if (manifest?.version && lockV && manifest.version !== lockV) {
    out.push(`AVISO: .ai/tars.toml declara a versao ${manifest.version}, mas o lock esta em ${lockV} (rode \`tars sync --upgrade\` com o binario da versao que quer, ou acerte \`version\` no manifesto)`)
  }
  const cited = missingBootPaths(project)
  if (cited.length) out.push(`AVISO: the boot cites items this repo does not declare: ${cited.join(', ')}`)
  // What git itself reads, not what the sync would fix.
  const dead = hooksPathOf(project) && deadHooks(project, manifest ?? {}, hooksPathOf(project))
  if (dead) out.push(dead)
  if (declaredGitHooks(manifest ?? {}).length && hooksPathOf(project) === null) {
    out.push('gates de hook git declarados, mas core.hooksPath esta desligado: o commit nao roda gate nenhum (rode `tars sync`)')
  }
  // Doutrina `dados-do-projeto`: dado perene mora em `data/` (BUG-18).
  if (existsSync(join(project, 'var'))) out.push('AVISO: pasta var/ no repo; dado perene mora em data/ (doutrina dados-do-projeto)')
  const dados = join(project, 'data')
  const finalidades = ['runtime', 'dev', 'poc', 'bench']
  const soltos = existsSync(dados) ? readdirSync(dados).filter((d) => !d.startsWith('.') && !finalidades.includes(d)) : []
  if (soltos.length) out.push(`AVISO: data/ fora das finalidades: ${soltos.join(', ')} (doutrina dados-do-projeto)`)
  return out
}

export function effectiveHooksPath(project) {
  const declared = hooksPathOf(project) ?? DEFAULT_HOOKS_PATH
  // An absolute path from the other side of a mount (host x container) makes git skip every hook in silence (kerr, 27/11
  // and 03/12): when it does not exist here and the repo has the same folder, the folder of the repo is the one meant.
  const here = basename(declared)
  return isAbsolute(declared) && !existsSync(declared) && here.startsWith('.') && existsSync(join(project, here)) ? here : declared
}

// ---------------------------------------------------------------------------
// Poda da saida gerada orfa (familia D). O gerador (rulesync) escreve a saida de cada
// skill DECLARADA em `.claude/skills/<nome>`, `.agents/skills/<nome>` e
// `.opencode/skills/<nome>`, mas NAO sabe remover a que deixou de ser declarada — skill
// renomeada no catalogo (`fabber-root-cause-debugging` -> `root-cause-debugging`, seo-brain
// 07/10) deixa as DUAS no consumidor. Quem tem a memoria da saida que o gerador criou e' o
// sync, entao a poda mora aqui.
//
// A prova de posse e' o NOME: o sync so' remove a pasta cujo nome ele conhece como de uma
// skill (manifesto AGORA + lock de ANTES), nunca uma pasta alheia. Pasta com nome que o sync
// nunca declarou e' do projeto e so' entra num AVISO — apagar o que nao e' nosso e' o
// incident 07/10 esperando acontecer de novo.
// ---------------------------------------------------------------------------
export const SKILL_TARGETS = ['.claude/skills', '.agents/skills', '.opencode/skills']

/** Nomes de skill que o sync conhece como de sua lavra: o manifesto AGORA + o lock de ANTES. */
export function knownSkills(manifest, lock) {
  const nomes = new Set(declare(manifest, { tars: null }).filter((e) => e.area === 'skills').map((e) => e.item))
  for (const key of Object.keys(lock?.files ?? {})) {
    const m = key.match(/^skills\/(.+)$/)
    if (m) nomes.add(m[1])
  }
  return nomes
}

/**
 * Pastas de skill em cada alvo de ferramenta. Devolve { orphan, foreign }: `orphan` e' a
 * saida de uma skill CONHECIDA que nao esta' mais declarada (poda), `foreign` e' pasta cujo
 * nome o sync nunca declarou (do projeto — nunca se apaga, so' avisa). Olha so' o primeiro
 * nivel: o sync nunca entra numa pasta para decidir apagar.
 */
export function prunePlan(project, manifest, lock) {
  const declaradas = new Set(declare(manifest, { tars: null }).filter((e) => e.area === 'skills').map((e) => e.item))
  const conhecidas = knownSkills(manifest, lock)
  const orphan = []
  const foreign = []
  for (const dir of SKILL_TARGETS) {
    const abs = join(project, dir)
    if (!existsSync(abs)) continue
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (!e.isDirectory() || declaradas.has(e.name)) continue
      const rel = `${dir}/${e.name}`
      if (conhecidas.has(e.name)) orphan.push(rel)
      else foreign.push(rel)
    }
  }
  return { orphan, foreign }
}

/** Remove as pastas orfas; idempotente (nada orfao = nada apagado). */
export async function pruneOrphans(project, orphans) {
  for (const rel of orphans) await rm(join(project, rel), { recursive: true, force: true })
}

/**
 * Tira as pastas VAZIAS da base copiada, de baixo para cima: remover `.ai/base/guards/x.sh`
 * nao pode deixar `.ai/base/guards/` orfa, senao o consumidor acumula diretorio morto a cada
 * item retirado. So' apaga pasta VAZIA — conteudo do projeto nunca entra na conta.
 */
export async function pruneEmptyDirs(root) {
  if (!existsSync(root)) return
  const sub = async (dir) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return false
    }
    for (const e of entries) if (e.isDirectory()) await sub(join(dir, e.name))
    const restantes = await readdir(dir)
    if (!restantes.length && resolve(dir) !== resolve(root)) {
      await rm(dir, { recursive: true, force: true })
      return true
    }
    return false
  }
  await sub(root)
}

/**
 * Corpo do hook: chama o motor `tars hooks <hook>` com `$@` (o git passa o arquivo da
 * mensagem no commit-msg). As quatro fontes, na ordem — a mais portatil primeiro:
 *
 *   1. `$TARS_HOME/dist/tars` — o binario do catalogo. E' o unico caminho que NAO depende
 *      de PATH nem de Node no consumidor, e o `TARS_HOME` ja' e' a variavel de contrato do
 *      Tars (tars.mjs a le primeiro). Antes o corpo citava `$root/dist/tars` — o binario do
 *      PROPRIO consumidor, que nao existe em quem so' consome o catalogo.
 *   2. `tars` no PATH — instalacao global, tambem sem Node.
 *   3. `$TARS_HOME/tools/framework/tars.mjs` — o fonte do motor NO CATALOGO. O consumidor
 *      NAO tem `tools/framework/`: so' o que o `sync` copiou (`.githooks/`, `.ai/`). Sem
 *      esta fonte o hook so' funcionava em quem tem o fonte do Tars (incident 11/10: o
 *      `prepare-commit-msg` do segtools morria com exit 1 e quebrava TODO commit).
 *   4. `node "$root/tools/framework/tars.mjs"` — o proprio catalogo (modo self) e o
 *      consumidor que por acaso tenha o fonte.
 *
 * `TARS_HOME` cai em `/projects/tars` (o mesmo default do `.githooks/pre-commit`): e' por
 * la' que o hook acha o catalogo quando o git nao exporta a variavel.
 *
 * Falha ALTA nomeando as quatro: hook que sai 0 calado e' o commit sem gate que a R4 proibe.
 */
export function hookBody(hook) {
  return (
    '#!/usr/bin/env sh\n' +
    `# Gerado por \`tars sync\` (${hook}) — nao edite a mao: o proximo sync sobrescreve.\n` +
    '# Os gates vem de `[gates]` do .ai/tars.toml (catalogo em .ai/base/gates/, locais do projeto).\n' +
    'set -e\n' +
    'root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"\n' +
    // The commit is judged at THIS worktree's top level (TARS-BUG: kerr, 08/11): TARS_PROJECT
    // inherited from the shell, or exported to point at another checkout, made the gates read
    // that checkout's (empty) index and judge a tree the commit does not touch. The assignment
    // is one-shot (not exported), so the pre-commit body's `exec tars ...` sees it as a command
    // variable and hands it to the engine, and it dies with this hook.
    'TARS_PROJECT="$root"\n' +
    // O default mora numa variavel porque a mensagem de erro cita o caminho PROCURADO:
    // com `$TARS_HOME` cru ela sairia vazia justo quando a variavel nao existe.
    'tars_home="${TARS_HOME:-/projects/tars}"\n' +
    'if [ -x "$tars_home/dist/tars" ]; then exec "$tars_home/dist/tars" hooks ' + hook + ' "$@"; fi\n' +
    'if command -v tars >/dev/null 2>&1; then exec tars hooks ' + hook + ' "$@"; fi\n' +
    'if [ -f "$root/tools/framework/tars.mjs" ]; then exec node "$root/tools/framework/tars.mjs" hooks ' + hook + ' "$@"; fi\n' +
    // Aspas SIMPLES no texto citado: crase dentro de `"..."` e' substituicao de comando —
    // o `sh` EXECUTARIA `tars sync` ao so' MONTAR a mensagem de erro (Incident: hook mudo).
    'echo "hook ' + hook + ': nao achei o binario do Tars — ponha \'tars\' no PATH deste shell; procurei $tars_home/dist/tars, \'tars\' no PATH e $root/tools/framework/tars.mjs" >&2\n' +
    'exit 1\n'
  )
}

/**
 * A marca de autoria: o corpo que o sync gera traz esta linha. Arquivo SEM ela e' do dono —
 * o sync nunca o sobrescreve (incident 07/10: `.githooks/pre-commit` de 319 linhas do
 * segtools foi trocado pelo corpo generico, calado). Posse e' declarada no proprio arquivo,
 * nunca inferida pela existencia da pasta.
 */
export const OWNED = '# Gerado por `tars sync`'

/**
 * Garante o bit de execucao do hook TAMBEM no INDICE do git (`100755`), quando o arquivo ja'
 * esta' versionado. O git decide se roda o hook pelo modo do INDICE, nao do disco: um
 * consumidor que commitou `.githooks/prepare-commit-msg` como `100644` continua com o commit
 * engolido calado ("was ignored because it's not set as executable") mesmo depois de o sync
 * reescrever o conteudo e o disco ficar executavel — o `checkout` restaura o `100644`.
 *
 * Fora de um repositorio git, ou com o hook ainda nao rastreado, nao ha' o que consertar (o
 * disco ja' basta): silencio, nao falha — `git ls-files` devolve vazio nesses casos.
 */
async function writeGitHookMode(project, hooksPath, hook, file) {
  const rel = posix(join(hooksPath, hook))
  let tracked = ''
  try {
    tracked = execFileSync('git', ['-C', project, 'ls-files', '-s', '--', rel], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'], // fora de repo: o git grita no stderr; aqui e' so' a sonda
    })
  } catch {
    return // fora de um repo git: o disco e' a unica testemunha
  }
  if (!tracked.trim()) return // nao rastreado: quem versiona decide o modo depois
  if (tracked.trim().split(/\s+/)[0] === '100755') return // ja' esta' certo
  try {
    execFileSync('git', ['-C', project, 'update-index', '--chmod=+x', '--', rel], { stdio: 'ignore' })
  } catch {
    // Indice somente-leitura ou git ausente no PATH: o disco ja' esta' executavel e o
    // `deadHooks` (POSIX) nao reprova. Nao viramos erro para nao quebrar o sync inteiro.
    await chmod(file, 0o755)
  }
}

/**
 * Liga `core.hooksPath` ao diretorio dos hooks quando o consumidor DECLAROU um gate de hook
 * git e o `core.hooksPath` ainda nao aponta para la'. Sem isso o sync gera os arquivos e o
 * git continua rodando o `.git/hooks` vazio — hook no disco, commit sem gate (TARS-BUG-4).
 *
 * So' mexe quando: (a) ha' gate git declarado, (b) o consumidor NAO tem `core.hooksPath`
 * proprio apontando para outro lugar (idempotente: se ja' aponta, nada muda), e (c) o dir
 * de destino e' o DESTE projeto (`.git` presente). Fora de um repo git, silencio: nao ha' o
 * que ligar.
 */
async function wireHooksPath(project, hooksPath) {
  if (hooksPathOf(project) === hooksPath) return false // ja' aponta (idempotente)
  if (!existsSync(join(project, '.git'))) return false // fora de repo git: nada a ligar
  try {
    execFileSync('git', ['-C', project, 'config', 'core.hooksPath', hooksPath], { stdio: 'ignore' })
    return true
  } catch {
    return false // git ausente/indice somente-leitura: o disco ja' tem os hooks
  }
}

/** Gera os hooks do git declarados; idempotente (mesmo conteudo, nada muda). */
export async function writeGitHooks(
  project,
  manifest,
  hooksPath = effectiveHooksPath(project),
  adopt = [],
) {
  if (!usesGitHooks(project, hooksPathOf(project), manifest)) return []
  const dir = resolve(project, hooksPath)
  const wrote = []
  await mkdir(dir, { recursive: true })
  // Declarar o gate E' pedir o hook: o `core.hooksPath` passa a apontar para ca' sem o
  // consumidor ter de configurar o git a mao (era o buraco do TARS-BUG-4).
  if (await wireHooksPath(project, hooksPath)) wrote.push(`git config core.hooksPath=${hooksPath}`)
  // `prepare-commit-msg` acompanha o `commit-msg`: e' quem INJETA o emoji do tipo (o
  // `validate-commit.mjs --inject`), sem o qual o `commit-msg` reprova a mensagem escrita
  // a mao sem emoji. Declarar `commit-msg` traz os dois — o par e' uma coisa so'.
  const alvos = declaredGitHooks(manifest)
  if (alvos.includes('commit-msg')) alvos.push('prepare-commit-msg')
  const alheios = []
  for (const hook of alvos) {
    const file = join(dir, hook)
    const body = hookBody(hook)
    const existe = existsSync(file)
    const atual = existe ? await readFile(file, 'utf8') : null
    if (existe && atual === body) {
      // Idempotente no CONTEUDO — mas o bit de execucao pode estar errado (o consumidor
      // commitou o hook como 644, ou o disco perdeu o bit). Sem consertar AQUI, o `continue`
      // deixa o hook morto e o `deadHooks` reprova logo abaixo; e o git engole o commit
      // calado ("was ignored because it's not set as executable"). Conserta o disco E o
      // indice: sao duas testemunhas, e o git so' olha a do indice.
      if (!hookVivo(file)) await chmod(file, 0o755)
      await writeGitHookMode(project, hooksPath, hook, file)
      continue
    }
    if (existe && !atual.includes(OWNED)) {
      // Arquivo do dono: so' escreve com `--adopt` (e guarda o original em `.bak`).
      if (!adopt.includes(hook)) {
        alheios.push(`${hooksPath}/${hook}`)
        continue
      }
      await writeFile(file + '.bak', atual)
    }
    await writeFile(file, body, { mode: 0o755 })
    // `writeFile` com `mode` NAO muda o bit de quem JA' existe: adotar um hook do projeto
    // (0644) sem chmod deixaria o hook morto e o `deadHooks` reprovaria o sync logo abaixo.
    await chmod(file, 0o755)
    await writeGitHookMode(project, hooksPath, hook, file)
    wrote.push(`${hooksPath}/${hook}`)
  }
  // R4: falha alta nomeando cada arquivo e as duas saidas — adotar, ou declarar o gate como local.
  if (alheios.length) {
    const names = alheios.map((f) => `  - ${f}`).join('\n')
    throw new Error(
      `hook do projeto sem a marca de autoria (nada sobrescrito):\n${names}\n` +
        `Adote com \`tars sync --adopt <hook>\` (o original fica em <hook>.bak) ou declare o gate como local.`,
    )
  }
  return wrote
}

/**
 * O hook esta' VIVO — o git consegue executa-lo? O bit de execucao e' a prova no POSIX.
 *
 * No win32 ele NAO EXISTE: o NTFS guarda so' o atributo de leitura, e o `statSync().mode`
 * volta 0666 para todo mundo — exigir `0o111` reprovava TODO hook do consumidor Windows
 * dizendo "nao executavel" e o `tars sync` morria logo depois de escrever os hooks certos
 * (Incident: `HOOKS MORTOS` com o hook no lugar). La' quem executa o hook e' o `sh` do
 * Git for Windows, e o que faz o arquivo ser um script — nao um binario qualquer — e' o
 * shebang. Mesma cobertura, outra testemunha: existe + `#!`.
 */
export function hookVivo(file, { win32 = process.platform === 'win32' } = {}) {
  if (!existsSync(file) || !statSync(file).isFile()) return false
  if (!win32) return Boolean(statSync(file).mode & 0o111)
  try {
    return readFileSync(file, 'utf8').startsWith('#!')
  } catch {
    return false
  }
}

/**
 * O consumidor USA hooks proprios mas nenhum hook do manifesto esta' VIVO no disco: o git
 * engole o commit calado (foi a falha do proprio Tars, 07/10 — `.githooks` apontado mas
 * inexistente). Devolve a mensagem de erro (R4) ou `null` quando esta' tudo certo.
 */
export function deadHooks(project, manifest, hooksPath = effectiveHooksPath(project)) {
  if (!usesGitHooks(project, hooksPathOf(project), manifest)) return null
  const esperados = declaredGitHooks(manifest)
  if (!esperados.length) return null
  const dir = resolve(project, hooksPath)
  if (!existsSync(dir)) return `HOOKS MORTOS: core.hooksPath=${hooksPath} nao existe — nenhum gate roda (rode \`tars sync\`)`
  const faltando = esperados.filter((h) => !hookVivo(join(dir, h)))
  return faltando.length
    ? `HOOKS MORTOS: ${faltando.map((h) => `${hooksPath}/${h}`).join('; ')} ausente/nao executavel — nenhum gate roda (rode \`tars sync\`)`
    : null
}

// ---------------------------------------------------------------------------
// init — porta de entrada do consumidor (docs/TARS.md §Catalogo-alvo: "a porta de
// entrada e' `tars init`"). Cria o manifesto minimo e a memoria vazia, e ja' roda o
// sync: projeto que nao consome nada nao precisa de `tars.toml`.
// ---------------------------------------------------------------------------
export const MANIFEST_TEMPLATE = `# Manifesto do consumidor do Tars (docs/TARS.md §Modelo). So' o DECLARADO vem.
# As listas abaixo estao vazias de proposito: descomente e preencha o que este projeto
# usa. O MOTOR vem sempre (ai-memory, ai-layer-check, o sync e os hooks), sem declarar.
[tars]
version = "\${version}"
skills  = ["tars-adoption"]                         # roteiro de adoção; ex. de outras: "agent-coordination", "segtools-sdd"
rules   = []                                        # ex.: ["base"]
memory  = []                                        # fatias da memoria base por tema, ex.: ["git", "db"]
guards  = []                                        # ex.: ["block-secret-dump", "sessionstart-context-digest"]
governance = []                                     # ex.: ["EVOLUTION", "source-of-truth"]

# Matcher do PreToolUse por guard (opcional). Default: "Bash|PowerShell" (guard de shell).
# Guard que julga CONTEUDO/arquivo roda na ferramenta que escreve, nao no Bash:
# [hooks.guard]
# "daneel-acoes" = "Edit|Write"

# Ambiente extra do agente (opcional). O sync SEMPRE injeta o nao interativo
# (GIT_TERMINAL_PROMPT=0, GCM_INTERACTIVE=never, GIT_SSH_COMMAND com BatchMode).
# Descomente so' o que este projeto acrescenta:
# [env]
# MINHA_CHAVE = "valor"

# Identidade de automacao do projeto (opcional; comando: tars identity). O campo bot e' a
# REF no cofre (o mesmo 1Password do tars secrets), nunca o valor da chave:
# [identity]
# actor = "daneel"
# bot = "op://secrets/daneel-bot/homelab/auth-ssh-key"
# key_file = "/home/daneel/.ssh/id_daneel"
# hosts = ["hermes", "nuc"]
# known_hosts = "/home/daneel/.ssh/known_hosts"

[gates]
pre-commit = []                                     # do catalogo: commit-msg, gitleaks, no-add-all, layout-check, ds-gate
pre-push   = []                                     # do catalogo: full-check
local      = []                                     # do PROJETO (moradia propria, nao entra no lock): ex.: ["tools/gates/meu.sh"]
`

/** Cria o manifesto minimo e a memoria vazia, e sincroniza. */
export async function init({ tars = findTars(), project = process.cwd(), log = console.log } = {}) {
  const manifestPath = join(project, '.ai', 'tars.toml')
  // Falha RUIDOSA antes de escrever: projeto que ja' tem manifesto nao e' inicializado
  // por cima (o `init` nunca adivinha o que era do projeto).
  if (existsSync(manifestPath)) throw new Error(`ja' existe ${relative(project, manifestPath)} — projeto ja' inicializado (edite a mao)`)
  const version = readVersion(tars) ?? 'v0.0'
  await mkdir(join(project, '.ai', 'memory'), { recursive: true })
  await writeFile(manifestPath, MANIFEST_TEMPLATE.replace('${version}', version))
  const r = await sync({ tars, project, log })
  log(`init: ${relative(project, manifestPath)} + .ai/memory/ criados (Tars ${version}); rode \`tars sync\` apos declarar itens.`)
  // O `init` NAO avisava que sem gate de hook git nao ha' commit-msg/pre-commit: o
  // consumidor novo comitava sem gate nenhum achando que estava coberto (TARS-BUG-4).
  const manifest2 = await readManifest(project)
  if (!declaredGitHooks(manifest2).length)
    log('init: nenhum gate de hook git declarado — sem `[gates].commit-msg`/`pre-commit` o repo comita SEM GATE (declare e rode `tars sync`).')
  return { manifest: manifestPath, version, wrote: r.wrote }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function arg(name) {
  const i = process.argv.indexOf(name)
  return i === -1 ? null : process.argv[i + 1]
}

// `bun build --compile`: EM TODO modulo embutido o `import.meta.url` vira o do entrypoint
// (`/$bunfs/root/tars`), entao este guarda passaria a ser verdadeiro tambem quando o
// `tars.mjs` apenas importa o modulo — o `dist/tars --help` respondia com o main daqui.
// `tars` marcado no argv desativa o auto-run (tars.mjs) sem tirar o uso direto do arquivo.
if (!process.env.TARS_AS_MODULE && process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const [cmd = 'sync'] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const check = process.argv.includes('--check')
  try {
    const opts = {
      tars: resolve(arg('--tars') ?? findTars()),
      project: resolve(arg('--project') ?? process.cwd()),
    }
    if (cmd === 'init') {
      await init(opts)
    } else if (cmd === 'sync') {
      const r = await sync({ ...opts, check })
      const bad = check && (r.missing.length || r.stale.length || r.absent.length)
      if (bad) {
        console.error('\nbase do Tars inconsistente (rode `tars sync`).')
        process.exit(1)
      }
      if (check) console.log('base do Tars ok.')
    } else {
      throw new Error(`comando desconhecido: '${cmd}' (use sync | init)`)
    }
  } catch (err) {
    console.error(`tars ${cmd}: ${err.message}`)
    process.exit(1)
  }
}

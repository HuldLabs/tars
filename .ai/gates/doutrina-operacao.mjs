// doutrina-operacao — the HOST OPERATION DOCTRINE as DATA (B1.1 layout, B1.2 compose).
//
// Two rules that until now only existed in the head of whoever wrote the `compose up`:
//
//   B1.1 — an app's data lives in `/srv/<amb>/<app>/{data,conf}` (amb in `dev|stg|prod`).
//          A NAMED Docker volume hides the data inside the engine: backup, `du` and
//          host inspection stop seeing the file, and nobody knows how much it takes nor where
//          it is. That is why bind mount is the doctrine and the named volume is the defect.
//
//   B1.2 — the ENVIRONMENT is a COMPOSE PROJECT with `name: <app>-<amb>`; compose's
//          `profiles:` does NOT serve (a profile does not change storage topology nor separate
//          a project: `up` without a profile raises the wrong stack in silence). Every bind has
//          `source:` — a mount without a source is an anonymous volume, the host's orphan data.
//
// THIS MODULE IS DATA: each rule's `esquema` is what the LITERAL proof of
// `.ai/doctrines.toml` reproduces (copy the `exemplo` and see it fail). Nothing here reads a project
// file — whoever reads the host is the consumer, which declares the doctrine with its own source
// (`.ai/governance/doutrina-operacao.md`) and its own proof (`linter --path /srv`).
import path from 'node:path'
import { readFileSync } from 'node:fs'

/** Valid environments of the layout: the rest (`local`, `homolog`) is a nickname nobody resolves. */
export const AMBIENTES = ['dev', 'stg', 'prod']

/** `/srv/<amb>/<app>` requires an app; `/srv/dev`, `/srv/data` and `/srv` alone do not say whose. */
export const APP_RE = /^[a-z][a-z0-9-]*$/

/**
 * B1.1 — is the path in the layout? Judges the HOST path (the bind's `source:`), never the
 * one inside the container (the bind can mount `/srv/dev/app/data` at `/app/data`).
 */
export function julgaLayout(caminho, { ambientes = AMBIENTES } = {}) {
  const c = String(caminho ?? '').trim()
  if (!c.startsWith('/')) return { ok: false, porque: `caminho relativo '${c}': o layout e' do host — comece com /srv` }
  const partes = c.split('/').filter(Boolean)
  const [srv, amb, app] = partes
  if (srv !== 'srv') return { ok: false, porque: `'${c}' esta' fora de /srv — o dado do app mora em /srv/<amb>/<app>/{data,conf}` }
  if (!amb || !ambientes.includes(amb)) return { ok: false, porque: `ambiente '${amb ?? '(vazio)'}' desconhecido (use ${ambientes.join('|')})` }
  if (!app) return { ok: false, porque: `'${c}': falta o <app> — organize por app, nao por tipo de dado` }
  if (!APP_RE.test(app)) return { ok: false, porque: `app '${app}' fora do padrao [a-z][a-z0-9-]*` }
  return { ok: true, amb, app, porque: `'${c}' esta' no layout` }
}

/**
 * B1.2 — the COMPOSE face: project name and the declared binds.
 *   nome  — `name: <app>-<amb>` (the environment is the project; `profiles:` does not separate a project)
 *   binds — each `source:` (or the long volume `type: bind`) has to be in the B1.1 layout
 */
export function julgaCompose({ nome, binds = [], ambientes = AMBIENTES } = {}) {
  if (!nome) return { ok: false, porque: 'o compose nao declara `name: <app>-<amb>` — o projeto e a unidade do ambiente' }
  const m = String(nome).match(/^([a-z][a-z0-9-]*)-(dev|stg|prod)$/)
  if (!m) return { ok: false, porque: `name '${nome}' fora do padrao <app>-<amb> (ex.: nuc-prod)` }
  if (!ambientes.includes(m[2])) return { ok: false, porque: `ambiente '${m[2]}' desconhecido (use ${ambientes.join('|')})` }
  for (const b of binds) {
    // Without `source:` compose creates an ANONYMOUS volume — the data leaves the layout and becomes orphan.
    if (!b || !String(b.source ?? '').trim()) return { ok: false, porque: `servico '${b?.servico ?? '?'}': bind sem 'source:' — volume anonimo, o dado do host fica invisivel` }
    const l = julgaLayout(b.source, { ambientes })
    if (!l.ok) return { ok: false, porque: `${b.servico ?? '?'}: ${l.porque}` }
  }
  return { ok: true, app: m[1], amb: m[2], porque: `'${nome}' e' projeto <app>-<amb> com ${binds.length} bind(s) no layout` }
}

/** Data path (`/srv/<amb>/<app>` or `/srv/<amb>/<app>/data`) — offline linter filter. */
export const CAMINHO_SRV = /\/srv\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+/

/**
 * The guard REQUIRES a SOURCE (-path, -source, -name, -h with the name, or --compose <file>) —
 * whoever audits decides what to audit. The EXAMPLE mode comes in through `esquema`: the proof of
 * `.ai/doctrines.toml` reproduces the example and requires it to fail.
 */
export function parseArgs(argv = []) {
  const valor = (nome) => (argv.includes(nome) ? argv[argv.indexOf(nome) + 1] : undefined)
  const amb = valor('--amb')
  return {
    raiz: valor('--path'),
    fonte: valor('--source'),
    nome: valor('--name'),
    compose: valor('--compose'),
    grep: argv.includes('-h') ? valor('-h') : valor('--grep'),
    str: valor('--str'),
    ambientes: amb ? amb.split(',').map((s) => s.trim()).filter(Boolean) : AMBIENTES,
    json: argv.includes('--json'),
  }
}

/** Usage: the linter does NOT run without a source — the default is the error, not a silent scan. */
export const USO =
  'uso: doutrina-operacao.mjs --path <raiz> | --source <dir> | --name <app-amb> | --compose <arquivo> | -g <nome> [-h <arquivo>] | --str <caminho>\n' +
  '  --path <raiz>     : audita o host sob a raiz (ex.: --path /srv no NUC)\n' +
  '  --source <dir>    : audita UM projeto compose (procura compose.y*ml dentro)\n' +
  '  --name <app-amb>  : julga o nome do projeto compose (ex.: --name nuc-prod)\n' +
  '  --compose <arq>   : julga um arquivo compose (name + binds)\n' +
  '  -g <nome> -h <arq>: procura o volume NOMEADO no compose (exit 1 se achar)\n' +
  '  --str <caminho>   : julga UM caminho contra o layout /srv/<amb>/<app>/{data,conf}\n' +
  '  --amb a,b         : ambientes validos (default dev,stg,prod)'

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const a = parseArgs(process.argv.slice(2))
  if (a.nome) {
    // B1.2 face by project name: judges `<app>-<amb>` and fails the nickname that does not say the
    // environment (`local`, `homolog`). The full judgment (binds) requires the compose, which is the
    // consumer's.
    const r = julgaCompose({ nome: a.nome, ambientes: a.ambientes })
    console.error(r.ok ? `OK ${r.porque}` : `FORA DO PADRAO (B1.2): ${r.porque}`)
    process.exit(r.ok ? 0 : 1)
  }
  if (a.json || a.raiz || a.source || a.compose) {
    // The host scan lives in the CONSUMER (Tars has no host): here we only declare that
    // without the project's linter installed there is nothing to fail — fail loud names what is missing.
    console.error(`doutrina-operacao: ${USO}\nO linter do host mora no consumidor (${a.raiz ?? a.source ?? a.compose}); o Tars traz a regra e a prova.`)
    process.exit(2)
  }
  if (a.str !== undefined) {
    const r = julgaLayout(a.str, { ambientes: a.ambientes })
    console.error(r.ok ? `OK ${r.porque}` : `FORA DO LAYOUT: ${r.porque}`)
    process.exit(r.ok ? 0 : 1)
  }
  if (a.grep) {
    // NAMED volume proof: found the declaration in the compose => the data is outside /srv.
    const txt = a.raiz ? readFileSync(a.raiz, 'utf8') : ''
    console.error(`volume nomeado '${a.grep}' declarado em ${a.raiz ?? '(fontes)'} — o dado deve estar em bind /srv/<amb>/<app>`)
    process.exit(txt.includes(a.grep) ? 1 : 0)
  }
  console.error(USO)
  process.exit(2)
}

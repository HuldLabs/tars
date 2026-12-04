// gate release-guard — commit que mexe no MOTOR do Tars tem de subir a versao E trazer
// entrada no CHANGELOG (ou declarar `No-Release: <motivo>`).
//
// PORQUE: o consumidor precisa das notas de upgrade (foi o que custou turnos ao seo-brain,
// 07/10). Um commit que muda `tools/framework/tars-*.mjs`, `.ai/gates/`, `.ai/guards/` ou
// `.ai/governance/` sem subir a versao deixa o consumidor sem saber que mudou — o defeito
// que este repositorio existe para corrigir.
//
// Contrato (pre-commit): roda `git diff --cached` no projeto (TARS_PROJECT ou cwd), le a
// lista de arquivos tocados e compara `.ai/VERSION` com o HEAD. exit != 0 = reprova.
// Escape: `No-Release: <motivo de 10+ chars>` no corpo da mensagem do commit.
//
// LEVEL (dev.31): a commit that takes `.ai/VERSION` out of `-dev.N` (drops `-dev`,
// bumps patch/minor/major, or skips N) is a LEVEL change — only the OWNER decides it
// (release.md). It needs `Level-Approved: <date> <where>` from the owner in the message.
// And `-rc.M` in the version source never ships: the RC is a TAG, the source stays dev.N.
//
// OPEN VERSION (owner, 04/12): a version exists only when the owner cuts it (tag `v<version>` published). While the
// HEAD version has no tag, a commit that touches the engine JOINS it: the note goes into that version's CHANGELOG
// section, without a bump; opening the next version then is a cut, and only the owner decides it (`Level-Approved`).
// Measured case: Tars #120 bumped to dev.32 with dev.31 untagged (the gate asked for a bump), undone by #121; #118 had
// joined dev.31 through the `No-Release` escape, the only way the old gate allowed. Tag state unknown (no remote, no
// network) keeps the old rule (bump + CHANGELOG) and says so.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

/** Arquivos cuja mudanca OBRIGA versao+CHANGELOG (o motor e a doutrina do catalogo). */
export const TRIGGERS = [/^tools\/framework\/tars-.*\.mjs$/, /^\.ai\/gates\//, /^\.ai\/guards\//, /^\.ai\/governance\//]

/** O commit toca o motor? (usa os arquivos staged). */
export const tocaMotor = (arquivos) => arquivos.some((a) => TRIGGERS.some((re) => re.test(a)))

/** Versao do catalogo: `.ai/VERSION` (a fonte; `package.json` e' o espelho). */
export function versaoDe(root) {
  const v = join(root, '.ai', 'VERSION')
  if (!existsSync(v)) return null
  return readFileSync(v, 'utf8').trim() || null
}

/** Versao no HEAD (a commitada). `null` quando o arquivo ainda nao existe no git. */
function versaoNoHead(root) {
  try {
    return execFileSync('git', ['-C', root, 'show', 'HEAD:.ai/VERSION'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/** `cut` (tag `v<version>` exists), `open` (the remote answered without it) or `unknown` (no remote, no network). */
export function estadoDaVersao(root, versao) {
  if (!versao) return 'unknown'
  const tag = `refs/tags/v${versao}`
  const local = spawnSync('git', ['-C', root, 'rev-parse', '-q', '--verify', tag], { encoding: 'utf8' })
  if (local.status === 0) return 'cut'
  const remote = spawnSync('git', ['-C', root, 'ls-remote', '--tags', 'origin', tag], { encoding: 'utf8', timeout: 5000 })
  if (remote.status !== 0 || remote.error) return 'unknown'
  return remote.stdout.trim() ? 'cut' : 'open'
}

const staged = (root) =>
  execFileSync('git', ['-C', root, 'diff', '--cached', '--name-only'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

/** `MAJOR.MINOR.PATCH[-pre]` parsed; `null` when it does not match. */
export function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec((v ?? '').trim())
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? null } : null
}

/** Kinds of LEVEL change from `de` to `para` (empty = same level). `dev.N` -> `dev.N+1` is
 *  not a level change; dropping `-dev`, bumping a number or skipping N is. */
export function levelChanges(de, para) {
  const a = parseVersion(de)
  const b = parseVersion(para)
  if (!a || !b || de === para) return []
  const kinds = []
  const devA = /^dev\.(\d+)$/.exec(a.pre ?? '')
  const devB = /^dev\.(\d+)$/.exec(b.pre ?? '')
  if (devA && !b.pre) kinds.push('dropping -dev')
  if (a.major !== b.major) kinds.push('major')
  if (a.minor !== b.minor) kinds.push('minor')
  if (a.patch !== b.patch) kinds.push('patch')
  // N restarts when the number changes; the number is what needs the owner then.
  if (!kinds.length && devA && devB) return +devB[1] === +devA[1] + 1 ? [] : ['skipping N']
  if (!kinds.length) kinds.push(`pre-release ${a.pre ?? '-'} -> ${b.pre ?? '-'}`)
  return kinds
}

/**
 * Julga o commit staged. Devolve `{ok, motivo}` — sem efeito colateral (o CLI traduz).
 * `mensagem` (opcional) e' o texto do commit, para o escape `No-Release:`.
 */
export function julgar(root, { mensagem = null, arquivos = staged(root), head = versaoNoHead(root), atual = versaoDe(root), estado = null } = {}) {
  // The RC lives in the TAG, never in the version source (release.md, "Versao candidata").
  if (atual && /-rc\.\d+$/.test(atual)) return { ok: false, motivo: `.ai/VERSION has -rc suffix (${atual}); the RC is a tag, not the source` }
  const levels = levelChanges(head, atual)
  if (levels.length) {
    const approved = /^\s*Level-Approved:\s*\d{4}-\d{2}-\d{2}\s+\S.{2,}/im.test(mensagem ?? '')
    if (!approved) return { ok: false, motivo: `level change (${levels.join(' + ')}) without \`Level-Approved: <date> <where>\`` }
  }
  if (!tocaMotor(arquivos)) return { ok: true, motivo: 'nao toca o motor do Tars' }
  if (mensagem && /No-Release:\s*\S[\s\S]{9,}/i.test(mensagem)) return { ok: true, motivo: 'No-Release declarado' }
  const subiuVersao = atual && atual !== head
  const changelog = arquivos.some((a) => a === 'CHANGELOG.md')
  const situacao = estado ?? estadoDaVersao(root, head)
  if (situacao === 'open') {
    const approved = /^\s*Level-Approved:\s*\d{4}-\d{2}-\d{2}\s+\S.{2,}/im.test(mensagem ?? '')
    if (subiuVersao && !approved) {
      return { ok: false, aberta: true, motivo: `${head} is still open (no tag v${head}): add the note to its CHANGELOG section; opening ${atual} is a cut, the owner's (\`Level-Approved\`)` }
    }
    if (!subiuVersao && changelog) return { ok: true, motivo: `note joins the open ${head}` }
    if (!subiuVersao) return { ok: false, aberta: true, motivo: `${head} is open (no tag): CHANGELOG.md has no note in its section` }
  }
  if (subiuVersao && changelog) return { ok: true, motivo: `versao ${head} -> ${atual} + CHANGELOG` }
  const faltando = []
  if (!subiuVersao) faltando.push(situacao === 'unknown' ? '.ai/VERSION nao subiu (tag state unknown: no remote or no network)' : '.ai/VERSION nao subiu')
  if (!changelog) faltando.push('CHANGELOG.md sem entrada')
  return { ok: false, motivo: faltando.join(' + ') }
}

const mensagemDe = (root) => {
  // No `pre-commit` o arquivo da mensagem nao existe (so' no commit-msg): le a mensagem
  // do indice quando houver, senao o corpo do ultimo `-m`. Sem ela, so' resta exigir o par.
  //
  // Em WORKTREE `.git` e' um ARQUIVO (`gitdir: <caminho>`) e nao um diretorio: montar o
  // caminho a mao lia um arquivo inexistente, `mensagem` voltava vazia e o escape
  // `No-Release:` ficava INALCANCAVEL — o autor via "FALHOU" sem ter como se declarar
  // isento (fail-closed que virou fail-quieto). `git rev-parse --git-path` responde o
  // caminho certo nas duas formas; se nem assim houver mensagem, isso e' DITO.
  try {
    const g = spawnSync('git', ['rev-parse', '--git-path', 'COMMIT_EDITMSG'], { cwd: root, encoding: 'utf8' })
    const rel = g.status === 0 && g.stdout.trim() ? g.stdout.trim() : join('.git', 'COMMIT_EDITMSG')
    const f = isAbsolute(rel) ? rel : join(root, rel)
    if (existsSync(f)) return readFileSync(f, 'utf8')
    console.error('gate release-guard: sem mensagem de commit legivel (procurei ' + f + ') — sem o corpo lido o escape No-Release nao vale.')
    return ''
  } catch {
    console.error('gate release-guard: nao consegui ler a mensagem de commit — sem o corpo lido o escape No-Release nao vale.')
    return ''
  }
}

// --- CLI (pre-commit) ------------------------------------------------------
if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const root = process.env.TARS_PROJECT ?? process.cwd()
    // No commit-msg o git passa o ARQUIVO da mensagem em argv[2]: e a fonte direta. Fora
    // dele (pre-commit) cai no mensagemDe, que so acha o COMMIT_EDITMSG quando ja existe.
    const daArgv = process.argv[2] && existsSync(process.argv[2]) ? readFileSync(process.argv[2], 'utf8') : ''
    const r = julgar(root, { mensagem: daArgv || mensagemDe(root) })
  if (!r.ok) {
    process.stderr.write(
      [
        `RELEASE GUARD: commit toca o motor do Tars (${r.motivo}).`,
        '',
        r.aberta
          ? 'A versao do HEAD ainda nao foi cortada (sem tag): acrescente a nota na secao dela no `CHANGELOG.md`, sem subir a versao.'
          : 'Versao ja cortada (ou sem como conferir a tag): suba `.ai/VERSION` (e o espelho `package.json`) e abra a secao nova no',
        r.aberta ? '' : '`CHANGELOG.md` com as 4 subsecoes (O que mudou / Por que / Arquivos impactados / O que o consumidor faz).',
        'Se for isento de nota, declare `No-Release: <motivo>` no commit.',
        'Troca de nivel (sair de -dev, patch/minor/major, pular N) e` do DONO: o commit precisa',
        'de `Level-Approved: <AAAA-MM-DD> <onde>` no corpo. `-rc.M` nunca vai na fonte da versao.',
        '',
      ].join('\n'),
    )
    process.exit(1)
  }
}

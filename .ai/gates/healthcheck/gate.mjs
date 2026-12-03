// healthcheck — `--version` is NOT a healthcheck: it proves the binary answers, not that the
// service is up. A crash-loop passes that test (B6.1, 14/10 plan).
//
// The source is finding 12 of the homelab collection (14/10): the healthcheck of the
// telemetry recipe was `openobserve --version` — the container restarted in a LOOP and compose
// declared it HEALTHY, because the binary answered before dying. The `depends_on:
// condition: service_healthy` released the next service against a service that was not
// there. The right proof is hitting the PORT: `GET /healthz` from inside the container.
//
// The gate judges the SHAPE in the health declaration of operation files (compose, record,
// recipe, post-apply script): the `test:` / `healthcheck:` / `HEALTHCHECK` / post-apply command
// that ONLY asks the version FAILS. Judgment by COMMAND token (not by loose text
// regex): `--version` inside a comment, log string or field name
// does not count — and what the parser does not understand is SAID, never passes silently.
//
// Parameters (optional, in `[gates.params.healthcheck]` of .ai/tars.toml):
//   allow = list of exempt path fragments (e.g. ["docs/", "receitas/exemplo/"])

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const project = process.env.TARS_PROJECT ?? process.cwd()
const params = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const allow = Array.isArray(params.allow) ? params.allow : []

// The gates directory itself (and the consumer's copy in `.ai/base/gates/`, Endurance 01/11)
// is not an OPERATION file: `.ai/gates/**/gate.mjs` quotes
// "healthcheck" and `--version` as DOCUMENTATION of what it charges — judging the gate's source
// against itself gives a false positive (found when running the gate with the hooks on).
// The same holds for a TEST file (`*.test.mjs`/`test_*.py`): the fixture carries `--version`
// as the case's DATA, not as the project's real healthcheck.
const NAO_E_OPERACAO = /(^|\/)\.ai\/(base\/)?gates\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$/

// What declares health: the field name in yaml/toml (healthcheck, test, HEALTHCHECK) and the
// post-apply step (assert_health, aguarda_saudavel, wait_healthy).
const DECLARA_SAUDE = /\b(healthcheck|health_check|HEALTHCHECK|healthz|saude|saudavel|healthy|post[_-]?apply)\b/i
// The forms that do NOT prove health: asking the version or the binary's own existence.
const SO_VERSION = /(^|[\s;&|`$("'])(--version|-V|--help|-h)([\s;&|`$)"']|$)/

/** The commands of a text, one per line (yaml # comment goes out). */
function comandos(texto) {
  return texto
    .split('\n')
    .map((l, i) => ({ linha: i + 1, texto: l.replace(/#.*$/, '').trim() }))
    .filter((l) => l.texto)
}

/**
 * Judges ONE file: "file:line — reason" per health declaration that only looks at the
 * version. Empty list = the file passes; null = NOT judged (the caller shouts).
 */
export function julgaArquivo(arquivo, texto) {
  const achados = []
  const linhas = texto.split('\n')
  let declarando = null
  for (const { linha, texto: corpo } of comandos(texto)) {
    const abre = corpo.match(DECLARA_SAUDE)
    if (abre) declarando = linha
    // Inside a health block, or on the line that opens it: only --version is a finding.
    if (declarando === null) continue
    if (SO_VERSION.test(corpo) && !/healthz|\/health|\/livez|\/readyz|curl|wget|nc |socket|tcp/i.test(corpo)) {
      achados.push(arquivo + ':' + linha + ' — healthcheck que so pergunta a versao (--version); o crash-loop passa')
    }
    // The block ends when the indentation goes back to the field owner's level.
    const dono = linhas[declarando - 1].match(/^\s*/)[0].length
    const atual = linhas[linha - 1].match(/^\s*/)[0].length
    if (linha !== declarando && atual <= dono) declarando = null
  }
  return achados
}

/**
 * Judges a real project: every operation file under the root, with the same
 * health declaration. Ignores what is not an operation file.
 */
export function julgaProjeto(raiz) {
  const r = spawnSync('git', ['-C', raiz, 'ls-files', '-z'], { encoding: 'utf8' })
  if (r.status !== 0 || typeof r.stdout !== 'string') return null
  const arquivos = r.stdout.split('\0').filter(Boolean)
  const OPERACAO = /(^|\/)(compose|docker-compose|.*\.compose|.*health.*)[^/]*[.](ya?ml|toml|py|mjs|cjs|sh)$/i
  const achados = []
  for (const f of arquivos) {
    if (!OPERACAO.test(f) || allow.some((x) => f.includes(x)) || NAO_E_OPERACAO.test(f)) continue
    let texto
    try { texto = readFileSync(raiz + '/' + f, 'utf8') } catch { continue }
    achados.push(...julgaArquivo(f, texto))
  }
  return achados
}

const mensagem = (achados) => [
  'HEALTHCHECK: `--version` NAO prova saude (B6.1).',
  '',
  ...achados.map((a) => '  ' + a),
  '',
  '  Passe a bater na porta: `GET /healthz` de DENTRO do container',
  '  (ex.: `test: ["CMD", "curl", "-fsS", "http://127.0.0.1:5080/healthz"]`),',
  '  e faca o post-apply ASSERTAR o mesmo endpoint. Ver .ai/gates/healthcheck/GATE.md.',
  '',
].join('\n')

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const raiz = project
  const staged = spawnSync('git', ['-C', raiz, 'diff', '--cached', '--name-only', '-z', '--diff-filter=ACM'], { encoding: 'utf8' })
  const alvo = staged.status === 0 && staged.stdout ? staged.stdout.split('\0').filter(Boolean)
    : (spawnSync('git', ['-C', raiz, 'ls-files', '-z'], { encoding: 'utf8' }).stdout || '').split('\0').filter(Boolean)
  if (!alvo.length) {
    console.error('gate healthcheck: git nao respondeu — NAO julguei.')
    process.exit(1)
  }
  const achados = []
  for (const f of alvo) {
    if (allow.some((x) => f.includes(x)) || NAO_E_OPERACAO.test(f)) continue
    if (!/\.(ya?ml|toml|py|mjs|cjs|sh)$/i.test(f)) continue
    let texto
    try { texto = readFileSync(raiz + '/' + f, 'utf8') } catch { continue }
    const julgado = julgaArquivo(f, texto)
    if (julgado === null) { console.error('gate healthcheck: ' + f + ' — nao julgado.'); continue }
    achados.push(...julgado)
  }
  if (achados.length) { console.error('\n' + mensagem(achados)); process.exit(1) }
  process.exit(0)
}

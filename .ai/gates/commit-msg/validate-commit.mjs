// Validates/injects a commit in the format <emoji> <type>(<scope>): <descr> (INV-GIT-2),
// validates branch (<type>/<slug>) and tag (SemVer) — ported from Fabber
// (docs/reference/fabber-githooks/conventional_emoji.py), in Node.
// And validates the lesson/incident record (INV-LESSON-1): fix/bug/hotfix requires
// trailer `Incident:`/`No-Incident: <reason>`; feat/refactor/perf requires
// `Lesson:`/`No-Lesson: <reason>` with reason >=10 chars. Escape = trailer,
// never --no-verify. Ported from seo-brain §9-10 (idea, rewritten in Node).
// Usage:
//   node validate-commit.mjs --validate <msgFile>
//   node validate-commit.mjs --inject <msgFile>
//   node validate-commit.mjs --validate-branch <branch>
//   node validate-commit.mjs --validate-tag <tag>
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TYPES, EMOJI, SUBJECT_RE, MAX_SUBJECT } from './emoji.mjs';

const [mode, arg] = [process.argv[2], process.argv[3]];

// dev.8, slice 2: `[gates.params.commit-msg] lesson = "agent"` makes the lesson/incident
// requirement CONDITIONAL on the AUTHOR — the agent records what it learned, the human who
// writes by hand does not invent a lesson. Default `always`: charges everyone (the usual).
// Emoji, type and the 72 chars do NOT depend on the param — they always apply.
const PARAMS = JSON.parse(process.env.TARS_GATE_PARAMS || '{}');

const SEMVER_RE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const PRERELEASE_ROOTS = new Set(['dev', 'alpha', 'beta', 'rc', 'preview', 'pre', 'canary']);
const BUILD_ROOTS = new Set(['build', 'exp', 'sha', 'local', 'hotfix', 'fix']);
const BRANCH_RE = /^([a-z]+)\/([a-z0-9][a-z0-9._-]{1,})$/;
const BRANCH_TYPES = new Set(Object.keys(TYPES).filter((t) => t !== 'merge'));

// Lesson/incident record gate (INV-LESSON-1, seo-brain §9-10).
const INCIDENT_TYPES = new Set(['fix', 'bug', 'hotfix']);
const LESSON_TYPES = new Set(['feat', 'refactor', 'perf']);
const NO_TRAILER_MIN = 10; // "nothing new" only counts if it names it (reason >=10 chars)
// TARS-RED-1: `fix:` WITHOUT touching a test file is the correction that proves nothing —
// the test that FAILS before the fix is what tells a fix from a guess (R4).
// Honest escape: `No-Test: <reason >=10 chars>` in the body (e.g. typo, doc, config).
const TEST_RE = /(^|\/)(test|tests|spec|specs|__tests__|__fixtures__)\//i;
// Shell counts as a test (Endurance, 14/10: all its tests are .sh/.bats).
const TEST_FILE_RE = /\.(test|spec)\.([cm]?[jt]sx?|sh)$|_test\.sh$|(^|\/)test-[^/]+\.sh$|\.bats$|(^|\/)(test_[^/]+|[^/]+_test)\.py$|(^|\/)tests?\.py$|(^|\/)conftest\.py$/i;

// Lesson/incident in FOUR FIELDS (fabber LESSONS-LEARNED.md, report item 36).
// A checklist alone catches the symptom again; the 4 fields force the CAUSE. "be more careful"
// is never a cause nor a correction — and the `root cause` field cannot repeat the `why`.
const CAMPOS = ['error', 'why', 'root cause', 'origin', 'hypotheses', 'correction'];
// 5th field (doctrine "incident -> propagated prevention", governance/incidente-vira-prevencao.md):
// `propagation` names the Tars LAYER that prevents the class from returning + the commit, or `n/a`
// with a reason. Mandatory in a NEW lesson; in an old lesson (without it) it only WARNS — no history break.
const CAMPOS_EXTRA = ['propagation'];
// `hypotheses` is the MIDDLE field (slice 2/5): between `origin` and the correction, it records what was
// TESTED AND DISCARDED — one variable per experiment. Without it the lesson keeps only the winning
// hypothesis and the next session repeats the dead ends already walked.
// Mandatory in a NEW lesson (block); in an old / 1-line lesson it only WARNS — no history break.
const CAMPOS_MEIO = ['hypotheses'];
// The commit goes to the history, which is English: a Portuguese key is refused with its English name (owner, 2026-12-03).
const PORTUGUESE = { erro: 'error', porque: 'why', 'causa raiz': 'root cause', origem: 'origin', hipoteses: 'hypotheses', correcao: 'correction', propagacao: 'propagation' };
const PORTUGUESE_RE = new RegExp('^\\s*(?:[-*]\\s*)?(' + Object.keys(PORTUGUESE).join('|') + ')\\s*:', 'i');
function rejectPortugueseKeys(body) {
  const found = body.split(/\r?\n/).map((l) => l.match(PORTUGUESE_RE)?.[1].toLowerCase()).filter(Boolean);
  if (!found.length) return;
  console.error('\ncommit-msg: lesson keys are English (the commit is English). Rename:');
  for (const k of new Set(found)) console.error(`  ${k}: -> ${PORTUGUESE[k]}:`);
  console.error('');
  process.exit(1);
}
const CAMPO_RE = new RegExp('^\\s*(?:[-*]\\s*)?(' + [...CAMPOS, ...CAMPOS_EXTRA, ...CAMPOS_MEIO].join('|') + ')\\s*:\\s*(.*)$', 'i');
const VAGO_RE = /^(seja mais cuidadoso|ter mais cuidado|be more careful|prestar aten[cç][aã]o|mais aten[cç][aã]o)\b/i;

/** Collects the `Lesson:`/`No-Lesson:`/`Incident:`/`No-Incident:` trailers from the body. */
function trailers(msg) {
  const out = {};
  for (const line of msg.split(/\r?\n/)) {
    const m = line.match(/^\s*(Lesson|No-Lesson|Incident|No-Incident|No-Test)\s*:\s*(.*)$/i);
    if (m) out[m[1].toLowerCase()] = m[2].trim();
  }
  return out;
}

/**
 * Reads the 4-field BLOCK (`error:` / `why:` / `root cause:` / `correction:`) from the body.
 * Returns the map of the ones that appeared (min/max of 3-4 fields per section) — the enforcer is
 * requireTrailer, which also checks `root cause` != `why` (otherwise it did not dig a level).
 */
function blocoLicao(msg) {
  const campos = {};
  for (const line of msg.split(/\r?\n/)) {
    const m = line.match(CAMPO_RE);
    if (m) campos[m[1].toLowerCase()] = m[2].trim();
  }
  return campos;
}

/** Normalizes to compare root cause × why (lowercase, without trailing punctuation/accents). */
const norm = (s) => String(s ?? '').toLowerCase().replace(/[.;:!?\s]+$/g, '').trim();

/**
 * Requires the record of the type. The gate accepts TWO forms:
 *   1. 1-line `Lesson:`/`Incident:` trailer, or `No-<Kind>: <reason >=10 chars>`;
 *   2. the 4-field block (`error`/`why`/`root cause`/`correction`) — which the `fix`
 *      commit REQUIRES (item 36): the 1-line trailer resolves the incident; the root cause requires
 *      the four. `root cause` == `why` fails: it did not dig a level.
 */
function requireTrailer(type, tr, blocos, kind) {
  const cap = kind[0].toUpperCase() + kind.slice(1);
  const temNo = tr[`no-${kind}`] && tr[`no-${kind}`].length >= NO_TRAILER_MIN;
  const b = blocos[kind] || {};
  const faltando = CAMPOS.filter((c) => !b[c]);
  const temBloco = faltando.length === 0;
  // 5th field `propagation`: REQUIRED in the block (new lesson). 1-line lesson only WARNS — the
  // short form is legacy and cannot break history (doctrine incident-vira-prevencao).
  const avisoPropaga = (bloco) => {
    if (!bloco || bloco.propagation) return;
    console.error(`\ncommit-msg: AVISO — falta 'propagation' (5o campo da licao).`);
    console.error('  diga a CAMADA que impede a classe de voltar + o commit, ou `n/a` com motivo');
    console.error('  (guard > doctor > env/config do sync > gate de CI > skill — o mais automatico ganha):');
    console.error('    propagation: guard <commit> | doctor <commit> | ... | n/a <motivo>\n');
  };
  // `hypotheses` sits between `origin` and the correction: what was tested and discarded, one variable
  // per experiment. New block without it = lesson that keeps only the winning hypothesis — FAILS.
  // Short form (1 line) is legacy: only WARNS.
  const faltaHipoteses = (b) => !b.hypotheses;
  const avisoHipoteses = () => {
    console.error(`\ncommit-msg: AVISA — falta 'hypotheses' (o que foi testado e descartado).`);
    console.error('  registre as hipoteses descartadas, UMA VARIAVEL por experimento:');
    console.error('    hypotheses: <h1 descartada porque...; h2 descartada porque...>\n');
  };
  const exigeHipoteses = (cap2) => {
    console.error(`\ncommit-msg: '${cap2}' veio sem 'hypotheses' — o que foi testado e descartado.`);
    console.error('  sem elas a proxima sessao repete os becos sem saida ja percorridos.');
    console.error('  registre uma variavel por experimento, dizendo por que cada uma caiu:');
    console.error('    hypotheses: o parser lia a secao errada (descartada: o log mostrava a secao certa);');
    console.error('               faltava reset por item (confirma a causa)\n');
    process.exit(1);
  };
  // The FIRST question is the ORIGIN (doctrine "origin before symptom"): the root cause is the
  // structural gap; `origin` is what made the gap appear. Block WITHOUT it = new lesson
  // incomplete: FAILS. 1-line lesson is legacy — only WARNS.
  const faltaOrigem = (b) => !b.origin;
  const avisoOrigem = () => {
    console.error(`\ncommit-msg: AVISA — falta 'origin' (a causa da causa raiz).`);
    console.error('  diga o que fez o buraco ESTRUTURAL nascer — nao repita a causa raiz:');
    console.error('    origin: <a decisao/ausencia que criou o buraco>\n');
  };
  const exigeOrigem = () => {
    console.error(`\ncommit-msg: '${cap}' veio sem 'origin' — a PRIMEIRA pergunta e a origem.`);
    console.error('  `root cause` e o buraco estrutural; `origin` e o que fez esse buraco nascer.');
    console.error("  sem ela, a licao corrige o sintoma e deixa a fonte de pe'.\n");
    console.error('    origin: <a decisao/ausencia que criou o buraco>\n');
    process.exit(1);
  };
  // `root cause` == `why` = did not dig the level. Applies to the Incident AND to the lesson: the
  // repeated sentence is the symptom, not the cause (fabber LESSONS-LEARNED.md).
  const mesmas = b['root cause'] && b['why'] && norm(b['root cause']) === norm(b['why']);
  const exigeCausa = () => {
    console.error(`\ncommit-msg: '${cap}' tem 'root cause' igual ao 'why' — cave um nivel.`);
    console.error('  `why` e o mecanismo imediato; `root cause` e o buraco ESTRUTURAL que o permitiu');
    console.error('  (o check que falta, a instrucao ambigua, o buraco de processo). Se forem a mesma frase,');
    console.error('  a licao vai voltar a acontecer.\n');
    process.exit(1);
  };

  if (kind === 'incident') {
    // `No-Incident: <reason>` is the escape documented in GATE.md (fix without incident, e.g. text).
    // Without this exit the message offered the escape and always refused it (bug U13, nutrelu 21/11).
    if (temNo && !Object.keys(b).length) return;
    // real `fix`: the Incident has to come WITH the 4 fields (1 line is not enough).
    if (!temBloco) {
      console.error(`\ncommit-msg: '${type}' exige o Incident em 4 campos (INV-LESSON-1).`);
      console.error(`  campos que faltam ou estao vazios: ${faltando.length ? faltando.join(', ') : '—'}`);
      console.error('  escreva no corpo:');
      console.error('    Incident:');
      console.error('      error: <what was wrong, concrete>');
      console.error('      why: <the immediate mechanism>');
      console.error('      root cause: <the structural gap; do NOT repeat the why>');
      console.error('      origin: <what created the gap; do not repeat the root cause>');
      console.error('      hypotheses: <tested and discarded, one variable per experiment>');
      console.error('      correction: <the file/gate that changes, never "be more careful">');
      console.error('      propagation: <layer + commit, or `n/a` with a reason>');
      console.error(`  ou escape com No-Incident: <motivo com >=${NO_TRAILER_MIN} chars>\n`);
      process.exit(1);
    }
    if (mesmas) exigeCausa();
    if (faltaOrigem(b)) exigeOrigem();
    if (faltaHipoteses(b)) exigeHipoteses(cap);
    avisoPropaga(b);
    return;
  }

  // Lesson: 1-line trailer OR complete block (the choice is the author's).
  if (mesmas) exigeCausa();
  // 1-line trailer: LEGACY form — only WARNS (cannot break history), both for the
  // `origin` and for the `propagation`. The BLOCK is the new form, and there the origin is required.
  if (tr[kind] || temNo) {
    if (faltaOrigem(b)) avisoOrigem();
    if (faltaHipoteses(b)) avisoHipoteses();
    return;
  }
  // Complete block without `propagation` = new lesson incomplete: WARNS, does not fail (history).
  // Without `origin` = lesson that fixes the symptom: FAILS (doctrine "origin before symptom").
  if (temBloco) {
    if (faltaOrigem(b)) exigeOrigem();
    if (faltaHipoteses(b)) exigeHipoteses(cap);
    return avisoPropaga(b);
  }
  if (Object.keys(b).length) { avisoOrigem(); avisoHipoteses(); }
  avisoPropaga(b);
  console.error(`\ncommit-msg: commit '${type}' sem registro de licao.`);
  console.error('  registre o aprendizado em 1 linha ou no bloco de 4 campos:');
  console.error(`    Lesson: <texto|id>   (ou No-Lesson: <motivo com >=${NO_TRAILER_MIN} chars>)`);
  console.error('    Lesson:');
  console.error('      error: <what was wrong>');
  console.error('      why: <the immediate mechanism>');
  console.error('      root cause: <the structural gap; do NOT repeat the why>');
  console.error('      origin: <what created the gap; do not repeat the root cause>');
  console.error('      hypotheses: <tested and discarded, one variable per experiment>');
  console.error('      correction: <the file/gate that changes>');
  console.error('      propagation: <layer + commit, or `n/a` with a reason>');
  console.error('  (escapar e' + ' trailer, nunca --no-verify)\n');
  process.exit(1);
}

/**
 * TARS-RED-1: `fix:`/`🐛` must touch a TEST FILE (or escape with `No-Test:`).
 * Reads the staged paths via `git diff --cached --name-only -z` at the project root.
 * No git/repo (isolated fixture): does not judge — a gate that invents a path fails everything, and
 * a false positive is worse than absence (the gate runs in the real hook, where git exists).
 */
function exigeTesteVermelho(msg, tr) {
  const temNoTest = tr['no-test'] && tr['no-test'].length >= NO_TRAILER_MIN;
  if (temNoTest) return;
  const cwd = process.env.TARS_PROJECT ?? process.cwd();
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd, encoding: 'utf8' });
  if (r.status !== 0 || typeof r.stdout !== 'string') return;
  const arquivos = r.stdout.split('\0').filter(Boolean);
  if (!arquivos.length) return; // merge/rebase with nothing staged: nothing to judge
  if (arquivos.some((f) => TEST_RE.test(f) || TEST_FILE_RE.test(f))) return;
  // Rust keeps the test in the source file (TARS-BUG-34): it counts when the commit ADDS a test.
  const rust = spawnSync('git', ['diff', '--cached', '-U0', '--no-ext-diff', '--no-color', '--', '*.rs'], { cwd, encoding: 'utf8' });
  if (/^\+\s*#\[(?:\w+::)?test\b/m.test(rust.stdout ?? '')) return;
  console.error('\ncommit-msg: fix/bug/hotfix sem TESTE no commit (TARS-RED-1).');
  console.error('  a correcao veio, mas nada prova que ela reprovava ANTES (R4).');
  console.error('  toque o arquivo de teste que cobre o caso (ou o que REPRODUZ a falha) —');
  console.error('  no minimo um `*.test.{js,ts,sh}`/`*.spec.*`/`*_test.sh`/`test-*.sh`/`*.bats`/`test_*.py` ou algo em `test/`/`tests/`;');
  console.error(`  sem teste cabivel (typo, doc, config)? escape pelo corpo: No-Test: <motivo >=${NO_TRAILER_MIN} chars>\n`);
  process.exit(1);
}

/**
 * WHO wrote the commit — the decision is the engine's (`TARS_ACTOR`, computed by
 * `tools/framework/tars-actor.mjs`), which sees the env AND the message. Running the validator
 * ALONE (test, direct use), the actor module is loaded from the catalog; in a consumer
 * it does not exist (sync copies the gates, not `tools/framework/`), so the import is
 * dynamic. Without any module the default is 'human' — the side that CHARGES the lesson: a fallback
 * that loosens would be the gate that passes silently.
 *
 * `TARS_ACTOR` only SHORTCUTS when it says `agent` — the value that LOOSENS the gate (the agent pays the
 * lesson) is the only one that can be trusted alone. Any other value (`human`, `0`,
 * empty) proves nothing: it falls into the engine, which reads env AND message. Until dev.8 the env value
 * was returned raw, and a `TARS_ACTOR=human` left in the operator's environment exempted the
 * AGENT from the lesson without anyone having declared anything.
 */
async function atorDaMensagem(msg) {
  if (process.env.TARS_ACTOR === 'agent') return 'agent';
  const here = dirname(fileURLToPath(import.meta.url));
  const candidatos = [
    join(here, '..', '..', '..', 'tools', 'framework', 'tars-actor.mjs'),
    join(process.env.TARS_PROJECT ?? process.cwd(), 'tools', 'framework', 'tars-actor.mjs'),
  ];
  for (const p of candidatos) {
    if (!fs.existsSync(p)) continue;
    const { actor } = await import(pathToFileURL(p).href);
    return actor({ env: process.env, msg });
  }
  return 'human';
}

// --validate-branch / --validate-tag are independent of any file.
if (mode === '--validate-branch') {
  const b = (arg || '').trim();
  if (!b) { console.error('branch vazia'); process.exit(1); }
  if (b === 'main' || b === 'master' || b.startsWith('dependabot/') || b.startsWith('renovate/')) process.exit(0);
  const m = b.match(BRANCH_RE);
  if (!m || !BRANCH_TYPES.has(m[1])) {
    console.error(`branch invalida '${b}': use <type>/<kebab-slug> (tipos: ${[...BRANCH_TYPES].sort().join(', ')})`);
    process.exit(1);
  }
  process.exit(0);
}
if (mode === '--validate-tag') {
  const t = (arg || '').trim();
  const m = t.match(SEMVER_RE);
  if (!m) { console.error(`tag invalida '${t}': esperado vMAJOR.MINOR.PATCH[-PRERELEASE][+BUILD]`); process.exit(1); }
  if (m[4] && !PRERELEASE_ROOTS.has(m[4].split('.')[0])) { console.error(`pre-release invalido '${m[4]}'`); process.exit(1); }
  if (m[5] && !BUILD_ROOTS.has(m[5].split('.')[0])) { console.error(`build metadata invalido '${m[5]}'`); process.exit(1); }
  process.exit(0);
}

if (!arg) process.exit(0);
const msg = fs.readFileSync(arg, 'utf8');
const lines = msg.split(/\r?\n/);
const first = lines[0] || '';

// merges/reverts/fixups/squash = no subject to validate
if (/^(Merge |Revert |fixup! |squash! )/.test(first) || first.startsWith('Revert "')) process.exit(0);

if (mode === '--validate') {
  const m = first.match(SUBJECT_RE);
  if (!m) {
    console.error('\ncommit-msg: formato invalido. Use: <emoji> <type>(<scope>): <descricao>');
    console.error('  tipos: ' + Object.keys(TYPES).join(', '));
    console.error('  ex.:    ✨ feat(hub): adiciona login local');
    console.error(`  subject: ${JSON.stringify(first)}`);
    console.error('  fix the message; the hook is never bypassed.\n');
    process.exit(1);
  }
  // EMOJI has to match the TYPE (Fabber's commit-msg uses --require-emoji).
  const type = first.match(/(?:^\S+\s+)?([a-z]+)(\(|!|:)/)?.[1];
  if (type && TYPES[type]) {
    const got = first.match(/^(\S+)\s+/)?.[1];
    if (got !== TYPES[type]) {
      console.error(`commit-msg: emoji '${got}' nao casa com o tipo '${type}' (esperado '${TYPES[type]}').`);
      console.error('  (o prepare-commit-msg injeta o emoji correto — se chegou aqui errado, rode de novo.)\n');
      process.exit(1);
    }
  }
  if (first.length > MAX_SUBJECT && !first.startsWith('Merge')) {
    console.error(`commit-msg: sujeito com ${first.length} chars (max ${MAX_SUBJECT}).`);
    process.exit(1);
  }
  // INV-LESSON-1: fix/bug/hotfix records an incident; feat/refactor/perf records a lesson.
  // The lines above already exempted merge/revert/fixup!/squash!.
  const ctype = first.match(/(?:^\S+\s+)?([a-z]+)(\(|!|:)/)?.[1];
  const body = lines.slice(1).join('\n');
  const blocos = { incident: blocoLicao(body), lesson: blocoLicao(body) };
  // "be more careful" is never a root cause nor a correction (fabber LESSONS-LEARNED.md).
  for (const [campo, valor] of Object.entries(blocos.lesson)) {
    if ((campo === 'root cause' || campo === 'correction') && VAGO_RE.test(valor)) {
      console.error(`commit-msg: '${campo}' vago ('${valor.slice(0, 40)}') — nomeie o arquivo/gate, nao o cuidado.`);
      process.exit(1);
    }
  }
  // `lesson = "agent"`: whoever writes by hand (no trailer, no CLAUDECODE) does not pay the lesson —
  // the record is the agent's. TARS-RED-1 (fix without test) stays OUTSIDE the conditional: the proof
  // of the correction is not a lesson, and applies to both authors.
  const cobraLicao = PARAMS.lesson !== 'agent' || (await atorDaMensagem(msg)) === 'agent';
  if (INCIDENT_TYPES.has(ctype) || LESSON_TYPES.has(ctype)) rejectPortugueseKeys(body);
  if (INCIDENT_TYPES.has(ctype)) {
    if (cobraLicao) requireTrailer(ctype, trailers(body), blocos, 'incident');
    exigeTesteVermelho(msg, trailers(body));
  }
  if (LESSON_TYPES.has(ctype) && cobraLicao) requireTrailer(ctype, trailers(body), blocos, 'lesson');
  process.exit(0);
}

if (mode === '--inject') {
  // Normalizes the emoji: the TYPE is the source of truth (replaces wrong ones, idempotent).
  const m2 = first.match(/^(?:(\S+)\s+)?([a-z]+)(\([a-z0-9_/-]+\))?(!)?:\s+(.+)$/);
  if (m2) {
    const type = m2[2];
    const emoji = TYPES[type];
    if (emoji) {
      const rebuilt = `${emoji} ${type}${m2[3] || ''}${m2[4] || ''}: ${m2[5]}`;
      if (rebuilt !== first) { lines[0] = rebuilt; fs.writeFileSync(arg, lines.join('\n')); }
    }
  }
  process.exit(0);
}

void EMOJI;

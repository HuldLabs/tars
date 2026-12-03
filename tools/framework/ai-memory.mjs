// Validates the operational memory (.ai/memory/operational-memory.jsonl).
// GLOBAL TOOLING (lives in tools/, NOT under hub/ — hub is the APP). Ported from the idea
// of the Fabber contract test (tests/contracts/test_ai_memory_schema.py), with our
// REDUCED schema.
// Usage: node tools/framework/ai-memory.mjs --check   (gate; runs in pre-commit)
//      node tools/framework/ai-memory.mjs --check --file <arquivo.jsonl>
//      (--file only points the READ at a fixture — pre-commit does not pass it,
//       so the lock keeps judging the curated file; it serves to prove SEG-5's AC-02
//       without touching `.ai/memory/operational-memory.jsonl`)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { findSecrets } from "./secrets-patterns.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
if (process.env.SHOW_REPO) process.stderr.write("REPO=" + REPO + " ARGV1=" + process.argv[1] + "\n");
const FILE = path.join(REPO, ".ai", "memory", "operational-memory.jsonl");
// SEG-862: the INCIDENT ledger (error/recurrence) has its own, shorter schema.
export const LEDGER_FILE = path.join(REPO, ".ai", "memory", "incident-ledger.jsonl");
export const LEDGER_KEYS = ["id", "date", "title", "what", "cause", "fix", "recurrence", "source", "tags"];
// TARS-TAGS-1 (slice F1): `classe`/`destino` already existed; `prompt_rule` comes in (what
// becomes a line in the worker template), `ambiente` (where the lesson applies) and `shell` (the facet).
/** The Portuguese keys the ledger had until dev.30: refused, and renamed by `tars memory migrate`. */
export const OLD_LEDGER_KEYS = {
  data: "date", titulo: "title", o_que: "what", causa: "cause", correcao: "fix", recorrencia: "recurrence", fonte: "source",
  classe: "class", destino: "destination", contorno: "workaround", ambiente: "environment", origem: "origin",
  hipoteses: "hypotheses", propagacao: "propagation",
};
const renameKeys = (e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [OLD_LEDGER_KEYS[k] ?? k, v]));

/** Renames the old keys of a JSONL file, keeping order and values. Returns how many entries changed (0 = nothing written). */
export function migrateKeys(file) {
  if (!fs.existsSync(file)) return 0;
  let changed = 0;
  const lines = fs.readFileSync(file, "utf8").split("\n").map((l, i) => {
    if (!l.trim()) return l;
    let e;
    try { e = JSON.parse(l); } catch (err) { throw new Error(`${file}:${i + 1}: ${err.message}`); }
    const clash = Object.keys(e).filter((k) => k in OLD_LEDGER_KEYS && OLD_LEDGER_KEYS[k] in e);
    if (clash.length) throw new Error(`${file}:${i + 1}: both ${clash.map((k) => `${k} and ${OLD_LEDGER_KEYS[k]}`).join(", ")}; keep one`);
    if (!Object.keys(e).some((k) => k in OLD_LEDGER_KEYS)) return l;
    changed++;
    return JSON.stringify(renameKeys(e));
  });
  if (changed) fs.writeFileSync(file, lines.join("\n"));
  return changed;
}
export const OPTIONAL_LEDGER_KEYS = ["source_id", "repo", "class", "destination", "workaround", "prompt_rule", "environment", "shell", "origin", "hypotheses", "propagation"];
// The field doc is the contract's other half: the list there must be the SAME as
// SCHEMA_KEYS. Before SEG-5 the doc listed `expires_at`/`supersedes_entry_id`/
// `promoted_from`, which this gate refuses — a documented entry failed.
const SCHEMA_DOC = path.join(REPO, ".ai", "memory", "README.md");

export const SCHEMA_KEYS = [
  "id",
  "ts",
  "scope",
  "statement",
  "durability",
  "source_refs",
  "confidence",
  "validation_status",
];
// SOFON-MEM-1: the boot reads ONLY the INDEX; the memory loads on demand (the map in
// `.ai/memory/memory.index.json`). Optional, only in federated entries.
export const OPTIONAL_KEYS = ["source_id", "repo", "source", "tags", "environment", "shell"];

// ---- TARS-TAGS-1 (F1): CONTROLLED tag vocabulary ---------------------------
// `.ai/memory/tags.toml` is the CLOSED list (SSOT): a tag outside it does not enter the ledger.
// Free tags already produced 373 words for 192 incidents; a synonym becomes an `aliases` of
// the existing id. TOML micro-parser for the subset the file uses (`[[tag]]`/`[[ambiente]]`
// /`[[shell]]`/`[[classe]]` with `id` + `aliases`): the repo has no TOML dependency and the
// structure is predictable (R2 — do not pull a whole parser for 4 keys).
export const TAGS_FILE = path.join(REPO, ".ai", "memory", "tags.toml");

/** Reads tags.toml -> { tags:[{id,aliases}], ambientes:[id], shells:[id], classes:[id] }. */
export function loadTags(file = TAGS_FILE) {
  const out = { tags: [], ambientes: [], shells: [], classes: [], alias: new Map(), file };
  if (!fs.existsSync(file)) return out;
  let secao = null;
  let atual = null;
  // Breaks a line into `chave=valor` pairs, honoring quotes — the SAME line may
  // bring `[[tag]] id = "x" aliases = ["a","b"]` or `[[ambiente]] id = "any" descricao = "…"`.
  const pares = (linha) => {
    const achados = [];
    const re = /([a-z_]+)\s*=\s*("(?:[^"]*)"|\[[^\]]*\]|[^\s]+)/g;
    let m;
    while ((m = re.exec(linha))) achados.push([m[1], m[2]]);
    return achados;
  };
  const desvalor = (bruto) => {
    if (/^".*"$/.test(bruto)) return bruto.slice(1, -1);
    if (bruto.startsWith("[")) {
      return bruto.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
    }
    return bruto;
  };
  for (const cru of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const linha = (cru.split("#")[0] ?? "").trim(); // no end-of-line comment
    if (!linha) continue;
    const mSec = linha.match(/^\[\[([a-z_]+)\]\]\s*(.*)$/);
    if (mSec) {
      secao = mSec[1];
      atual = { id: null, aliases: [] };
      if (secao === "tag") out.tags.push(atual);
      for (const [chave, bruto] of pares(mSec[2] ?? "")) aplicar(chave, desvalor(bruto));
      continue;
    }
    if (!secao) continue;
    for (const [chave, bruto] of pares(linha)) aplicar(chave, desvalor(bruto));
  }

  function aplicar(chave, valor) {
    if (secao === "tag") {
      if (chave === "id") atual.id = valor;
      else if (chave === "aliases") atual.aliases = Array.isArray(valor) ? valor : [];
    } else if (secao === "ambiente" && chave === "id") out.ambientes.push(valor);
    else if (secao === "shell" && chave === "id") out.shells.push(valor);
    else if (secao === "classe" && chave === "id") out.classes.push(valor);
  }
  for (const t of out.tags) {
    if (t.id) out.alias.set(t.id, t.id);
    for (const a of t.aliases ?? []) out.alias.set(a, t.id);
  }
  return out;
}

/** Where the value lands in the closed list: exact id, known alias, or null. */
export function resolveTag(valor, catalogo = loadTags()) {
  return catalogo.alias.get(String(valor)) ?? null;
}

/**
 * Validates the tags against the closed vocabulary. Rules (TARS-TAGS-1):
 *  - a tag outside tags.toml FAILS and SUGGESTS the alias id (R4: the error names the good value);
 *  - a comma inside the tag FAILS (the 9 old entries split during the F3 migration);
 *  - `ambiente` (any entry) and `shell` (ledger) validated against the catalog lists.
 * An entry WITHOUT tags stays valid IN THIS slice — requiring >=1 tag is the migration (F3).
 */
export function validateTags(e, kind = "ledger", catalogo = loadTags()) {
  const errs = [];
  if (Array.isArray(e.tags)) {
    for (const [i, t] of e.tags.entries()) {
      if (typeof t !== "string") { errs.push(`tags[${i}] nao e' texto`); continue; }
      if (/[,\s]/.test(t)) { errs.push(`tags[${i}]='${t}' tem virgula (uma tag por item)`); continue; }
      if (!catalogo.alias.has(t)) {
        const sug = catalogo.tags.map((x) => x.id).find((id) => id.startsWith(t.slice(0, 3)));
        errs.push(`tags[${i}]='${t}' fora de tags.toml${sug ? `; use '${sug}'` : "; cadastre o id em tags.toml"}`);
      }
    }
  }
  if (e.environment !== undefined && !catalogo.ambientes.includes(e.environment)) {
    errs.push(`environment='${e.environment}' invalido (${catalogo.ambientes.join("|")})`);
  }
  if (kind === "ledger" && e.shell !== undefined && !catalogo.shells.includes(e.shell)) {
    errs.push(`shell='${e.shell}' invalido (${catalogo.shells.join("|")})`);
  }
  // `classe` (TARS-REC-1) is FREE TEXT today and the migration to the closed A-D catalog is
  // another slice (F3): failing `c/x` here would break the ledger already in use. Only what COLLIDES
  // with the new catalog fails — the A-D slice is already used by `classe` for COUNTING,
  // so a 1-character value outside A-D is pending migration, not a new error.
  if (kind === "ledger" && e.class !== undefined) {
    const c = String(e.class);
    const ehCurto = c.length === 1;
    if (ehCurto && catalogo.classes.length && !catalogo.classes.includes(c)) {
      errs.push(`class='${e.class}' invalida (${catalogo.classes.join("|")} — catalogo failure-modes.toml)`);
    }
  }
  return errs;
}

/** Returns the error list (empty = valid). `exists(rel)` checks source_refs. */
export function validateMemoryEntry(e, opts = {}) {
  const errs = [];
  // `null`, number or array (`[1,2]`) pass through the one-line JSON.parse: the `in` below
  // throws TypeError on them and the gate would die with a stack instead of failing the line.
  if (!e || typeof e !== "object" || Array.isArray(e)) return ["entrada nao e um objeto JSON"];
  for (const k of SCHEMA_KEYS) if (!(k in e)) errs.push(`falta a chave '${k}'`);
  for (const k of Object.keys(e)) if (!SCHEMA_KEYS.includes(k) && !OPTIONAL_KEYS.includes(k)) errs.push(`chave desconhecida '${k}'`);

  if (typeof e.id !== "string" || !/^mem-[a-z0-9-]+$/.test(e.id)) errs.push("id invalido (esperado mem-<slug>)");
  if (typeof e.ts !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(e.ts)) errs.push("ts invalido (ISO-8601)");
  if (typeof e.scope !== "string" || !/^[a-z0-9/_-]+$/.test(e.scope)) errs.push("scope invalido (lowercase, '/'-sep)");
  if (typeof e.statement !== "string" || e.statement.trim().length < 10) errs.push("statement curto");
  if (!["durable", "ephemeral"].includes(String(e.durability))) errs.push("durability invalido (durable|ephemeral)");
  if (!["high", "medium", "low"].includes(String(e.confidence))) errs.push("confidence invalida (high|medium|low)");
  if (!["verified", "observed"].includes(String(e.validation_status))) errs.push("validation_status invalido");

  if (!Array.isArray(e.source_refs) || e.source_refs.length === 0) {
    errs.push("source_refs vazio (a prova tem de existir)");
  } else if (opts.exists && !e.repo) {
    for (const r of e.source_refs) {
      // `arquivo.md:12` (line) is legitimate proof: only the PATH must exist.
      const rel = typeof r === "string" ? r.split("#")[0].split(":")[0] : "";
      if (/:/.test(String(r))) continue;
      // An ABSOLUTE path (fixture in tmpdir, store imported by hand) is judged by the
      // real FS: `path.join(REPO, "/tmp/x")` would give nonexistent for a file that exists.
      if (path.isAbsolute(rel)) { if (!fs.existsSync(rel)) errs.push(`source_ref inexistente: '${String(r)}'`); continue; }
      if (!rel || !opts.exists(rel)) errs.push(`source_ref inexistente: '${String(r)}'`);
    }
  }
  for (const bad of ["transcript", "secret", "password", "token", "raw_chat", "content_dump"]) {
    if (bad in e) errs.push(`chave proibida '${bad}' (sem segredo/transcricao)`);
  }
  if (e.tags !== undefined && !Array.isArray(e.tags)) errs.push("tags invalido (array)");
  else if (Array.isArray(e.tags)) errs.push(...validateTags(e, "memory"));
  // SEG-862: literal secret value in ANY field (the same family as pre-commit).
  const hits = findSecrets(JSON.stringify(e));
  if (hits.length) errs.push(`segredo em texto puro (${hits.join(", ")})`);
  return errs;
}

// ---- SEG-862: identity, survivor, ledger, doctor --------------------------
// A port of the IDEA (not the engine) from farmega.v2 `.ai/scripts/memory_runtime.py:2079`
// (`entry_identity`) and `:2332` (`entry_preference_rank`), HEAD 617239d. The engine there
// has 4,760 lines and 3 layers; here there are 45 entries — only the hash and the rank.

/** Exact identity of an entry: hash of kind+scope+title+content+source. */
export function entryIdentity(e = {}) {
  // The `id` NEVER enters: it is a surrogate (renaming cannot create a "new entry"). The title,
  // when it exists, enters; without it the identity is (kind, scope, content, source).
  const kind = e.kind ?? e.durability ?? "mem";
  const scope = e.scope ?? "";
  const title = e.title ?? "";
  const content = e.content ?? e.statement ?? e.what ?? "";
  const source = [...(e.source ?? e.source_refs ?? [])].map(String).sort().join("\n");
  return crypto.createHash("sha256").update([kind, scope, title, content, source].join("\u001f")).digest("hex");
}

/**
 * The SURVIVOR's preference key (pure function) for the group of the same subject:
 * durability (durable<operacional) > origin (human<imported<derived<ia) > older first.
 * The `min` of the key is the survivor. Exposed for the curator to use later (no CLI yet).
 */
export function survivorRank(e = {}) {
  const dur = { durable: 0, ephemeral: 1, operational: 1 };
  const org = { human: 0, imported: 1, derived: 2, ia: 3, ai: 3 };
  return [dur[String(e.durability)] ?? 9, org[String(e.origin)] ?? 4, String(e.ts ?? e.date ?? "9999")];
}

/** Among entries of the same subject, returns the one that survives. */
export function pickSurvivor(entries) {
  if (!entries || entries.length === 0) return null;
  return entries.reduce((a, b) => (JSON.stringify(survivorRank(a)) <= JSON.stringify(survivorRank(b)) ? a : b));
}

/** Incident ledger errors (minimal schema + identity). */
export function validateLedgerEntry(e, avisos = [], catalogo = loadTags()) {
  const errs = [];
  if (!e || typeof e !== "object" || Array.isArray(e)) return ["entrada nao e um objeto JSON"];
  const old = Object.keys(e).filter((k) => k in OLD_LEDGER_KEYS);
  if (old.length) return [`Portuguese keys (${old.map((k) => `${k} -> ${OLD_LEDGER_KEYS[k]}`).join(", ")}); run \`tars memory migrate\``];
  for (const k of LEDGER_KEYS) if (!(k in e)) errs.push(`falta a chave '${k}'`);
  for (const k of Object.keys(e)) if (!LEDGER_KEYS.includes(k) && !OPTIONAL_LEDGER_KEYS.includes(k)) errs.push(`chave desconhecida '${k}'`);
  if (typeof e.id !== "string" || !/^inc-[a-z0-9-]+$/.test(e.id)) errs.push("id invalido (esperado inc-<slug>)");
  if (typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(e.date)) errs.push("date invalida (ISO-8601)");
  if (typeof e.title !== "string" || e.title.trim().length < 10) errs.push("title curto");
  // TARS-REC-1: `recorrencia` became a COUNT (>= 1). The old boolean still passes, but
  // WARNS about migration: `true` = already repeated (2), `false` = first time (1). Counting is what
  // lets `tars doctor` report the class that repeated; a boolean does not tell 2 from 20.
  if (typeof e.recurrence === "boolean") {
    avisos.push("recurrence booleana (migrar para numero: true->2, false->1)");
  } else if (typeof e.recurrence !== "number" || !Number.isInteger(e.recurrence) || e.recurrence < 1) {
    errs.push("recurrence invalida (numero inteiro >= 1; booleano legado = aviso)");
  }
  if (!Array.isArray(e.source) || e.source.length === 0) errs.push("source vazio (a prova tem de existir)");
  if (!Array.isArray(e.tags)) errs.push("tags invalido (array)");
  else errs.push(...validateTags(e, "ledger", catalogo));
  const hits = findSecrets(JSON.stringify(e));
  if (hits.length) errs.push(`segredo em texto puro (${hits.join(", ")})`);
  return errs;
}

/** Appends an entry (memory OR ledger) if the schema is ok and the identity is new. */
export function addEntry(raw, { file = FILE, kind = "memory" } = {}) {
  const e = typeof raw === "string" ? JSON.parse(raw) : raw;
  const errs = kind === "ledger" ? validateLedgerEntry(e) : validateMemoryEntry(e);
  if (errs.length) throw new Error(`entrada recusada: ${errs.join("; ")}`);
  const id = entryIdentity(e);
  const existing = fs.existsSync(file) ? readJsonl(file).entries.filter((e) => e && typeof e === "object") : [];
  for (const [i, cur] of existing.entries()) {
    if (entryIdentity(cur) === id) throw new Error(`duplicata exata (linha ${i + 1}, id '${cur.id}')`);
  }
  if (kind === "ledger") ensureLedger(file);
  fs.appendFileSync(file, JSON.stringify(e) + "\n");
  return { id, file, count: existing.length + 1 };
}

/** Reads a .jsonl tolerantly: each raw line + the parse error (if any). */
export function readJsonl(file) {
  if (!fs.existsSync(file)) return { entries: [], errors: [] };
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
  return { entries: lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }), errors: [] };
}

/** Creates the empty ledger if it does not exist. */
export function ensureLedger(file = LEDGER_FILE) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  return file;
}

/**
 * TARS-REC-1: groups the ledger by `classe` and reports the class that ALREADY REPEATED.
 *
 * The owner's rule (07/10): `recorrencia >= 2` without `destino` = FAILURE — the class came back
 * twice and there is no backlog item closing it. A single occurrence is only an episode
 * (does not promote); with a destination, the debt is named. Returns the FAILURES and the summary.
 */
export function classesRecorrentes(entries) {
  const porClasse = new Map();
  for (const e of entries) {
    if (!e || typeof e !== "object" || Array.isArray(e) || !e.class) continue;
    const n = typeof e.recurrence === "number" ? e.recurrence : e.recurrence === true ? 2 : 1;
    const cur = porClasse.get(e.class) ?? { class: e.class, ocorrencias: 0, destination: null, entradas: [] };
    cur.ocorrencias += n;
    if (!cur.destination && e.destination) cur.destination = e.destination;
    cur.entradas.push(e.id);
    porClasse.set(e.class, cur);
  }
  const todas = [...porClasse.values()].sort((a, b) => b.ocorrencias - a.ocorrencias || a.class.localeCompare(b.class));
  const falhas = todas.filter((c) => c.ocorrencias >= 2 && !c.destination);
  return { classes: todas, falhas };
}

/** Doctor: judges BOTH files. Returns { errors, files: {<rel>: {count}} }. */
export function doctor(files) {
  const errors = [];
  const avisos = [];
  const counts = {};
  const ledgerEntries = [];
  const targets = files ?? [
    { file: FILE, kind: "memory" },
    { file: LEDGER_FILE, kind: "ledger" },
  ];
  for (const { file, kind } of targets) {
    const rel = path.relative(REPO, file);
    if (!fs.existsSync(file)) { counts[rel] = 0; continue; }
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
    counts[rel] = lines.length;
    const seen = new Map();
    const exists = (r) => fs.existsSync(path.join(REPO, r));
    lines.forEach((l, i) => {
      let e;
      try { e = JSON.parse(l); } catch (err) {
        errors.push(`${rel} linha ${i + 1}: JSON invalido (${err.message})`);
        return;
      }
      const errs = kind === "ledger" ? validateLedgerEntry(e, avisos) : validateMemoryEntry(e, { exists });
      for (const m of errs) errors.push(`${rel} linha ${i + 1} (${e && e.id ? e.id : "sem id"}): ${m}`);
      if (e && typeof e === "object" && !Array.isArray(e)) {
        const id = entryIdentity(e);
        if (seen.has(id)) errors.push(`${rel} linha ${i + 1} (${e.id}): identidade duplicada da linha ${seen.get(id)}`);
        else seen.set(id, i + 1);
        if (kind === "ledger") ledgerEntries.push(e);
      }
    });
  }
  // TARS-REC-1: the class that repeated without a destination is a FAILURE (not a warning) — it is the owner's "X = 2".
  const { classes, falhas } = classesRecorrentes(ledgerEntries);
  for (const c of falhas) {
    errors.push(
      `classe '${c.class}' repetiu ${c.ocorrencias}x sem 'destination' (id do item de backlog que fecha a classe)`,
    );
  }
  return { errors, avisos, counts, classes };
}

// SEG-869: the boot reads ONLY the INDEX (operational, SEG-864); the ledger leaves the boot
// and gets its own file — the old index (operational+ledger) was the most
// expensive item of the boot. One line per entry, title cut at TITLE_MAX (KISS).
export const INDEX_FILE = path.join(REPO, ".ai", "memory", "INDEX.md");
export const LEDGER_INDEX_FILE = path.join(REPO, ".ai", "memory", "LEDGER-INDEX.md");
const TITLE_MAX = 70;
// SOFON-MEM-1: how many INDEX facts the boot carries. The ceiling is the BOOT BUDGET's
// (`.ai/boot-budget.json`, judged by `ai-layer-check.mjs`), minus the
// AGENTS.md/CLAUDE.md/agent/MEMORY.md lines — that is why it comes from the JSON, and not
// from a loose number that would age silently.
const BOOT_BUDGET_DOC = path.join(REPO, ".ai", "boot-budget.json");
const INDEX_SOURCE_FILE = path.join(REPO, ".ai", "memory", "memory.index.json");
// Header + truncation report tokens. This is, on purpose, the generator's only
// fixed number: with 484 entries it is worth 3.7% of what is left for the
// index. If the memory shrinks enough for the whole index to fit, this fat
// does not matter; if it grows, the cut happens (and shows in the report).
const COMPACT_TOKENS = 200;
export const DEFAULT_BOOT_BUDGET = 15800;
export const DEFAULT_TITLE_MAX = 68;

// TARS-MEM-2: memory in TWO layers. `base` is the versioned copy that the Tars
// sync puts in the repo (changes only through promotion); `projeto` is where the sessions write.
// The boot reads the UNION; same `id` or same `name` -> the project wins. Writes ALWAYS
// go to the project (the base is read-only here).
export const DEFAULT_BASE_DIR = ".ai/base/memory";
export const MEM_LAYERS = ["base", "projeto"]; // base's PRIORITY order; the project wins last
/** Reads `.ai/memory.config.json` (or `--base <dir>`); default `.ai/base/memory`. */
export function resolveBaseDir(root = REPO, override) {
  if (override) return path.resolve(root, override);
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, ".ai", "memory.config.json"), "utf8"));
    if (typeof cfg.base === "string" && cfg.base.trim()) return path.resolve(root, cfg.base);
  } catch (e) { /* no `.ai/memory.config.json` is NOT an error: the default right below answers. */ void e }
  return path.join(root, DEFAULT_BASE_DIR);
}
/**
 * Merges the layers. `projeto` beats `base` on the same `id` or the same `name`
 * (a fact that was promoted and came back edited in the project cannot appear twice).
 * Each entry gets `camada`; `errors` only reports a DECLARED base that is missing
 * (an optional base does not break the boot).
 */
export function mergeLayers({ baseDir, projFile = FILE, baseFile } = {}) {
  const layers = [
    { camada: "base", file: baseFile ?? path.join(baseDir ?? resolveBaseDir(), "operational-memory.jsonl"), required: !!baseDir },
    { camada: "projeto", file: projFile, required: false },
  ];
  const errors = [];
  const idx = new Map(); // key (id | name) -> position in `ordem`
  const ordem = [];
  // Collision keys: the `name` (when it exists) and the `id`. The `statement` does NOT enter:
  // two different facts can have the same text and are not the same fact.
  const chaves = (e) => (e.name ? [`name:${e.name}`, `id:${e.id}`] : [`id:${e.id}`]);
  for (const { camada, file, required } of layers) {
    if (!fs.existsSync(file)) {
      if (required) errors.push(`camada 'base' declarada e ausente: ${path.relative(REPO, file)}`);
      continue;
    }
    for (const e of readJsonl(file).entries) {
      if (!e || typeof e !== "object" || Array.isArray(e)) continue;
      const ks = chaves(e);
      const cur = ks.map((k) => idx.get(k)).find(Boolean)?.entry;
      // Priority: base < projeto (the MEM_LAYERS order is the increasing
      // priority; the project is read last). The loser does not enter.
      if (cur && MEM_LAYERS.indexOf(camada) < MEM_LAYERS.indexOf(cur.duracao)) continue;
      if (cur) {
        for (const k of chaves(cur)) idx.delete(k);
        ordem.splice(ordem.indexOf(cur), 1);
      }
      const item = { ...e, camada };
      const entry = { duracao: camada, ...item };
      for (const k of ks) idx.set(k, { entry });
      ordem.push(entry);
    }
  }
  return { entries: ordem, errors };
}
/** Encodes an id in the `mem-<slug>` format (the gate fails any other). */
export function slugId(id, prefix) {
  return `${prefix}-${String(id).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)}`;
}
/** The memory is federated: each fact keeps the id it had in the origin repo. */
export function sourceIdOf(e, prefix) {
  const raw = e.source_id ?? e.id;
  return /^[a-z]+-[a-z0-9-]+$/.test(String(raw)) ? String(raw) : slugId(raw, prefix);
}

/** Cuts the title at TITLE_MAX (adds `...` only when it cuts). */
function shortTitle(s) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > TITLE_MAX ? t.slice(0, TITLE_MAX - 1).trimEnd() + "…" : t;
}

/** Index line: `- [id] titulo curto  ·  <origem>`. Deterministic. */
function indexRow(e, title, source) {
  return `- [${e.id}] ${shortTitle(title)}${source ? `  ·  ${source}` : ""}`;
}

/** An entry's origin in the index: marks `base:` only; the project is the default. */
function origemDe(e) {
  return e.repo ?? e.source ?? (e.camada === "base" ? "base" : undefined);
}

/** Drops the `undefined` of an object (so the written JSON does not become noise). */
function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

/**
 * Reads the boot's token ceiling from `.ai/boot-budget.json` and returns how many INDEX
 * lines fit in it (minus the source file and the header). A missing boot-budget
 * does not block the generator: it falls back to DEFAULT and boot-budget-check judges the rest.
 */
export function readIndexBudget(root = REPO) {
  let budget = {};
  try { budget = JSON.parse(fs.readFileSync(path.join(root, ".ai", "boot-budget.json"), "utf8")); } catch (e) { /* no `.ai/boot-budget.json` is NOT an error: the default ceiling right below answers. */ void e }
  const teto = Number.isFinite(budget.teto_tokens) ? budget.teto_tokens : DEFAULT_BOOT_BUDGET;
  const outros = (budget.arquivos ?? []).filter((f) => f !== ".ai/memory/INDEX.md");
  return { teto, arquivos: outros, root, INDEX: ".ai/memory/INDEX.md" };
}

/**
 * Boot index cut. `file` (the federated file, whose size drives the
 * `cap`/`dropped` of the report) and `entries` (what enters the index) are separate
 * parameters so the test can choose `entries` without inflating `file`.
 * `cap === Infinity` keeps everything (the ceiling is the boot's, not the memory's).
 */
export function capIndexEntries({ arquivos = [], root = REPO, file = FILE, entries } = {}) {
  const teto = arguments[0]?.teto ?? readIndexBudget(root).teto;
  // TARS-MEM-2: without an explicit `entries` the index is the UNION of the layers (base+
  // project), with the project winning — never only the project file.
  const todas = entries ?? mergeLayers({ baseDir: arguments[0]?.baseDir, projFile: file }).entries;
  // Index order: segtools's durable ones first (home sets the tune), then the other
  // repos'. Within each group, the file order (which is by ts).
  const peso = (e) => (e.repo ? 4 : 0) + (String(e.durability) === "durable" ? 0 : 2);
  const ordenadas = todas.map((e, i) => ({ e, i })).sort((a, b) => peso(a.e) - peso(b.e) || a.i - b.i).map((x) => x.e);
  let outros = 0;
  for (const rel of arquivos.filter((f) => f !== ".ai/memory/INDEX.md")) {
    try { outros += Math.ceil(fs.readFileSync(path.join(root, rel), "utf8").length / 4); } catch (e) { /* a missing boot file is NOT an error: counts 0 tokens. */ void e }
  }
  // The boot does NOT load the store (669 KB): it loads the boot-budget files. That is
  // why the count subtracts only the OTHER boot files, the header and the report.
  const fixed = outros + COMPACT_TOKENS;
  const available = Number.isFinite(teto) ? Math.max(0, teto - fixed) : todas.length;
  // The budget is per REAL line (the rendered one is measured, not estimated). With
  // eligible entries the index NEVER comes out empty — the cut is the last resort.
  const cap = Number.isFinite(teto) ? (() => {
    let used = 0, n = 0;
    for (const e of ordenadas) {
      const w = Math.ceil((indexRow(e, e.statement, e.repo ?? e.source).length + 1) / 4);
      if (n > 0 && used + w > available) break;
      used += w; n++;
    }
    return n;
  })() : todas.length;
  return { entries: ordenadas.slice(0, cap), cap, total: todas.length, dropped: todas.length - cap, teto, available, orcamento: COMPACT_TOKENS };
}

/** Final index block: what stayed out of the boot (on-demand reading). */
function truncatedBlock(total, cap, entries) {
  const porOrigem = new Map();
  for (const e of entries.slice(cap)) {
    const o = e.repo ?? e.camada ?? "projeto"; // no `repo` = home fact (project layer)
    porOrigem.set(o, (porOrigem.get(o) ?? 0) + 1);
  }
  const detalhe = [...porOrigem].sort((a, b) => b[1] - a[1]).map(([o, n]) => `${o} ${n}`).join(", ");
  return `\n_Fora do boot: ${total - cap} de ${total} entradas (cap ${cap}). Leia sob demanda (${detalhe})._\n`;
}

/** One line per entry: `- [id] titulo curto  ·  <origem>`. Deterministic. */
export function renderIndex(memoryFile = FILE, opts = {}) {
  const budget = readIndexBudget();
  const { entries, cap, total, dropped, teto, available } = capIndexEntries({ ...budget, ...opts, file: memoryFile });
  const rows = entries.map((e) => indexRow(e, e.statement, origemDe(e)));
  const todas = mergeLayers({ baseDir: opts.baseDir, projFile: memoryFile }).entries;
  const tail = dropped > 0 ? truncatedBlock(total, cap, todas) : "";
  const cabec = Number.isFinite(teto) ? `Teto do boot: ${teto} tokens (${available} tok para o indice; ${cap} entradas).\n` : "";
  return `# Indice da memoria\n\nGerado por \`node tools/framework/ai-memory.mjs index\` — nao editar a mao.\n${cabec}\n${rows.length ? rows.join("\n") : "(vazio)"}\n${tail}`;
}

/** The ledger INDEX (outside the boot): `- [id] titulo curto`. */
export function renderLedgerIndex(ledgerFile = LEDGER_FILE) {
  const { entries } = readJsonl(ledgerFile);
  const rows = entries.filter((e) => e && typeof e === "object" && !Array.isArray(e)).map((e) => `- [${e.id}] ${shortTitle(e.title)}`);
  return `# Indice do ledger de incidentes\n\nGerado por \`node tools/framework/ai-memory.mjs index\` — nao editar a mao.\n\n${rows.length ? rows.join("\n") : "(vazio)"}\n`;
}

/**
 * TARS-MEM-3 (bug A4, 530455d8/3f5245fa): the generator NEVER overwrites an index
 * WITH content with a `(vazio)`. Real case: 314 lines lost when the source
 * was read empty (missing file/wrong path) and the `(vazio)` came in silently.
 * Here the loss fails LOUDLY naming the file and the count — the operator decides
 * (corrupted source? wrong path?) instead of losing the index. `force` only
 * when the intent is to empty it on purpose.
 */
export function assertNotClobberingEmpty(file, md, { force = false } = {}) {
  const linhas = (s) => s.split("\n").filter((l) => l.startsWith("- [")).length;
  const novo = linhas(md);
  const existentes = fs.existsSync(file) ? linhas(fs.readFileSync(file, "utf8")) : 0;
  if (!force && existentes > 0 && novo === 0) {
    throw new Error(`indice ${path.relative(REPO, file)}: recusaria apagar ${existentes} linha(s) por um indice (vazio) — a fonte (memoria/ledger) veio vazia ou ilegivel; use --force para esvaziar de proposito`);
  }
  return { existentes, novo };
}

/**
 * A-cap (finding 14/10): the guard above looks at the empty STORE, not the `cap`. When the
 * boot budget reaches 0 (`available === 0`), the cut returns `cap === 0` and the
 * index comes out `(vazio)` WITH the memory full — that is how segtools's `INDEX.md`
 * lost 264 entries and `memory.index.json` 3835 lines. Zero entries with a full store
 * is NEVER intent: it is a misconfigured budget. Fails LOUDLY naming the
 * count, the ceiling and the origin; the `cap` has a floor of 1 (the boot carries AT LEAST one
 * line: a memory that hides itself entirely is good for nothing).
 */
export function assertCapNotZero({ cap, total, teto, file = FILE } = {}) {
  if (total > 0 && cap === 0) {
    throw new Error(
      `indice ${path.relative(REPO, file)}: orcamento de boot zerou o indice — ${total} entrada(s) na memoria, teto ${Number.isFinite(teto) ? teto + " tokens" : "sem teto"}, cap 0. ` +
        `O boot nao pode carregar zero entradas com a memoria cheia (ajuste o teto do boot-budget.json ou a lista de arquivos do boot).`,
    );
  }
  return { cap, total };
}


/** Writes BOTH indexes + the full map (`.ai/memory/memory.index.json`). */
export function writeIndex(memoryFile = FILE, ledgerFile = LEDGER_FILE, opts = {}) {
  const count = (md) => md.split("\n").filter((l) => l.startsWith("- [")).length;
  const indexFile = opts.indexFile ?? INDEX_FILE;
  const ledgerIndexFile = opts.ledgerIndexFile ?? LEDGER_INDEX_FILE;
  const md = renderIndex(memoryFile, opts);
  const ledgerMd = renderLedgerIndex(ledgerFile);
  // A-cap: `cap === 0` with a full store is a misconfigured budget, never intent —
  // fails before writing (the clobber guard only catches the empty store).
  const corte = capIndexEntries({ ...readIndexBudget(), ...opts, file: memoryFile });
  assertCapNotZero({ ...corte, file: memoryFile });
  assertNotClobberingEmpty(indexFile, md, { force: opts.force });
  assertNotClobberingEmpty(ledgerIndexFile, ledgerMd, { force: opts.force });
  fs.writeFileSync(indexFile, md);
  fs.writeFileSync(ledgerIndexFile, ledgerMd);
  const { entries } = readJsonl(memoryFile);
  const all = entries.filter((e) => e && typeof e === "object" && !Array.isArray(e));
  fs.writeFileSync(INDEX_SOURCE_FILE, JSON.stringify(compact({
    generated_by: "node tools/framework/ai-memory.mjs index",
    total: all.length,
    boot_cap: count(md),
    entries: all.map((e) => compact({ source_id: e.id, id: e.id, camada: e.camada, repo: e.repo, source: e.source, scope: e.scope, statement: e.statement, ts: e.ts })),
  }), null, 2) + "\n");
  return { file: indexFile, lines: count(md), ledgerFile: ledgerIndexFile, ledgerLines: count(ledgerMd), sourceFile: INDEX_SOURCE_FILE };
}

/** Validates the whole file; returns { errors: string[], count } */
export function validateMemoryFile(file = FILE) {
  const errors = [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const exists = (rel) => fs.existsSync(path.join(REPO, rel));
  const ids = new Set();
  let prevTs = "";
  lines.forEach((l, i) => {
    let e;
    try {
      e = JSON.parse(l);
    } catch (err) {
      errors.push(`linha ${i + 1}: JSON invalido (${err.message})`);
      return;
    }
    // Valid JSON that is not an object (`123`, `null`, `[1]`): id/ts cannot be read afterwards.
    if (!e || typeof e !== "object" || Array.isArray(e)) {
      errors.push(`linha ${i + 1}: entrada nao e um objeto JSON`);
      return;
    }
    for (const m of validateMemoryEntry(e, { exists })) errors.push(`linha ${i + 1} (${e.id ?? "sem id"}): ${m}`);
    if (ids.has(e.id)) errors.push(`linha ${i + 1}: id duplicado '${e.id}'`);
    ids.add(e.id);
    if (typeof e.ts === "string" && prevTs && e.ts < prevTs) errors.push(`linha ${i + 1}: ts fora de ordem ('${e.ts}' < '${prevTs}')`);
    if (typeof e.ts === "string") prevTs = e.ts;
  });
  return { errors, count: lines.length };
}

// The origin repos use enums our reduced schema does not have: the federation
// translates in the entry (the origin value stays in the repo, not here).
export const DURABILITY_MAP = { durable: "durable", operational: "ephemeral", ephemeral: "ephemeral" };
export const CONFIDENCE_MAP = { high: "high", medium: "medium", low: "low" };

/** Normalizes for dedup: lowercase, no accent, collapsed spaces. */
function norm(s) {
  return String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * SOFON-MEM-1: merges the FEDERATED memory (the other 6 repos in `.cache/sofon-memory/`)
 * into segtools's canonical one. Only entries with `repo != segtools` come in (the ones from here
 * are already in the file). Dedup by id and by normalized statement/o_que. Each
 * entry keeps `source_id` (the id it had in the origin repo) and `repo`; the
 * `source_refs` starts pointing at the origin file, which is where the proof lives.
 * Returns { entradas, ledgers, idx, report } — it is pure until the final `writeIndex`.
 */
export function mergeFederated({ memoryFile = FILE, ledgerFile = LEDGER_FILE, indexFile = INDEX_FILE, ledgerIndexFile = LEDGER_INDEX_FILE, sourceFile = path.join(REPO, ".cache", "sofon-memory", "operational-memory.jsonl"), sourceLedger = path.join(REPO, ".cache", "sofon-memory", "incident-ledger.jsonl") } = {}) {
  // `.cache/` is disposable and does not go to git: the proof points at the
  // ORIGIN file, in the origin repo, in the `<repo>:<caminho>` format.
  const refDe = (repo, nome) => `${repo}:.ai/memory/${nome}`;
  const mem = readJsonl(memoryFile).entries.filter((e) => e && typeof e === "object" && !Array.isArray(e));
  const ids = new Set(mem.map((e) => e.id));
  const byStatement = new Set(mem.map((e) => norm(e.statement)));
  const report = { dup: 0, vazias: 0, byRepo: {} };
  const novas = [];
  for (const e of readJsonl(sourceFile).entries) {
    if (!e || typeof e !== "object" || Array.isArray(e) || e.repo === "segtools") continue;
    // farmega's two "ok" are test noise, not fact: the gate fails statement < 10.
    if (String(e.statement ?? "").trim().length < 10) { report.vazias++; continue; }
    const id = sourceIdOf({ ...e, repo: e.repo }, "mem");
    const dup = ids.has(id) || byStatement.has(norm(e.statement));
    const stat = (report.byRepo[e.repo] ??= { memory: 0, ledger: 0, dup: 0 });
    if (dup) { stat.dup++; report.dup++; continue; }
    const novo = compact({
      id, ts: e.ts, scope: e.scope, statement: e.statement,
      durability: DURABILITY_MAP[e.durability] ?? e.durability,
      source_refs: [refDe(e.repo, "operational-memory.jsonl")],
      confidence: CONFIDENCE_MAP[e.confidence] ?? "medium",
      validation_status: e.validation_status ?? (e.source ? "verified" : "observed"),
      source_id: e.id, repo: e.repo, source: e.source ?? e.x?.source ?? null,
    });
    const errs = validateMemoryEntry(novo);
    if (errs.length) throw new Error(`federada recusada (${e.repo}/${e.id}): ${errs.join("; ")}`);
    ids.add(id); byStatement.add(norm(e.statement));
    // The curated file keeps `ts` increasing (the gate fails out of order): stable insertion.
    let i = mem.length;
    while (i > 0 && String(mem[i - 1].ts ?? "") > String(e.ts ?? "")) i--;
    mem.splice(i, 0, novo);
    stat.memory++; novas.push(novo);
  }
  const led = readJsonl(ledgerFile).entries.filter((e) => e && typeof e === "object" && !Array.isArray(e));
  const ledIds = new Set(led.map((e) => e.id));
  const ledStatements = new Set(led.map((e) => norm(e.what)));
  const novosInc = [];
  for (const raw of readJsonl(sourceLedger).entries) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || raw.repo === "segtools") continue;
    const e = renameKeys(raw); // the source repo may not have migrated
    const id = /^inc-/.test(String(e.id)) ? sourceIdOf(e, "inc") : slugId(e.id, "inc");
    // 154 farmega.v2 records are EMPTY test events (blank title/o_que/causa)
    // — there is no fact to port, and the gate would refuse them for a short title.
    if (String(e.title ?? "").trim().length < 10 || String(e.what ?? "").trim().length < 10) { report.vazias++; continue; }
    const stat = (report.byRepo[e.repo] ??= { memory: 0, ledger: 0, dup: 0 });
    if (ledIds.has(id) || ledStatements.has(norm(e.what))) { stat.dup++; report.dup++; continue; }
    const novo = compact({
      id, date: e.date, title: e.title, what: e.what, cause: e.cause, fix: e.fix,
      recurrence: e.recurrence, source: [refDe(e.repo, "incident-ledger.jsonl")], tags: e.tags ?? [],
      source_id: e.id, repo: e.repo,
    });
    const errs = validateLedgerEntry(novo);
    if (errs.length) throw new Error(`incidente federado recusado (${e.repo}/${e.id}): ${errs.join("; ")}`);
    ledIds.add(id); ledStatements.add(norm(e.what));
    let i = led.length;
    while (i > 0 && String(led[i - 1].date ?? "") > String(e.date ?? "")) i--;
    led.splice(i, 0, novo);
    stat.ledger++; novosInc.push(novo);
  }
  const write = (file, linhas) => fs.writeFileSync(file, linhas.length ? linhas.map((e) => JSON.stringify(e)).join("\n") + "\n" : "");
  write(memoryFile, mem);
  write(ledgerFile, led);
  const idx = writeIndex(memoryFile, ledgerFile, { indexFile, ledgerIndexFile });
  return { entradas: novas.length, ledgers: novosInc.length, idx, report };
}

/**
 * Extracts the field list of the `## Campos` section's table from the README (one line per field, * in the form `| \`campo\` | ... |`). Only `## Campos` counts: the table is the canonical list,
 * and the other sections (`## Campos recusados`) talk about a field that is NOT the schema's.
 */
export function parseSchemaDoc(md) {
  const keys = [];
  let inSection = false;
  for (const line of md.split(/\r?\n/)) {
    if (/^##\s/.test(line)) {
      inSection = /^##\s+Campos\s*$/.test(line);
      continue;
    }
    if (!inSection) continue;
    const m = /^\|\s*`([a-z][a-z0-9_]*)`\s*\|/.exec(line);
    if (m) keys.push(m[1]);
  }
  return keys;
}

/** Compares the doc's list with SCHEMA_KEYS; empty = doc and gate agree. */
export function validateSchemaDoc(md) {
  const errs = [];
  const doc = parseSchemaDoc(md);
  if (doc.length === 0) return [".ai/memory/README.md: secao '## Campos' ausente ou sem tabela de campos"];
  for (const k of SCHEMA_KEYS) if (!doc.includes(k)) errs.push(`campo do gate fora do doc: '${k}'`);
  for (const k of doc) if (!SCHEMA_KEYS.includes(k)) errs.push(`campo documentado que o gate recusa: '${k}'`);
  return errs;
}

/** The same, reading the README from disk (what `--check` judges). */
export function validateSchemaDocFile(doc = SCHEMA_DOC) {
  if (!fs.existsSync(doc)) return [`doc do schema nao encontrado: ${path.relative(REPO, doc)}`];
  return validateSchemaDoc(fs.readFileSync(doc, "utf8"));
}

/** Reads the flag `--x valor` (or undefined). */
function flag(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

/** Boolean flag (presence): `--force` without a value counts as on. */
function boolFlag(name) {
  return process.argv.includes(name);
}

// Incident: dist/tars looks for `.ai/` in the `/` root. Under `bun build --compile` EVERY embedded
// module answers the SAME `import.meta.url` as the entrypoint, so the guard below became
// true when `tars.mjs` merely IMPORTED this module — the main ran reading `FILE`
// (the `.ai/` next to the module, which in the binary becomes `/$bunfs/root` -> `/` root) and
// `sync --check` died with ENOENT. `TARS_AS_MODULE` (set by `tars.mjs`, same pattern
// as the owner modules) turns off the auto-run when we are a library.
const isMain = !process.env.TARS_AS_MODULE && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && process.argv.includes("--check")) {
  const file = flag("--file");
  const { errors, count } = validateMemoryFile(file);
  const all = [...errors, ...validateSchemaDocFile()];
  if (all.length) {
    console.error("ai-memory: memoria operacional invalida (.ai/memory/operational-memory.jsonl):");
    for (const e of all) console.error("  " + e);
    process.exit(1);
  }
  console.log(`ai-memory ok (${count} entradas; ${SCHEMA_KEYS.length} campos no doc e no gate)`);
} else if (isMain && process.argv[2] === "doctor" || (isMain && process.argv.includes("--doctor"))) {
  const { errors, avisos, counts, classes } = doctor(flag("--file") ? [{ file: flag("--file"), kind: flag("--kind") ?? "memory" }] : undefined);
  const resumo = Object.entries(counts).map(([f, n]) => `${f}:${n}`).join(", ");
  for (const a of avisos ?? []) console.error(`ai-memory doctor: AVISO — ${a}`);
  for (const c of classes ?? []) {
    console.log(`classe ${c.class ?? "(sem classe)"}: ${c.ocorrencias} ocorrencia(s)` + (c.destination ? ` -> ${c.destination}` : ""));
  }
  if (errors.length) {
    console.error(`ai-memory doctor: ${errors.length} problema(s) (${resumo}):`);
    for (const e of errors) console.error("  " + e);
    process.exit(1);
  }
  console.log(`ai-memory doctor ok (${resumo})`);
} else if (isMain && process.argv[2] === "add") {
  const file = flag("--file") ?? FILE;
  const kind = flag("--kind") ?? (file.endsWith("incident-ledger.jsonl") ? "ledger" : "memory");
  try {
    const { id, count } = addEntry(flag("--json"), { file, kind });
    const idx = writeIndex();
    console.log(`ai-memory add ok (${path.relative(REPO, file)}; ${count} entradas; identidade ${id.slice(0, 12)}; indice ${idx.lines} + ledger ${idx.ledgerLines} itens)`);
  } catch (err) {
    console.error("ai-memory add: " + err.message);
    process.exit(1);
  }
} else if (isMain && process.argv[2] === "index") {
  // TARS-MEM-2: `--base <dir>` points the base layer (configuration, default is
  // `.ai/base/memory`). The index write stays only in the repo.
  const idx = writeIndex(FILE, LEDGER_FILE, { baseDir: resolveBaseDir(REPO, flag("--base")), force: boolFlag("--force") });
  console.log(`ai-memory index ok (${path.relative(REPO, idx.file)}; ${idx.lines} no boot; ${path.relative(REPO, idx.ledgerFile)}; ${idx.ledgerLines} itens; mapa ${path.relative(REPO, idx.sourceFile)})`);
} else if (isMain && process.argv[2] === "merge") {
  // SOFON-MEM-1: merges the federated memory (other repos) into segtools's canonical one.
  const { entradas, ledgers, idx, report } = mergeFederated({
    memoryFile: flag("--file") ?? FILE,
    ledgerFile: flag("--ledger") ?? LEDGER_FILE,
  });
  for (const [repo, n] of Object.entries(report.byRepo)) console.log(`${repo}: +${n.memory} fatos, +${n.ledger} incidentes (dup ${n.dup})`);
  console.log(`ai-memory merge ok (+${entradas} fatos, +${ledgers} incidentes; ${report.dup} duplicatas, ${report.vazias} vazias descartadas; indice ${idx.lines} no boot)`);
}

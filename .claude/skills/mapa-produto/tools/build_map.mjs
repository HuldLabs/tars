// Builds a product map from docs/mapa/dados/*.toml (the versioned source of truth) and, when declared, the market pains file.
//
// One source, many views, no hand-kept copy (owner, 21/10: KISS, SSOT, no drift, link everything):
//   dados/*.toml (+ the pains file and checks/ when mapa.toml declares them)
//       → docs/mapa-funcionalidades.html  (the site: matrix, pains, prose pages)
//       → docs/FUNCIONALIDADES.md         (text index)
//       → docs/pitch/benchmarks-e-dores.md (proofs, pitch lines, pain → rival → proof, rival facts)
//       → .cache/mapa.sqlite                 (derived, outside git, for ad-hoc SQL)
// Every id and relation is validated before anything is written; a broken map fails loud. `--check` fails when a committed
// output is not exactly what the data generates (the anti-drift gate).
//
// Product-specific values (name, pains file, checks, date) live in docs/mapa/dados/mapa.toml; nothing here names a product.
// Node only, stdlib only (the Tars gate `no-foreign-runtime` bars other runtimes in a copied skill). Run from the consumer's repo root:
//   node .ai/skills/mapa-produto/tools/build_map.mjs [--check]
// The TOML subset parser and the Markdown subset renderer live in this file (no dependency to install); the Markdown subset is
// the one the map texts use: headings, paragraphs, lists, tables, **strong**, *em*, `code`, <autolinks> and raw inline tags.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // the skill: generator and page template
const REPO = process.cwd(); // the consumer repo (run from its root)
const DATA = path.join(REPO, "docs", "mapa", "dados");

// ---------- small helpers that keep the Python-era output byte for byte

/** FAIL-LOUD: a broken map is never published. */
function fail(message) {
  process.stderr.write(`FAIL mapa: ${message}\n`);
  process.exit(1);
}

const cpLen = (text) => Array.from(text).length;
const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const lower = (text) => text.toLowerCase();
const strip = (text) => text.trim();
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n?/g, "\n");
const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();
const relative = (file) => path.relative(REPO, file).split(path.sep).join("/");
/** Truthiness of the original generator: empty list, empty object, "", 0, null and undefined are false. */
const truthy = (value) => Array.isArray(value) ? value.length > 0 : value && typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Python's str.splitlines(). */
const splitlines = (text) => {
  const parts = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
  if (parts.length && parts[parts.length - 1] === "") parts.pop();
  return parts;
};
/** `{k: v}` that keeps the insertion order whatever the keys look like (JS objects reorder integer-like keys). */
const entries = (object) => (object instanceof Map ? [...object.entries()] : Object.entries(object));

/** json.dumps(..., ensure_ascii=False) of Python: `, ` and `: ` separators. */
function pyJson(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") {
    return '"' + value.replace(/["\\\u0000-\u001f]/g, (c) => ({ '"': '\\"', "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t", "\b": "\\b", "\f": "\\f" }[c]
      ?? "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))) + '"';
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return "[" + value.map(pyJson).join(", ") + "]";
  return "{" + entries(value).map(([k, v]) => `${pyJson(String(k))}: ${pyJson(v)}`).join(", ") + "}";
}

// ---------- TOML subset parser (tables, arrays of tables, dotted keys, strings, numbers, booleans, arrays, inline tables)

function parseToml(src, where) {
  src = src.replace(/\r\n?/g, "\n");
  let i = 0;
  const n = src.length;
  const err = (msg) => {
    const line = src.slice(0, i).split("\n").length;
    throw new Error(`TOML inválido em ${where}, linha ${line}: ${msg}`);
  };
  const skipInline = () => { while (i < n && (src[i] === " " || src[i] === "\t")) i++; };
  const skipComment = () => { if (src[i] === "#") while (i < n && src[i] !== "\n") i++; };
  const skipAll = () => {
    for (;;) {
      skipInline(); skipComment();
      if (i < n && src[i] === "\n") i++; else break;
    }
  };
  const ESCAPES = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", '"': '"', "\\": "\\" };
  function basicString(multi) {
    let out = "";
    for (;;) {
      if (i >= n) err("string sem fim");
      const c = src[i];
      if (multi ? src.startsWith('"""', i) : c === '"') {
        if (multi) {
          let extra = 0; // up to two extra quotes may precede the closing delimiter
          while (src[i + 3 + extra] === '"' && extra < 2) extra++;
          out += '"'.repeat(extra); i += 3 + extra;
        } else i++;
        return out;
      }
      if (!multi && c === "\n") err("quebra de linha em string simples");
      if (c === "\\") {
        const next = src[i + 1];
        if (next === "u" || next === "U") {
          const len = next === "u" ? 4 : 8;
          out += String.fromCodePoint(parseInt(src.slice(i + 2, i + 2 + len), 16)); i += 2 + len;
        } else if (multi && /[ \t\n]/.test(next)) {
          i++; while (i < n && /[ \t\n]/.test(src[i])) i++; // line-ending backslash trims the whitespace that follows
        } else if (next in ESCAPES) { out += ESCAPES[next]; i += 2; } else err(`escape inválido \\${next}`);
      } else { out += c; i++; }
    }
  }
  function literalString(multi) {
    const end = multi ? "'''" : "'";
    const stop = src.indexOf(end, i);
    if (stop < 0) err("string literal sem fim");
    const out = src.slice(i, stop); i = stop + end.length;
    return out;
  }
  function stringValue() {
    const q = src[i];
    const multi = src.startsWith(q.repeat(3), i);
    i += multi ? 3 : 1;
    if (multi && src[i] === "\n") i++; // the first newline of a multi-line string is trimmed
    return q === '"' ? basicString(multi) : literalString(multi);
  }
  function parseKey() {
    const parts = [];
    for (;;) {
      skipInline();
      if (src[i] === '"' || src[i] === "'") {
        const q = src[i]; i++;
        parts.push(q === '"' ? basicString(false) : literalString(false));
      } else {
        const m = /^[A-Za-z0-9_-]+/.exec(src.slice(i, i + 200));
        if (!m) err("chave inválida");
        parts.push(m[0]); i += m[0].length;
      }
      skipInline();
      if (src[i] === ".") i++; else return parts;
    }
  }
  function parseValue() {
    const c = src[i];
    if (c === '"' || c === "'") return stringValue();
    if (c === "[") {
      i++;
      const out = [];
      for (;;) {
        skipAll();
        if (src[i] === "]") { i++; return out; }
        out.push(parseValue());
        skipAll();
        if (src[i] === ",") i++; else if (src[i] !== "]") err("esperava , ou ] no array");
      }
    }
    if (c === "{") {
      i++;
      const out = {};
      skipInline();
      if (src[i] === "}") { i++; return out; }
      for (;;) {
        const key = parseKey();
        skipInline();
        if (src[i] !== "=") err("esperava = na tabela inline");
        i++; skipInline();
        setPath(out, key, parseValue());
        skipInline();
        if (src[i] === ",") { i++; skipInline(); } else if (src[i] === "}") { i++; return out; } else err("esperava , ou } na tabela inline");
      }
    }
    if (src.startsWith("true", i)) { i += 4; return true; }
    if (src.startsWith("false", i)) { i += 5; return false; }
    const m = /^[+-]?(?:inf|nan|0x[0-9A-Fa-f_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)/.exec(src.slice(i, i + 64));
    if (!m) err("valor inválido");
    i += m[0].length;
    const raw = m[0].replace(/_/g, "");
    if (/inf/.test(raw)) return raw[0] === "-" ? -Infinity : Infinity;
    if (/nan/.test(raw)) return NaN;
    return /^[+-]?0[xob]/.test(raw) ? Number(raw.replace(/^\+/, "")) : Number(raw);
  }
  function setPath(table, keys, value) {
    let cur = table;
    for (const key of keys.slice(0, -1)) {
      if (!(key in cur)) cur[key] = {};
      cur = Array.isArray(cur[key]) ? cur[key][cur[key].length - 1] : cur[key];
    }
    const last = keys[keys.length - 1];
    if (last in cur) err(`chave repetida ${last}`);
    cur[last] = value;
  }
  function descend(keys, asArray) {
    let cur = root;
    keys.forEach((key, index) => {
      const isLast = index === keys.length - 1;
      if (isLast && asArray) {
        if (!(key in cur)) cur[key] = [];
        const fresh = {}; cur[key].push(fresh); cur = fresh;
      } else {
        if (!(key in cur)) cur[key] = {};
        cur = Array.isArray(cur[key]) ? cur[key][cur[key].length - 1] : cur[key];
      }
    });
    return cur;
  }
  const root = {};
  let current = root;
  for (;;) {
    skipAll();
    if (i >= n) break;
    if (src[i] === "[") {
      const isArray = src[i + 1] === "[";
      i += isArray ? 2 : 1;
      const keys = parseKey();
      skipInline();
      if (!src.startsWith(isArray ? "]]" : "]", i)) err("cabeçalho de tabela sem fechar");
      i += isArray ? 2 : 1;
      current = descend(keys, isArray);
    } else {
      const keys = parseKey();
      skipInline();
      if (src[i] !== "=") err("esperava =");
      i++; skipInline();
      setPath(current, keys, parseValue());
    }
    skipInline(); skipComment();
    if (i < n && src[i] !== "\n") err("lixo depois do valor");
  }
  return root;
}

// ---------- Markdown subset renderer (what the map texts use; same output as Python-Markdown tables + sane_lists for it)

const HEADING = /(?:^|\n)(#{1,6})((?:\\.|[^\\])*?)#*(?:\n|$)/;
const UL_ITEM = /^[ ]{0,3}[*+-][ ]+(.*)/;
const OL_ITEM = /^[ ]{0,3}(\d+)\.[ ]+(.*)/;

function renderInline(text) {
  const stash = [];
  const keep = (html) => { stash.push(html); return `\u0002${stash.length - 1}\u0003`; };
  text = text.replace(/(?<!\\)(`+)(.+?)(?<!`)\1(?!`)/gs, (_m, _t, code) => keep(`<code>${code.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code>`));
  text = text.replace(/\\([\\`*_{}[\]()>#+\-.!])/g, (_m, c) => keep(c));
  text = text.replace(/<((?:[Ff]|[Hh][Tt])[Tt][Pp][Ss]?:\/\/[^<>]*)>/g, (_m, url) => keep(`<a href="${url}">${url}</a>`));
  text = text.replace(/<(\/?[a-zA-Z][^<>@ ]*(?: [^<>]*)?|!--(?:(?!<!--|-->).)*--)>/gs, (m) => keep(m));
  text = text.replace(/&(?!#?\w+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  text = text.replace(/(\*\*)(?!\s)(.+?)(?<!\s)\1/gs, "<strong>$2</strong>");
  text = text.replace(/(\*)(?![\s*])([^*]+?)(?<![\s*])\1/g, "<em>$2</em>");
  text = text.replace(/(?<!\w)(_)(?![_\s])(.+?)(?<![_\s])\1(?!\w)/gs, "<em>$2</em>");
  for (let guard = 0; /\u0002\d+\u0003/.test(text) && guard < 8; guard++) text = text.replace(/\u0002(\d+)\u0003/g, (_m, k) => stash[Number(k)]);
  return text;
}

function splitRow(row) {
  row = row.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) row = row.slice(0, -1);
  const cells = []; let cell = ""; let tick = 0;
  for (let k = 0; k < row.length; k++) {
    const c = row[k];
    if (c === "`") { let run = 1; while (row[k + 1] === "`") { run++; k++; } cell += "`".repeat(run); tick = tick === run ? 0 : tick || run; continue; }
    if (c === "\\" && row[k + 1] === "|") { cell += "|"; k++; continue; }
    if (c === "|" && !tick) { cells.push(cell.trim()); cell = ""; continue; }
    cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

function isTable(block) {
  const rows = block.split("\n");
  return rows.length > 1 && rows[0].includes("|") && rows[1].includes("|") && rows[1].includes("-") && /^[|:\- ]+$/.test(rows[1]) && /^\s*[|:-]/.test(rows[1]);
}

function renderTable(block) {
  const rows = block.split("\n");
  const head = splitRow(rows[0]);
  const body = rows.slice(2);
  const cellsOf = (row) => head.map((_h, k) => splitRow(row)[k] ?? "");
  return ["<table>", "<thead>", "<tr>", ...head.map((c) => `<th>${renderInline(c)}</th>`), "</tr>", "</thead>", "<tbody>",
    ...body.flatMap((row) => ["<tr>", ...cellsOf(row).map((c) => `<td>${renderInline(c)}</td>`), "</tr>"]), "</tbody>", "</table>"].join("\n");
}

function renderList(block) {
  const ordered = OL_ITEM.test(block.split("\n")[0]);
  const marker = ordered ? OL_ITEM : UL_ITEM;
  const items = [];
  let start = 1;
  for (const line of block.split("\n")) {
    const m = marker.exec(line);
    if (m) {
      if (ordered && !items.length) start = Number(m[1]);
      items.push(ordered ? m[2] : m[1]);
    } else if (/^[ ]{4,7}(?:\d+\.|[*+-])[ ]+/.test(line)) {
      throw new Error("lista aninhada não suportada pelo renderizador Markdown do mapa: " + line);
    } else items[items.length - 1] += "\n" + line;
  }
  const tag = ordered ? "ol" : "ul";
  return [`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ""}>`, ...items.map((item) => `<li>${renderInline(item.replace(/^\s+/, ""))}</li>`), `</${tag}>`].join("\n");
}

function renderBlocks(blocks, out) {
  while (blocks.length) {
    const block = blocks.shift();
    if (!block.trim()) continue;
    if (isTable(block)) { out.push(renderTable(block)); continue; }
    const heading = HEADING.exec(block);
    if (heading) {
      const before = block.slice(0, heading.index);
      const after = block.slice(heading.index + heading[0].length);
      if (before.trim()) renderBlocks([before], out);
      out.push(`<h${heading[1].length}>${renderInline(heading[2].trim())}</h${heading[1].length}>`);
      if (after) blocks.unshift(after);
      continue;
    }
    if (/^[ ]{4,}\S/.test(block)) throw new Error("bloco de código indentado não suportado pelo renderizador Markdown do mapa");
    if (OL_ITEM.test(block.split("\n")[0]) || UL_ITEM.test(block.split("\n")[0])) { out.push(renderList(block)); continue; }
    out.push(`<p>${renderInline(block.replace(/^\s+/, ""))}</p>`);
  }
}

function renderMarkdown(text) {
  const source = text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/(?<=\n) +\n/g, "\n") + "\n\n";
  const out = [];
  renderBlocks(source.split("\n\n"), out);
  return out.join("\n");
}

// ---------- config and constants

if (!isFile(path.join(DATA, "mapa.toml"))) fail(`${path.join(DATA, "mapa.toml")} não existe (rode da raiz do repo consumidor; skill mapa-produto)`);
const loadToml = (name) => parseToml(readText(path.join(DATA, name)), name);
const CONFIG = loadToml("mapa.toml");
const PRODUCT = CONFIG.produto; // the name the pages use for our side ("Kerr", "SELD", ...)
const PAINS_FILE = CONFIG.dores ?? ""; // optional market pains file (JSONL, one report per line)
const HAS_CHECKS = truthy(CONFIG.checks ?? false); // optional checks catalogue (docs/port/port.tsv + checks/)
const OWN_ORIGIN = CONFIG.checks_origem_propria ?? ""; // origin_tool value of our own checks
const INDEX_FILE = "docs/FUNCIONALIDADES.md";
const PROOFS_FILE = "docs/pitch/benchmarks-e-dores.md";
const PAGE_FILE = "docs/mapa-funcionalidades.html";

const CELL_CODES = new Set(["y", "p", "n", "q", "-"]);
const STAGE_CODES = new Set(["med", "poc", "des", "pend", "prop", "drop"]);
const PROOF_STATUSES = new Set(["medido", "parcial", "projecao", "pendente"]);
// LAB × LIVE (cláusula pétrea): where a proof was measured; the strongest one names the feature's "proved" stage
const PROOF_ENVIRONMENTS = ["LIVE", "LAB sobre LIVE", "LAB"];
const FACT_CONFIDENCES = new Set(["confirmado", "relato"]);
const FACT_KINDS = new Set(["lacuna", "tem", "vence"]);

// Roadmap stage of our side. Nothing is a shipped product yet: "proved" means measured in a PoC.
const STAGE = { med: ["Provado em LAB", "s-med"], poc: ["Em andamento", "s-poc"], des: ["Planejado", "s-des"],
  pend: ["Planejado", "s-des"], prop: ["Ideia", "s-prop"], drop: ["Descartado", "s-drop"] };
const STAGE_ORDER = [["Provado em LIVE", "s-med-live"], ["Provado em LAB", "s-med"], ["Em andamento", "s-poc"], ["Planejado", "s-des"],
  ["Ideia", "s-prop"], ["Descartado", "s-drop"]];
// "n" = a gap (it would make sense and is missing) · "-" = not this product's job (never a gap), owner 21/10
const CELL = { y: ["tem", "Tem"], p: ["parc", "Parcial"], n: ["nao", "Não tem"], q: ["conf", "A conferir"], "-": ["na", "Não se aplica"] };

// ---------- the check catalogue

/** The pt-BR names of a family's checks (`checks/<area>/<family>.pt-BR.text.kerr`, `<leaf>: {name: …}`); {} when absent. */
function textsOf(area, family) {
  const file = path.join(REPO, "checks", area, `${family}.pt-BR.text.kerr`);
  const names = {};
  let leaf = null;
  for (const line of isFile(file) ? splitlines(readText(file)) : []) {
    if (line && !/^[ $#]/.test(line) && line.endsWith(":")) leaf = line.slice(0, -1);
    else if (leaf && line.trim().startsWith("name:")) names[leaf] = line.split(":").slice(1).join(":").trim().replace(/^"+|"+$/g, "");
  }
  return names;
}

/** Whether one check of a round matched the tool: the item says it (`equal`), or, in the audit rounds (r29, Lighthouse), every page
 * matched (`same` of `pages`), none was left unmeasured and no difference was listed. */
function itemEqual(item) {
  if ("equal" in item) return truthy(item.equal);
  return item.same === item.pages && (item.not_measured ?? 0) === 0 && !truthy(item.differences);
}

/** The last LAB result of every check across the rounds (`poc/enginepilot/rounds/r<N>-<area>.json`). */
function calibration() {
  const result = new Map();
  const dir = path.join(REPO, "poc", "enginepilot", "rounds");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /^r.*-.*\.json$/.test(name)) : [];
  names.sort((a, b) => Number(/^r(\d+)/.exec(a)[1]) - Number(/^r(\d+)/.exec(b)[1]));
  for (const name of names) {
    const file = path.join(dir, name);
    const report = JSON.parse(readText(file));
    for (const item of report.checks) {
      if (item.check.split(".")[0] === report.area) {
        result.set(item.check, { round: report.round, equal: itemEqual(item), file: relative(file), where: report.where });
      }
    }
  }
  return result;
}

/** The check catalogue: one row per check of the port register (docs/port/port.tsv, SSOT of the port state). Our
 * stage is derived: calibrated 100% against the tool = proved in LAB; a document in checks/ = in progress; else an idea. */
function loadChecks(columnIds, kerrColumns) {
  const rounds = calibration();
  const rows = splitlines(readText(path.join(REPO, "docs", "port", "port.tsv")));
  const header = rows[0].split("\t");
  const checks = [];
  for (const line of rows.slice(1)) {
    const cells = line.split("\t");
    const row = {};
    header.forEach((name, k) => { if (k < cells.length) row[name] = cells[k]; });
    const leaf = row.id.split(".").slice(2).join(".");
    const document = path.join(REPO, "checks", row.area, `${row.family}.${leaf}.check.kerr`);
    const calibrated = rounds.get(row.id);
    const stage = calibrated && calibrated.equal ? "med" : isFile(document) ? "poc" : "prop";
    const kerrCode = { med: "y", poc: "p", prop: "n" }[stage];
    const coverage = {};
    for (const c of columnIds) coverage[c] = kerrColumns.has(c) ? kerrCode : c === row.origin_tool ? "y" : "q";
    checks.push({ id: row.id, area: row.area, origin_tool: row.origin_tool, rotulo_sf: row.rotulo, tipo: row.tipo,
      estagio: stage, cobertura: coverage, nome: textsOf(row.area, row.family)[leaf] ?? row.rotulo,
      arquivo: isFile(document) ? relative(document) : "docs/port/port.tsv", calibracao: calibrated ?? null });
  }
  return checks;
}

// ---------- load and validate

/** Reads every data file and checks ids, codes and relations; returns the raw records. */
function loadMap() {
  const data = {
    columns: loadToml("colunas.toml").coluna,
    group_order: loadToml("grupos.toml").ordem,
    features: loadToml("funcionalidades.toml").funcionalidade,
    phrases: loadToml("frases.toml").frase,
    proofs: loadToml("provas.toml").prova,
    facts: loadToml("fatos.toml").fato,
    texts: loadToml("textos.toml"),
    out_of_scope: PAINS_FILE ? new Map(loadToml("dores-fora-do-escopo.toml").fora_do_escopo.map((item) => [item.dor, item.motivo])) : new Map(),
    pages: loadToml("paginas.toml").pagina,
    products: loadToml("produtos.toml").produto,
    areas: HAS_CHECKS ? loadToml("areas-de-checks.toml").area : [],
    references: loadToml("referencias.toml").referencia,
    checks: [],
    pain_records: PAINS_FILE ? splitlines(readText(path.join(REPO, PAINS_FILE))).filter((line) => line.trim()).map((line) => JSON.parse(line)) : [],
  };
  const painIds = new Set(data.pain_records.map((record) => record.dor_id));
  const columnIds = data.columns.map((column) => column.id);
  data.checks = HAS_CHECKS ? loadChecks(columnIds, new Set(data.columns.filter((column) => column.proprio).map((column) => column.id))) : [];

  const uniqueIds = (kind, records) => {
    const ids = records.map((record) => record.id);
    const repeated = [...new Set(ids.filter((id) => ids.filter((other) => other === id).length > 1))].sort();
    if (repeated.length) fail(`${kind} com id repetido: ${pyList(repeated)}`);
    return new Set(ids);
  };
  uniqueIds("coluna", data.columns);
  const featureIds = uniqueIds("funcionalidade", data.features);
  const proofIds = uniqueIds("prova", data.proofs);
  uniqueIds("frase", data.phrases);
  uniqueIds("fato", data.facts);
  const known = (where, kind, wanted, valid) => {
    for (const item of wanted) if (!valid.has(item)) fail(`${where}: ${kind} ${pyRepr(item)} não existe`);
  };

  for (const feature of data.features) {
    const where = `funcionalidade ${feature.id}`;
    if (!data.group_order.includes(feature.grupo)) fail(`${where}: grupo ${pyRepr(feature.grupo)} não está em grupos.toml`);
    if (!STAGE_CODES.has(feature.estagio)) fail(`${where}: estágio ${pyRepr(feature.estagio)} inválido`);
    const covered = Object.keys(feature.cobertura);
    if (covered.length !== new Set(columnIds).size || !covered.every((c) => columnIds.includes(c))) fail(`${where}: cobertura precisa de exatamente as colunas ${pyList(columnIds)}`);
    for (const [columnId, code] of entries(feature.cobertura)) if (!CELL_CODES.has(code)) fail(`${where}: célula ${columnId}=${pyRepr(code)} inválida`);
    known(where, "dor", feature.dores ?? [], painIds);
  }
  for (const phrase of data.phrases) {
    known(`frase ${phrase.id}`, "funcionalidade", phrase.funcionalidades, featureIds);
    known(`frase ${phrase.id}`, "prova", phrase.provas ?? [], proofIds);
  }
  for (const proof of data.proofs) {
    if (!PROOF_STATUSES.has(proof.status)) fail(`prova ${proof.id}: status ${pyRepr(proof.status)} inválido`);
    if (!PROOF_ENVIRONMENTS.includes(proof.ambiente)) fail(`prova ${proof.id}: ambiente ${pyRepr(proof.ambiente)} precisa ser um de ${pyList(PROOF_ENVIRONMENTS)}`);
    known(`prova ${proof.id}`, "funcionalidade", proof.funcionalidades, featureIds);
  }
  for (const fact of data.facts) {
    const where = `fato ${fact.id}`;
    if (!FACT_CONFIDENCES.has(fact.confianca) || !FACT_KINDS.has(fact.tipo)) fail(`${where}: confiança ou tipo inválido`);
    if (!columnIds.includes(fact.concorrente)) fail(`${where}: concorrente ${pyRepr(fact.concorrente)} não é coluna`);
    known(where, "funcionalidade", fact.funcionalidades ?? [], featureIds);
    known(where, "dor", fact.dores ?? [], painIds);
  }
  known("dores-fora-do-escopo", "dor", [...data.out_of_scope.keys()], painIds);
  uniqueIds("produto", data.products);
  const referenceIds = uniqueIds("referencia", data.references);
  const areaIds = uniqueIds("area de check", data.areas);
  uniqueIds("check", data.checks);
  known("areas-de-checks", "funcionalidade", data.areas.map((a) => a.funcionalidade), featureIds);
  for (const feature of data.features) known(`funcionalidade ${feature.id}`, "referência", feature.referencias ?? [], referenceIds);
  for (const check of data.checks) {
    const where = `check ${check.id} (${check.arquivo})`;
    if (!areaIds.has(check.area)) fail(`${where}: área ${pyRepr(check.area)} não existe em areas-de-checks.toml`);
    if (!STAGE_CODES.has(check.estagio)) fail(`${where}: estágio ${pyRepr(check.estagio)} inválido`);
    const covered = Object.keys(check.cobertura);
    if (covered.length !== new Set(columnIds).size || !covered.every((c) => columnIds.includes(c)) || Object.values(check.cobertura).some((code) => !CELL_CODES.has(code))) {
      fail(`${where}: cobertura precisa das colunas ${pyList(columnIds)} com códigos válidos`);
    }
    if (areaIds.has(check.area) && !("funcionalidade" in check)) check.funcionalidade = data.areas.find((a) => a.id === check.area).funcionalidade;
    known(where, "funcionalidade", [check.funcionalidade], featureIds);
    known(where, "referência", check.referencias ?? [], referenceIds);
  }
  const productColumns = data.products.filter((p) => truthy(p.coluna)).map((p) => p.coluna);
  known("produtos", "coluna", productColumns, new Set(columnIds));
  const scopes = new Set(["comum", ...data.products.filter((p) => truthy(p.escopo)).map((p) => p.escopo)]);
  for (const feature of data.features) {
    if (!scopes.has(feature.escopo)) fail(`funcionalidade ${feature.id}: escopo ${pyRepr(feature.escopo)} não é 'comum' nem o escopo de um produto (${pyList([...scopes].sort())})`);
  }
  for (const column of data.columns) {
    if (column.proprio && !productColumns.includes(column.id)) fail(`a coluna própria ${pyRepr(column.id)} (${column.nome}) não tem produto em produtos.toml`);
  }
  for (const key of ["regra", "condicoes", "tese"]) if (!(key in data.texts)) fail(`textos.toml: falta ${pyRepr(key)}`);
  const generated = new Set([INDEX_FILE, PROOFS_FILE]);
  for (const page of data.pages) {
    if (!generated.has(page.arquivo) && !isFile(path.join(REPO, page.arquivo))) fail(`página ${page.id}: arquivo ${page.arquivo} não existe`);
  }
  return data;
}

/** repr, as the original generator printed it, of a str / list of str, only for the error messages. */
const pyRepr = (value) => (typeof value === "string" ? "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'" : String(value));
const pyList = (items) => "[" + items.map(pyRepr).join(", ") + "]";

const MAP = loadMap();

/** Cross-record rules (owner, 21/10: a new fact must update every view it touches). Contradictions fail loud; situations that
 * may be legitimate come back as warnings, printed on every run and shown on the page, until someone reviews them and records
 * the decision in the record's `revisado` field ("<date>: <reason>"). */
function checkConsistency(data) {
  const proofsOf = new Map();
  for (const proof of data.proofs) for (const featureId of proof.funcionalidades) {
    if (!proofsOf.has(featureId)) proofsOf.set(featureId, []);
    proofsOf.get(featureId).push(proof);
  }
  const feature = Object.fromEntries(data.features.map((f) => [f.id, f]));
  const rivals = data.columns.filter((c) => !c.proprio).map((c) => c.id);
  const kerrColumns = data.columns.filter((c) => c.proprio).map((c) => c.id);
  const warnings = [], errors = [];
  for (const f of data.features) {
    const measured = (proofsOf.get(f.id) ?? []).filter((p) => ["medido", "parcial"].includes(p.status));
    if (f.estagio === "med" && !measured.length) errors.push(`funcionalidade ${f.id} está como 'provado em PoC' sem nenhuma prova medida ligada (provas.toml)`);
    const kerrGaps = kerrColumns.filter((c) => f.cobertura[c] === "n");
    if (kerrGaps.length && !truthy(f.lacuna)) {
      errors.push(`funcionalidade ${f.id} marca 'Não' (lacuna) em ${pyList(kerrGaps)}: use '-' se não faz sentido nesse módulo, ou explique a lacuna no campo lacuna`);
    }
    if (f.diferencial && rivals.some((r) => f.cobertura[r] === "y")) errors.push(`funcionalidade ${f.id} tem estrela de diferencial, mas um concorrente aparece como 'tem'`);
    if (measured.length && ["prop", "des", "pend"].includes(f.estagio) && !truthy(f.revisado)) {
      warnings.push(`funcionalidade ${f.id} (${STAGE[f.estagio][0]}) já tem prova medida: ${measured.map((p) => p.id).join(", ")} — subir o estágio?`);
    }
  }
  for (const fact of data.facts) for (const featureId of fact.funcionalidades ?? []) {
    const code = feature[featureId].cobertura[fact.concorrente];
    if (fact.tipo === "lacuna" && code === "y") errors.push(`fato ${fact.id} diz que é lacuna do concorrente, mas ${featureId} marca ${fact.concorrente} = tem`);
    if (["tem", "vence"].includes(fact.tipo) && code === "n") errors.push(`fato ${fact.id} diz que o concorrente tem/vence, mas ${featureId} marca ${fact.concorrente} = não`);
  }
  for (const phrase of data.phrases) {
    const stages = new Set(phrase.funcionalidades.map((fid) => feature[fid].estagio));
    if (stages.size === 1 && stages.has("med") && !phrase.quando.startsWith("Já medido") && !truthy(phrase.revisado)) {
      warnings.push(`frase ${phrase.id}: todas as funcionalidades estão provadas — conferir se a condição "${phrase.quando}" já foi cumprida e promover`);
    }
  }
  if (errors.length) fail(`${errors.length} contradição(ões) entre os dados:\n  - ` + errors.join("\n  - "));
  for (const w of warnings) process.stderr.write(`AVISO mapa: ${w}\n`);
  return warnings;
}

const WARNINGS = checkConsistency(MAP);

// ---------- derived relations (computed, never stored)

const COLUMN_NAME = Object.fromEntries(MAP.columns.map((column) => [column.id, column.nome]));
const KERR_COLUMNS = MAP.columns.filter((column) => column.proprio).map((column) => column.id);
const FEATURE = Object.fromEntries(MAP.features.map((feature) => [feature.id, feature]));
const PROOF = Object.fromEntries(MAP.proofs.map((proof) => [proof.id, proof]));

const PAINS = new Map();
for (const record of MAP.pain_records) {
  if (!PAINS.has(record.dor_id)) {
    PAINS.set(record.dor_id, { dor: record.dor, tema: record.tema, reports: 0, severity: 0, sources: new Set(), answer: record.como_resolvemos, records: [] });
  }
  const pain = PAINS.get(record.dor_id);
  pain.reports += 1;
  pain.severity = Math.max(pain.severity, Math.trunc(Number(record.severidade)));
  pain.sources.add(record.fonte_url);
  pain.records.push(record);
}
const RANKED_PAINS = [...PAINS.keys()].sort((a, b) => (-PAINS.get(a).reports * PAINS.get(a).severity) - (-PAINS.get(b).reports * PAINS.get(b).severity) || cmp(a, b));

/** {related id: [records that list it under `key`]}, keeping the file order. */
function indexBy(records, key) {
  const out = new Map();
  for (const record of records) for (const related of record[key] ?? []) {
    if (!out.has(related)) out.set(related, []);
    out.get(related).push(record);
  }
  return out;
}

const FEATURES_OF_PAIN = indexBy(MAP.features, "dores");
const PHRASES_OF_FEATURE = indexBy(MAP.phrases, "funcionalidades");
const PROOFS_OF_FEATURE = indexBy(MAP.proofs, "funcionalidades");
const FACTS_OF_PAIN = indexBy(MAP.facts, "dores");
const REFERENCE = Object.fromEntries(MAP.references.map((r) => [r.id, r]));
const AREA = Object.fromEntries(MAP.areas.map((a) => [a.id, a]));
// area of the checks page (one per family) <- area of the register (the folder of the documents); mobile was filed under
// `desempenho` and has its own area now
const MOVED_AREAS = { mobile: "desempenho" };
const roundNumber = (round) => Number(/^r(\d+)/.exec(round)[1]);

/** Per area of the checks page, the last round that measured any of its checks, and how many of the checks that round saw
 * came out equal. A moved area takes the round of its register area (only the rows that moved; `desempenho` keeps its own). */
function roundsLedger(checksLedger) {
  const ledger = new Map();
  for (const check of checksLedger) {
    const cal = check.calibracao;
    if (!cal) continue;
    let area;
    if (check.id.split(".")[1] === "mobile") { // mobile moved out of `desempenho` into its own area: split the round by family only if it has an area
      area = MOVED_AREAS[check.area] ?? check.area;
      if (area in AREA) {
        if (check.area === area) area = null;
      } else if (check.area in MOVED_AREAS) continue;
    } else area = check.area;
    if (area === null) continue;
    let line = ledger.get(area);
    if (line === undefined || roundNumber(cal.round) > roundNumber(line.round)) {
      line = { area, round: cal.round, where: cal.where, file: cal.file, equal: 0, total: 0 };
      ledger.set(area, line);
    }
    if (cal.file === line.file) {
      line.total += 1;
      line.equal += Number(cal.equal);
    }
  }
  return ledger;
}

const ROUNDS_LEDGER = roundsLedger(MAP.checks);

const CHECKS_OF_FEATURE = new Map();
for (const check of MAP.checks) {
  if (!CHECKS_OF_FEATURE.has(check.funcionalidade)) CHECKS_OF_FEATURE.set(check.funcionalidade, []);
  CHECKS_OF_FEATURE.get(check.funcionalidade).push(check);
}

/** (label, css) of a feature's implementation status. A proved feature is "Provado em LIVE" when one of its measured proofs ran
 * LIVE, otherwise "Provado em LAB" (LAB or LAB over LIVE data). Every page reads this, never the raw `estagio`. */
function stageOf(feature) {
  if (feature.estagio !== "med") return STAGE[feature.estagio];
  const measured = (PROOFS_OF_FEATURE.get(feature.id) ?? []).filter((p) => ["medido", "parcial"].includes(p.status));
  if (measured.some((p) => p.ambiente === "LIVE")) return ["Provado em LIVE", "s-med-live"];
  return ["Provado em LAB", "s-med"];
}
const OPEN_GAPS = RANKED_PAINS.filter((painId) => !FEATURES_OF_PAIN.has(painId) && !MAP.out_of_scope.has(painId));

// ---------- icons (inline SVG, stroke = currentColor): meaning never relies on color alone

const svg = (body, extra = "") => `<svg class="ic${extra}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" `
  + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ICONS = {
  star: svg('<polygon points="12 2.8 14.8 8.7 21.2 9.4 16.4 13.7 17.8 20.1 12 16.8 6.2 20.1 7.6 13.7 2.8 9.4 9.2 8.7" '
    + 'fill="currentColor"/>', " star"),
  med: svg('<circle cx="12" cy="12" r="9"/><polyline points="7.8 12.4 10.7 15.3 16.4 9.2"/>'),
  poc: svg('<circle cx="12" cy="12" r="9"/><polygon points="10 8 16 12 10 16" fill="currentColor"/>'),
  des: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><line x1="3.5" y1="10" x2="20.5" y2="10"/>'
    + '<line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/>'),
  prop: svg('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 '
    + '1.1-2.2A6 6 0 0 0 12 3z"/>'),
  drop: svg('<circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/>'),
  pain: svg('<path d="M12 3.5 21.5 20h-19z"/><line x1="12" y1="10" x2="12" y2="14"/><circle cx="12" cy="17.2" r=".6" '
    + 'fill="currentColor"/>'),
  pitch: svg('<path d="M3.5 10v4h3.5l6.5 4.5v-13L7 10z"/><path d="M17 9.2a4 4 0 0 1 0 5.6"/>'),
  proof: svg('<path d="M4 20 20 4"/><path d="M7 17l2 2"/><path d="M10 14l2 2"/><path d="M13 11l2 2"/><path d="M16 8l2 2"/>'),
  doc: svg('<path d="M5 4h10l4 4v12H5z"/><path d="M15 4v4h4"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="14" y2="16"/>'),
  check: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><polyline points="8 12.5 11 15.5 16 9"/>'),
  sources: svg('<path d="M4 5h16v11H8l-4 4z"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="12.5" x2="13" y2="12.5"/>'),
};
const STAGE_ICON = { "s-med-live": "med", "s-med": "med", "s-poc": "poc", "s-des": "des", "s-prop": "prop", "s-drop": "drop" };

const stageChip = (css, label) => `<span class="${css}">${ICONS[STAGE_ICON[css]]}${label}</span>`;

function short(text, size) {
  const chars = Array.from(text);
  return chars.length <= size ? text : chars.slice(0, size - 2).join("").replace(/[ ,;:.]+$/, "") + "…";
}

// ---------- generated Markdown (rendered into the site from memory, so the page never embeds a stale file)

// Shown at the very top of every generated file (owner, 21/10): a reader who opens the output must learn at once that it is
// generated and how to change it. One text, three outputs (SSOT); the HTML gets it as a comment.
const GENERATION_NOTICE = [
  "NÃO EDITAR À MÃO: este arquivo é gerado automaticamente. Processo para mudá-lo (skill `mapa-produto`, `.ai/skills/mapa-produto/SKILL.md`):",
  "1. Edite a FONTE: `docs/mapa/dados/*.toml` (funcionalidades, provas, frases, fatos, colunas, produtos; `mapa.toml` diz o arquivo de dores e se há checks).",
  "2. Regenere da raiz do repo: `node .ai/skills/mapa-produto/tools/build_map.mjs`.",
  "3. Confira: o mesmo comando com `--check` (falha se o arquivo não for exatamente o que os dados geram), `node .ai/skills/mapa-produto/tools/test_own_cells.mjs` e `node .ai/skills/mapa-produto/tools/check_page_js.mjs`.",
  "4. Publique `docs/mapa-funcionalidades.html` na MESMA URL do artefato (a skill traz o endereço).",
  "5. Commit pelo devcontainer, com dados, gerador e arquivos gerados juntos no mesmo commit.",
];

/** The generation notice as Markdown lines (blockquote), followed by a blank line. */
const noticeMarkdown = () => [...GENERATION_NOTICE.map((line) => "> " + line), ""];

/** The same notice as an HTML comment (HTML5 only ends a comment at '-->', so the '--' of the commands stays intact). */
const noticeHtmlComment = () => `<!--\n${GENERATION_NOTICE.join("\n")}\n-->\n`;

/** docs/FUNCIONALIDADES.md: the text view of the features, grouped like the matrix. */
function renderIndexMarkdown() {
  const rivals = MAP.columns.filter((c) => !c.proprio).map((c) => c.id);
  const sources = "`docs/mapa/dados/*.toml`" + (PAINS_FILE ? ` e \`${PAINS_FILE}\`` : "");
  let lines = [`# Mapa de funcionalidades — ${PRODUCT} (gerado)`, "", ...noticeMarkdown(), `Fonte: ${sources}. Versão visual: \`${PAGE_FILE}\`.`, ""];
  const head = "| Funcionalidade | Estágio | " + PRODUCT + " | " + rivals.map((r) => COLUMN_NAME[r]).join(" | ") + " | Dores | Provas | Pitch |";
  for (const group of MAP.group_order) {
    lines.push(`## ${group}`, "", head, "|" + "---|".repeat(6 + rivals.length));
    for (const feature of MAP.features.filter((f) => f.grupo === group)) {
      const kerr = KERR_COLUMNS.filter((c) => ["y", "p"].includes(feature.cobertura[c])).map((c) => COLUMN_NAME[c]).join(", ") || "—";
      const pains = (feature.dores ?? []).map((p) => `\`${p}\``).join(", ") || "—";
      const proofs = (PROOFS_OF_FEATURE.get(feature.id) ?? []).map((p) => `\`${p.id}\``).join(", ") || "—";
      const phrases = (PHRASES_OF_FEATURE.get(feature.id) ?? []).map((p) => `\`${p.id}\``).join(", ") || "—";
      const name = feature.nome + (feature.diferencial ? " ⭐" : "");
      const rivalCells = rivals.map((r) => CELL[feature.cobertura[r]][1]).join(" | ");
      lines.push(`| ${name} | ${stageOf(feature)[0]} | ${kerr} | ${rivalCells} | ${pains} | ${proofs} | ${phrases} |`);
    }
    lines.push("");
  }
  if (HAS_CHECKS) lines.push("## Checks por área (um arquivo por check em `checks/`)", "", "| Área | Checks | Próprios | Portados |", "|---|---|---|---|");
  for (const area of MAP.areas) {
    const inArea = MAP.checks.filter((c) => c.area === area.id);
    if (inArea.length) {
      lines.push(`| ${area.nome} | ${inArea.length} | ${inArea.filter((c) => c.origin_tool === OWN_ORIGIN).length} | ${inArea.filter((c) => c.estagio === "med").length} |`);
    }
  }
  const refs = ["`docs/mapa/dados/*.toml`", ...(HAS_CHECKS ? ["`checks/`"] : []), ...(PAINS_FILE ? [`\`${PAINS_FILE}\``] : []), "`BACKLOG.md`", "`docs/produtos.md`"].join(" · ");
  lines.push("", "## Fontes / Referências", `- ${refs}`, "");
  return lines.join("\n");
}

const featureNames = (ids) => ids.map((id) => FEATURE[id].nome).join("; ") || "—";

/** docs/pitch/benchmarks-e-dores.md: proofs, pitch lines, pain → rival → proof and rival facts, all derived from the data. */
function renderProofsMarkdown() {
  const texts = MAP.texts;
  const lines = [`# ${PRODUCT} — dores, benchmarks e provas (gerado)`, "", ...noticeMarkdown(), texts.regra, "",
    "Fonte: `docs/mapa/dados/` (provas, frases, fatos, funcionalidades)" + (PAINS_FILE ? ` e \`${PAINS_FILE}\`` : "") + ".", "",
    "## Condições das medidas (ler antes de usar qualquer número)", texts.condicoes, "",
    "## " + (CONFIG.tese_titulo ?? "Tese central do pitch"), texts.tese, "",
    "## Provas (números medidos)", "", "| Medida | Valor | Condição | Status | Funcionalidades | Fonte |", "|---|---|---|---|---|---|"];
  for (const proof of MAP.proofs) {
    lines.push(`| ${proof.medida} | **${proof.valor}** | ${proof.ambiente}: ${proof.condicao} | ${proof.status} | ${featureNames(proof.funcionalidades)} | \`${proof.fonte}\` |`);
  }
  lines.push("", "## Frases de pitch (fila de promoção)",
    'A frase vai a público quando a condição de "Promove quando" estiver provada; até lá, só o que está em "Hoje dá para dizer".', "",
    "| Frase | Hoje dá para dizer | Promove quando | Cuidado | Funcionalidades | Provas |", "|---|---|---|---|---|---|");
  for (const phrase of MAP.phrases) {
    const proofs = (phrase.provas ?? []).map((p) => `\`${p}\``).join(", ") || "—";
    lines.push(`| "${phrase.texto}" | ${phrase.hoje ?? "—"} | ${phrase.quando} | ${phrase.cuidado ?? "—"} | ${featureNames(phrase.funcionalidades)} | ${proofs} |`);
  }
  lines.push("", `## Dor → o que o concorrente faz → o que o ${PRODUCT} já prova`,
    "Derivada das ligações: dor → funcionalidades → provas e frases; fatos do concorrente ligados à mesma dor.", "",
    `| Dor (relatos) | Fatos do concorrente | Funcionalidades do ${PRODUCT} | Provas | Frases |`, "|---|---|---|---|---|");
  for (const painId of RANKED_PAINS) {
    const features = FEATURES_OF_PAIN.get(painId) ?? [];
    const proofs = byId(features.flatMap((f) => PROOFS_OF_FEATURE.get(f.id) ?? []));
    const phrases = byId(features.flatMap((f) => PHRASES_OF_FEATURE.get(f.id) ?? []));
    const facts = FACTS_OF_PAIN.get(painId) ?? [];
    if (!(proofs.size || phrases.size || facts.length)) continue;
    lines.push(`| ${PAINS.get(painId).dor} (${PAINS.get(painId).reports}) | `
      + (facts.map((f) => `${f.fato} (${f.confianca})`).join("; ") || "—") + " | "
      + featureNames(features.map((f) => f.id)) + " | "
      + ([...proofs.values()].map((p) => p.valor).join("; ") || "—") + " | "
      + ([...phrases.values()].map((p) => `"${p.texto}"`).join("; ") || "—") + " |");
  }
  lines.push("", "## Fatos dos concorrentes", "", "| Concorrente | Fato | Tipo | Confiança | Fonte | Funcionalidades |", "|---|---|---|---|---|---|");
  for (const fact of MAP.facts) {
    lines.push(`| ${COLUMN_NAME[fact.concorrente]} | ${fact.fato} | ${fact.tipo} | ${fact.confianca} | ${fact.fonte} | ${featureNames(fact.funcionalidades ?? [])} |`);
  }
  lines.push("", "## Onde o concorrente ainda vence (não perder no pitch nem no produto)", "");
  lines.push(...MAP.facts.filter((f) => f.tipo === "vence").map((f) => `- ${COLUMN_NAME[f.concorrente]}: ${f.fato}`));
  const report = CONFIG.dores_relatorio ?? "";
  lines.push("", "## Fontes / Referências", ...(PAINS_FILE ? [`- \`${PAINS_FILE}\`` + (report ? ` e \`${report}\`.` : ".")] : []),
    "- Fonte de cada prova e de cada fato na própria linha.", "");
  return lines.join("\n");
}

/** {id: record} keeping the first-seen order (a dict comprehension keyed by id; a repeated id keeps its first position, last value). */
function byId(records) {
  const out = new Map();
  for (const record of records) out.set(record.id, record);
  return out;
}

/** One product as a card: name, its matrix column, a one-line summary and three short lists. */
function productCard(product) {
  const column = COLUMN_NAME[product.coluna ?? ""];
  const chip = column ? `<span class="colchip">${esc(column)}</span>` : '<span class="colchip off">fora da matriz</span>';
  return `<article class="pcard"><header><h3>${esc(product.nome)}</h3>${chip}</header><p class="psum">${esc(product.resumo)}</p>`
    + `<div class="pblock"><h4>O que é</h4>${renderMarkdown(product.o_que_e)}</div>`
    + `<div class="pblock"><h4>Para quem</h4>${renderMarkdown(product.para_quem)}</div>`
    + `<div class="pblock"><h4>Modelo</h4>${renderMarkdown(product.modelo)}</div></article>`;
}

/** Overview tab (products table + what all modules share) and one tab per product with what is exclusive to it. */
function productsTabs() {
  const badgesByGroup = (features) => {
    const out = [];
    for (const group of MAP.group_order) {
      const inGroup = features.filter((f) => f.grupo === group);
      if (inGroup.length) out.push(`<h3>${esc(group)} (${inGroup.length})</h3><div class="pains">${inGroup.map(featureBadge).join("")}</div>`);
    }
    return out.join("") || '<p class="note">Nenhuma.</p>';
  };
  const alive = MAP.features.filter((f) => f.estagio !== "drop");
  const common = alive.filter((f) => f.escopo === "comum");
  const tabs = [["visao-geral", "Visão geral"], ...MAP.products.map((p) => [p.id, p.nome])];
  const buttons = tabs.map(([tabId, name], i) => `<button type="button" role="tab" class="tab" data-tab="${tabId}" aria-selected="${String(i === 0)}">${esc(name)}</button>`).join("");
  const overview = `<div class="tabpanel" data-panel="visao-geral"><div class="pcards">${MAP.products.map(productCard).join("")}</div>`
    + `<h2>Comum a todos os módulos (${common.length} funcionalidades)</h2>${badgesByGroup(common)}`
    + "<h2>Planos, metas e requisitos</h2>{{PROSE}}</div>";
  const panels = [overview];
  for (const product of MAP.products) {
    const exclusive = alive.filter((f) => truthy(product.escopo) && f.escopo === product.escopo);
    const column = product.coluna ?? "";
    const covered = alive.filter((f) => column && ["y", "p"].includes(f.cobertura[column]));
    const pains = [...new Set(exclusive.flatMap((f) => f.dores ?? []))].sort((a, b) => RANKED_PAINS.indexOf(a) - RANKED_PAINS.indexOf(b));
    const proofs = byId(exclusive.flatMap((f) => PROOFS_OF_FEATURE.get(f.id) ?? []));
    const phrases = byId(exclusive.flatMap((f) => PHRASES_OF_FEATURE.get(f.id) ?? []));
    const matrixButton = column
      ? `<button type="button" class="srcbtn" data-matrix-cover="${column}">Ver as ${covered.length} funcionalidades de ${esc(product.nome)} na matriz</button>`
      : `<p class="note">Fora da matriz do ${esc(PRODUCT)} (produto à parte).</p>`;
    panels.push(`<div class="tabpanel" data-panel="${product.id}" hidden>`
      + `${productCard(product)}${matrixButton}`
      + `<h2>Exclusivas deste produto (${exclusive.length})</h2>${badgesByGroup(exclusive)}`
      + `<h2>Dores que as exclusivas resolvem (${pains.length})</h2>${badgeList(pains.map(painBadge))}`
      + `<h2>Provas e frases das exclusivas</h2>${badgeList([...[...proofs.values()].map(proofBadge), ...[...phrases.values()].map(phraseBadge)])}`
      + "</div>");
  }
  return `<div class="tabs" role="tablist" aria-label="Produtos">${buttons}</div>` + panels.join("");
}

const INDEX_MARKDOWN = renderIndexMarkdown();
const PROOFS_MARKDOWN = renderProofsMarkdown();
const GENERATED_MARKDOWN = { [INDEX_FILE]: INDEX_MARKDOWN, [PROOFS_FILE]: PROOFS_MARKDOWN };

// ---------- the site

/** An own column says what EXISTS, not what is in scope: 'Tem'/'Parcial' only when the feature or check is proved (LAB or LIVE);
 * in scope but not proved yet = 'Previsto', labelled with the stage (owner, 21/10). */
function kerrCell(code, stage) {
  const [label, css] = stage;
  if (["y", "p"].includes(code) && !["s-med", "s-med-live"].includes(css)) {
    return `<td class="c prev kerr" title="Previsto: ${esc(label)}"><span class="mk" aria-hidden="true"></span>`
      + `<span class="lb">Previsto · ${esc(label)}</span></td>`;
  }
  return cell(code, true);
}

function cell(code, isKerr) {
  const [css, label] = CELL[code];
  return `<td class="c ${css} ${isKerr ? "kerr" : "rival"}"><span class="mk" aria-hidden="true"></span><span class="lb">${label}</span></td>`;
}

/** External link to the official guidance behind a feature or a check. */
function referenceBadge(referenceId) {
  const ref = REFERENCE[referenceId];
  return `<a class="refb" href="${esc(ref.url)}" target="_blank" rel="noopener" title="${esc(ref.tipo)} — ${esc(ref.titulo)} `
    + `(base: ${esc(ref.base)})">${ICONS.doc}${esc(short(ref.titulo, 44))}</a>`;
}

/** Three matrix cells, one per kind of link: pains · proofs · references (pitch lives on the 'Diferenciais e pitch' page). */
function linkColumns(feature) {
  const pains = (feature.dores ?? []).map(painBadge);
  const proofs = (PROOFS_OF_FEATURE.get(feature.id) ?? []).map(proofBadge);
  const extras = (feature.referencias ?? []).map(referenceBadge);
  return [pains, proofs, extras].map((items) => `<td class="links">${badgeList(items)}</td>`).join("");
}

function featureRow(feature) {
  const [label, css] = stageOf(feature);
  const star = feature.diferencial ? `<span class="diff" title="Diferencial" role="img" aria-label="Diferencial">${ICONS.star}</span>` : "";
  const analysis = esc(feature.nota ?? "") || "—";
  const proofs = PROOFS_OF_FEATURE.get(feature.id) ?? [];
  const searchable = [feature.nome, feature.nota ?? "", feature.grupo, label, ...(feature.dores ?? []).map((p) => PAINS.get(p).dor), ...proofs.map((p) => p.valor)].join(" ");
  const attributes = `data-stage="${css}" data-group="${esc(feature.grupo)}" data-diff="${Number(Boolean(feature.diferencial))}" `
    + `data-pains="${(feature.dores ?? []).join(" ")}" data-proof="${Number(proofs.length > 0)}" `
    + `data-cover="${entries(feature.cobertura).filter(([, code]) => ["y", "p"].includes(code)).map(([c]) => c).join(" ")}" `
    + `data-search="${esc(lower(searchable))}"`;
  return `<tr id="f-${feature.id}" ${attributes}><th scope="row" class="feat"><div class="fname">${esc(feature.nome)} ${star}</div></th>`
    + `<td class="analysis">${analysis}</td>${linkColumns(feature)}<td class="st">${stageChip(css, label)}</td>`
    + MAP.columns.map((column) => column.proprio ? kerrCell(feature.cobertura[column.id], [label, css]) : cell(feature.cobertura[column.id], false)).join("") + "</tr>";
}

function matrixRows() {
  const rows = [];
  for (const group of MAP.group_order) {
    rows.push(`<tr class="grp"><th colspan="${MAP.columns.length + 6}" scope="colgroup">${esc(group)}</th></tr>`);
    rows.push(...MAP.features.filter((f) => f.grupo === group).map(featureRow));
  }
  return rows.join("\n");
}

const matrixHead = () => MAP.columns.map((c) => `<th scope="col" class="colh ${c.proprio ? "kh" : "rh"}"><span class="cn">${esc(c.nome)}</span>`
  + `<span class="cd">${esc(c.descricao)}</span></th>`).join("");

function stageSummary() {
  const counts = new Map();
  for (const feature of MAP.features) {
    const label = stageOf(feature)[0];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  // the counters ARE the filters (owner, 21/10: no second row of buttons repeating the same labels)
  const total = MAP.features.length;
  return `<li><button type="button" class="stagefilter" data-stage-filter="" aria-pressed="true">Todos<b>${total}</b></button></li>`
    + STAGE_ORDER.map(([label, css]) => `<li><button type="button" class="stagefilter" data-stage-filter="${css}" aria-pressed="false">`
      + `${stageChip(css, label)}<b>${counts.get(label) ?? 0}</b></button></li>`).join("")
    + `<li><button type="button" class="stagefilter" data-stage-filter="diff" aria-pressed="false">`
    + `<span class="s-diff">${ICONS.star}Diferenciais</span><b>${MAP.features.filter((f) => f.diferencial).length}</b></button></li>`;
}

let PRODUCT_OPTIONS = "";
function filterOptions() {
  const groups = MAP.group_order.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join("");
  PRODUCT_OPTIONS = MAP.columns.map((c) => `<option value="${c.id}">${esc(c.nome)} (${c.proprio ? "cobre ou prevê" : "tem"})</option>`).join("");
  const pains = RANKED_PAINS.filter((p) => FEATURES_OF_PAIN.has(p)).map((p) => `<option value="${p}">${esc(short(PAINS.get(p).dor, 70))}</option>`).join("");
  return [groups, pains];
}

// How far a pain is covered: the most advanced stage among the features that answer it (a drop never counts as coverage).
const COVERAGE_RANK = ["med", "poc", "des", "pend", "prop"];
const COVERAGE_LABEL = { med: ["s-med", "Coberta: provado em PoC"], poc: ["s-poc", "Em andamento"], des: ["s-des", "Planejada"],
  pend: ["s-des", "Planejada"], prop: ["s-prop", "Só ideia"] };

function coverageChip(features) {
  const stages = features.map((f) => f.estagio).filter((s) => COVERAGE_RANK.includes(s));
  if (!stages.length) return `<span class="s-drop gap">${ICONS.pain}Lacuna (só descartadas)</span>`;
  const best = stages.reduce((a, b) => (COVERAGE_RANK.indexOf(b) < COVERAGE_RANK.indexOf(a) ? b : a));
  if (best === "med") {
    const live = features.some((f) => stageOf(f)[1] === "s-med-live");
    return live ? stageChip("s-med-live", "Coberta: provado em LIVE") : stageChip("s-med", "Coberta: provado em LAB");
  }
  const [css, label] = COVERAGE_LABEL[best];
  return stageChip(css, label);
}

/** Link from anywhere back to the feature's row in the matrix (the reverse of the pain badges). */
function featureBadge(feature) {
  const [label, css] = stageOf(feature);
  return `<a class="featb ${css}" href="#funcionalidades" data-feature="${feature.id}" title="${esc(feature.nome)} — ${label}">`
    + `${ICONS[STAGE_ICON[css]]}${esc(short(feature.nome, 46))}</a>`;
}

function painsPage() {
  const rows = [];
  let rank = 0;
  for (const painId of RANKED_PAINS) {
    rank += 1;
    const pain = PAINS.get(painId);
    const features = FEATURES_OF_PAIN.get(painId) ?? [];
    let coverage, state;
    if (features.length) {
      coverage = '<div class="pains">' + features.map(featureBadge).join("") + "</div>";
      state = coverageChip(features);
    } else if (MAP.out_of_scope.has(painId)) {
      coverage = `<div class="note">${esc(MAP.out_of_scope.get(painId))}</div>`;
      state = stageChip("s-prop", "Fora do escopo");
    } else {
      coverage = `<div class="note">Resposta prevista: ${esc(pain.answer)}</div>`;
      state = `<span class="s-drop gap">${ICONS.pain}Lacuna</span>`;
    }
    const searchable = lower([pain.dor, pain.tema, painId, ...features.map((f) => f.nome)].join(" "));
    rows.push(`<tr id="dor-${painId}" data-search="${esc(searchable)}"><td class="num">${rank}</td><td><b>${esc(pain.dor)}</b>`
      + `<div class="note">${esc(pain.tema)} · <code>${painId}</code></div>`
      + `<button type="button" class="srcbtn" data-sources="${painId}">${ICONS.sources}Ver fontes (${pain.reports})</button></td>`
      + `<td class="num">${pain.reports}</td><td class="num">${pain.sources.size}</td><td class="num">${pain.severity}</td>`
      + `<td>${state}</td><td>${coverage}</td></tr>`);
  }
  const gaps = OPEN_GAPS.map((p) => `<li><a href="#dores" data-pain="${p}">${esc(PAINS.get(p).dor)}</a></li>`).join("");
  const records = MAP.pain_records;
  return '<section class="page doc wide" id="dores" hidden>'
    + `<div class="src">fonte: <code>${PAINS_FILE}</code> · ligação: <code>docs/mapa/dados/funcionalidades.toml</code> › <code>dores</code></div>`
    + "<h1>Dores do mercado</h1>"
    + `<p>${PAINS.size} dores de ${records.length} relatos em ${new Set(records.map((r) => r.fonte_url)).size} fontes públicas, ranqueadas por `
    + "relatos × severidade. A situação diz quanto já cobrimos: o estágio mais avançado das funcionalidades que resolvem a dor. "
    + "Cada selo leva à funcionalidade na matriz; dor sem nenhuma funcionalidade é lacuna a suprir.</p>"
    + `<div class="gaps"><h2>Lacunas: ${OPEN_GAPS.length} dores sem funcionalidade no mapa</h2>`
    + (gaps ? `<ul>${gaps}</ul>` : "<p>Nenhuma: toda dor tem ao menos uma funcionalidade ou foi posta fora do escopo.</p>") + "</div>"
    + '<div class="searchbar"><label for="pain-search">Buscar</label>'
    + '<input id="pain-search" type="search" placeholder="dor, tema, id ou funcionalidade" autocomplete="off" data-search-target="paintable">'
    + '<span class="count" id="pain-count"></span></div>'
    + '<table class="paintable" id="paintable"><thead><tr><th>#</th><th>Dor</th><th>Relatos</th><th>Fontes</th><th>Severidade</th>'
    + "<th>Cobertura</th><th>Funcionalidades que resolvem</th></tr></thead><tbody>" + rows.join("") + "</tbody></table></section>";
}

/** Where the pitch of a feature stands: ready (a line with a 'today' sentence backed by a proof), waiting for proof, or no line. */
function pitchState(feature) {
  const phrases = PHRASES_OF_FEATURE.get(feature.id) ?? [];
  // pitch state has its own neutral marks (shape + icon); stage colors stay reserved for the implementation status
  if (!phrases.length) return ["gap", '<span class="s-drop gap">' + ICONS.pitch + "Sem frase</span>"];
  if (phrases.some((p) => truthy(p.hoje) && truthy(p.provas))) return ["ready", '<span class="pitch-ready">' + ICONS.pitch + ICONS.med + "Frase pronta</span>"];
  return ["waiting", '<span class="pitch-waiting">' + ICONS.pitch + "Aguarda prova</span>"];
}

/** Differentials × proofs × pitch lines, with the pitch gaps first (generated; the rules stay in docs/diferenciais.md). */
function differentialsSection() {
  const stars = MAP.features.filter((f) => f.diferencial && f.estagio !== "drop");
  const provedWithoutStar = MAP.features.filter((f) => !f.diferencial && f.estagio === "med");
  const states = new Map([...stars, ...provedWithoutStar].map((f) => [f.id, pitchState(f)]));
  const count = {};
  for (const key of ["ready", "waiting", "gap"]) count[key] = stars.filter((f) => states.get(f.id)[0] === key).length;
  const gaps = [...stars, ...provedWithoutStar].filter((f) => states.get(f.id)[0] === "gap");
  const rankOf = (f) => (COVERAGE_RANK.includes(f.estagio) ? COVERAGE_RANK.indexOf(f.estagio) : 9);
  gaps.sort((a, b) => rankOf(a) - rankOf(b) || cmp(a.nome, b.nome));

  const row = (feature) => {
    const [label, css] = stageOf(feature);
    const proofs = (PROOFS_OF_FEATURE.get(feature.id) ?? []).map((p) => `<a class="proofb" href="#provas" data-goto="provas#p-${p.id}" title="${esc(p.medida)}">${ICONS.proof}${esc(short(p.valor, 40))}</a>`).join("")
      || '<span class="note">—</span>';
    const phrases = (PHRASES_OF_FEATURE.get(feature.id) ?? []).map((p) => `<div class="phrase">${ICONS.pitch}<span>"${esc(p.texto)}"`
      + (p.hoje ? `<span class="note"> Hoje: ${esc(p.hoje)}</span>` : "")
      + `<span class="note"> Promove quando: ${esc(p.quando)}</span></span></div>`).join("") || '<span class="note">—</span>';
    const search = lower([feature.nome, label, ...(PHRASES_OF_FEATURE.get(feature.id) ?? []).map((p) => p.texto)].join(" "));
    return `<tr data-search="${esc(search)}"><td>${featureBadge(feature)}</td><td class="st">${stageChip(css, label)}</td>`
      + `<td>${states.get(feature.id)[1]}</td><td><div class="pains">${proofs}</div></td><td>${phrases}</td></tr>`;
  };

  const gapItems = gaps.map((f) => `<li>${featureBadge(f)}${!f.diferencial ? " (provada, sem estrela)" : ""}</li>`).join("");
  const head = "<thead><tr><th>Funcionalidade</th><th>Implementação</th><th>Pitch</th><th>Provas</th><th>Frases</th></tr></thead>";
  return "<h1>Diferenciais e pitch</h1>"
    + `<p>${stars.length} diferenciais (estrela no mapa). <b>${count.ready}</b> com frase pronta (há prova e o que dizer hoje), `
    + `<b>${count.waiting}</b> com frase aguardando prova e <b>${count.gap}</b> sem frase nenhuma. `
    + "Cada selo leva à funcionalidade na matriz; as frases e as provas vêm de <code>docs/mapa/dados/frases.toml</code> e "
    + "<code>provas.toml</code>.</p>"
    + `<div class="gaps"><h2>Lacunas de pitch: ${gaps.length} sem frase</h2>`
    + "<p>Diferenciais e funcionalidades já provadas que ainda não têm frase. As provadas vêm primeiro: são as que já podem virar argumento.</p>"
    + `<ul class="gaplist">${gapItems}</ul></div>`
    + '<div class="searchbar"><label for="diff-search">Buscar</label>'
    + '<input id="diff-search" type="search" placeholder="diferencial ou frase" autocomplete="off"><span class="count" id="diff-count"></span></div>'
    + `<table class="paintable" id="difftable">${head}<tbody>${stars.map(row).join("")}</tbody></table>`
    + "<h2>Regras de pitch e decisões</h2>";
}

const proofBadge = (proof) => `<a class="proofb" href="#provas" data-goto="provas#p-${proof.id}" title="${esc(proof.medida)}">`
  + `${ICONS.proof}${esc(short(proof.valor, 40))}</a>`;

const phraseBadge = (phrase) => `<a class="pitchb" href="#provas" data-goto="provas#fr-${phrase.id}" title="${esc(phrase.texto)}">`
  + `${ICONS.pitch}${esc(short(phrase.texto, 40))}</a>`;

const painBadge = (painId) => `<a class="painb" href="#dores" data-pain="${painId}" title="Dor: ${esc(PAINS.get(painId).dor)}">`
  + `${ICONS.pain}${esc(short(PAINS.get(painId).dor, 34))}</a>`;

const badgeList = (items) => (items.length ? `<div class="pains">${items.join("")}</div>` : '<span class="note">—</span>');

/** 'Dores e provas' for the site: the same content as docs/pitch/benchmarks-e-dores.md, with every relation as a link. */
function proofsPage() {
  const texts = MAP.texts;
  const proofRows = MAP.proofs.map((p) => `<tr id="p-${p.id}"><td><b>${esc(p.medida)}</b></td><td><b>${esc(p.valor)}</b></td>`
    + `<td><span class="env env-${p.ambiente === "LIVE" ? "live" : "lab"}">${esc(p.ambiente)}</span><div class="note">${esc(p.condicao)}</div></td>`
    + `<td>${esc(p.status)}</td><td>${badgeList(p.funcionalidades.map((f) => featureBadge(FEATURE[f])))}</td>`
    + `<td><code>${esc(p.fonte)}</code></td></tr>`).join("");
  const phraseRows = MAP.phrases.map((p) => `<tr id="fr-${p.id}"><td><b>"${esc(p.texto)}"</b></td><td>${esc(p.hoje ?? "—")}</td><td>${esc(p.quando)}</td>`
    + `<td>${esc(p.cuidado ?? "—")}</td><td>${badgeList(p.funcionalidades.map((f) => featureBadge(FEATURE[f])))}</td>`
    + `<td>${badgeList((p.provas ?? []).map((x) => proofBadge(PROOF[x])))}</td></tr>`).join("");
  const painRows = [];
  for (const painId of RANKED_PAINS) {
    const features = FEATURES_OF_PAIN.get(painId) ?? [];
    const proofs = byId(features.flatMap((f) => PROOFS_OF_FEATURE.get(f.id) ?? []));
    const phrases = byId(features.flatMap((f) => PHRASES_OF_FEATURE.get(f.id) ?? []));
    const facts = FACTS_OF_PAIN.get(painId) ?? [];
    if (!(proofs.size || phrases.size || facts.length)) continue;
    painRows.push(`<tr><td>${painBadge(painId)}<div class="note">${PAINS.get(painId).reports} relatos</div></td>`
      + `<td>${badgeList(facts.map((x) => `<span class="factline"><a href="#provas" data-goto="provas#fa-${x.id}">${esc(COLUMN_NAME[x.concorrente])}</a>: ${esc(x.fato)} (${esc(x.confianca)})</span>`))}</td>`
      + `<td>${badgeList(features.map(featureBadge))}</td>`
      + `<td>${badgeList([...proofs.values()].map(proofBadge))}</td>`
      + `<td>${badgeList([...phrases.values()].map(phraseBadge))}</td></tr>`);
  }
  const factRows = MAP.facts.map((x) => `<tr id="fa-${x.id}"><td>${esc(COLUMN_NAME[x.concorrente])}</td><td>${esc(x.fato)}</td><td>${esc(x.tipo)}</td>`
    + `<td>${esc(x.confianca)}</td><td class="src-cell">${esc(x.fonte)}</td>`
    + `<td>${badgeList((x.funcionalidades ?? []).map((f) => featureBadge(FEATURE[f])))}</td>`
    + `<td>${badgeList((x.dores ?? []).map(painBadge))}</td></tr>`).join("");

  const table = (tableId, headers, body) => `<table class="paintable" id="${tableId}"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;

  return '<section class="page doc wide" id="provas" hidden>'
    + `<div class="src">fonte: <code>docs/mapa/dados/</code> (provas, frases, fatos) · versão em texto: <code>${PROOFS_FILE}</code></div>`
    + "<h1>Dores e provas</h1>" + renderMarkdown(texts.regra)
    + "<h2>Condições das medidas</h2>" + renderMarkdown(texts.condicoes)
    + `<h2>${esc(CONFIG.tese_titulo_pagina ?? "Tese central do pitch")}</h2>` + renderMarkdown(texts.tese)
    + `<h2>Provas (${MAP.proofs.length})</h2>` + table("prooftable", ["Medida", "Valor", "Condição", "Status", "Funcionalidades", "Fonte"], proofRows)
    + `<h2>Frases de pitch (${MAP.phrases.length})</h2><p>A frase vai a público quando "Promove quando" estiver provado; até lá, só o "Hoje".</p>`
    + table("phrasetable", ["Frase", "Hoje dá para dizer", "Promove quando", "Cuidado", "Funcionalidades", "Provas"], phraseRows)
    + `<h2>Dor → concorrente → o que o ${PRODUCT} prova</h2>`
    + table("paintrace", ["Dor", "Fatos do concorrente", "Funcionalidades", "Provas", "Frases"], painRows.join(""))
    + `<h2>Fatos dos concorrentes (${MAP.facts.length})</h2>`
    + table("facttable", ["Concorrente", "Fato", "Tipo", "Confiança", "Fonte", "Funcionalidades", "Dores"], factRows)
    + "</section>";
}

/** Checks per area: on our side (ported / planned) and in each rival. The one consolidated view shown outside the checks page. */
function checksSummaryTable() {
  const rivals = MAP.columns.filter((c) => !c.proprio);
  const rows = [];
  for (const area of MAP.areas) {
    const inArea = MAP.checks.filter((c) => c.area === area.id);
    if (!inArea.length) continue;
    const ported = inArea.filter((c) => c.estagio === "med").length;
    const own = inArea.filter((c) => c.origin_tool === OWN_ORIGIN).length;
    const rivalCells = rivals.map((r) => `<td class="num">${inArea.filter((c) => c.cobertura[r.id] === "y").length}`
      + `<div class="note">${inArea.filter((c) => c.cobertura[r.id] === "q").length} a conferir</div></td>`).join("");
    rows.push(`<tr><td><b>${esc(area.nome)}</b></td><td class="num">${inArea.length}</td><td class="num">${own}</td>`
      + `<td class="num">${ported}</td><td class="num">${inArea.length - ported}</td>${rivalCells}</tr>`);
  }
  const rivalHeads = rivals.map((r) => `<th>${esc(r.nome)} tem</th>`).join("");
  return `<table class="paintable checksum"><thead><tr><th>Área</th><th>Checks</th><th>Próprios do ${esc(PRODUCT)}</th><th>${esc(PRODUCT)}: portados</th>`
    + `<th>${esc(PRODUCT)}: previstos</th>${rivalHeads}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** Round by round, where each area's checks were measured (LAB × LIVE) and how many came out equal; then the stage as it is
 * today: calibrated (a round found it equal), ported but not calibrated (document in checks/) or not calibrated (only in the
 * register). The strongest proof of a feature is what the matrix shows; this table says where the number was measured. */
function calibrationTable() {
  const counts = Object.fromEntries(MAP.areas.map((a) => [a.id, { med: 0, poc: 0, prop: 0 }]));
  for (const check of MAP.checks) counts[check.area][check.estagio] += 1;
  const rows = [];
  for (const area of MAP.areas) {
    const line = ROUNDS_LEDGER.get(area.id);
    if (line === undefined) continue;
    const countsArea = counts[area.id];
    rows.push(`<tr id="rnd-${area.id}"><td><b>${esc(area.nome)}</b></td><td><code>${esc(line.round)}</code></td>`
      + `<td><span class="env env-${line.where === "LIVE" ? "live" : "lab"}">${esc(line.where)}</span></td>`
      + `<td class="num">${line.equal} de ${line.total}</td>`
      + `<td>${countsArea.med} calibrados · ${countsArea.poc} portados sem calibração · `
      + `${countsArea.prop} não calibrados</td>`
      + `<td><code>${esc(line.file)}</code></td></tr>`);
  }
  return '<details class="checksbox" open><summary>Onde cada área foi medida: rodada, LAB × LIVE e estágio de cada check hoje</summary>'
    + '<table class="paintable"><thead><tr><th>Área</th><th>Última rodada</th><th>Medida</th><th>Checks iguais na rodada</th>'
    + "<th>Estágio hoje (dos checks da área)</th><th>Relatório</th></tr></thead><tbody>" + rows.join("") + "</tbody></table>"
    + '<p class="note">"Calibrado" = uma rodada achou o check igual à ferramenta, página a página, no site de teste (LAB); '
    + '"portado sem calibração" = o documento existe em <code>checks/</code> e ainda não foi medido contra a ferramenta; '
    + '"não calibrado" = só catalogado no registro. LIVE só entra quando o crawl real foi comparado (demonstrado na página '
    + "Dores e provas, na coluna do ambiente).</p></details>";
}

/** One row per check file, the same columns as the matrix; summary per area × column (owner, 21/10). */
function checksPage() {
  const rows = [];
  for (const area of MAP.areas) {
    const inArea = MAP.checks.filter((c) => c.area === area.id);
    if (!inArea.length) continue;
    rows.push(`<tr class="grp"><th colspan="${MAP.columns.length + 4}" scope="colgroup">${esc(area.nome)} (${inArea.length})</th></tr>`);
    for (const check of inArea) {
      let [label, css] = STAGE[check.estagio];
      if (check.estagio === "prop" && check.origin_tool !== OWN_ORIGIN) label = "Catalogado (a portar)";
      const refs = (check.referencias ?? []).map(referenceBadge).join("");
      const searchable = lower([check.nome, check.descricao ?? "", check.rotulo_sf ?? "", area.nome, check.origin_tool].join(" "));
      rows.push(`<tr id="c-${check.id}" data-area="${check.area}" data-origin="${check.origin_tool}" data-feature="${check.funcionalidade}" `
        + `data-search="${esc(searchable)}"><th scope="row" class="feat"><div class="fname">${esc(check.nome)}</div>`
        + `<div class="note"><code>${esc(check.rotulo_sf ?? check.id)}</code> · ${esc(check.origin_tool)}`
        + (truthy(check.tipo) && check.tipo !== "normal" ? ` · ${esc(check.tipo)}` : "")
        + (truthy(check.vagas) ? ` · ${check.vagas} vagas configuráveis` : "") + "</div>"
        + (truthy(check.descricao) ? `<div class="note">${esc(check.descricao)}</div>` : "")
        + `<div class="pains">${featureBadge(FEATURE[check.funcionalidade])}${refs}</div></th>`
        + `<td class="st">${stageChip(css, label)}</td>`
        + MAP.columns.map((c) => c.proprio ? kerrCell(check.cobertura[c.id], [label, css]) : cell(check.cobertura[c.id], false)).join("") + "</tr>");
    }
  }
  const areaOptions = MAP.areas.map((a) => `<option value="${a.id}">${esc(a.nome)}</option>`).join("");
  const ownTotal = MAP.checks.filter((c) => c.origin_tool === OWN_ORIGIN).length;
  const lede = CONFIG.checks_texto.replace(/\{(total|externos|proprios|vagas)\}/g, (_m, key) => String({
    total: MAP.checks.length, externos: MAP.checks.length - ownTotal, proprios: ownTotal, vagas: MAP.checks.reduce((sum, c) => sum + (c.vagas ?? 0), 0) }[key]));
  const originOptions = CONFIG.checks_origens.map((o) => `<option value="${esc(o.id)}">${esc(o.nome)}</option>`).join("");
  return '<section class="page wrap" id="checks" hidden>'
    + '<div class="src">fonte: <code>checks/&lt;área&gt;/&lt;id&gt;.check.kerr</code> (YAML 1.2, um arquivo por check; a origem é campo) · áreas: '
    + "<code>docs/mapa/dados/areas-de-checks.toml</code></div>"
    + `<header><h1>Checks</h1><p class="lede">${lede}</p></header>`
    + `<details class="checksbox"><summary>Resumo por área: ${esc(PRODUCT)} (portados e previstos) × concorrentes</summary>` + checksSummaryTable() + "</details>"
    + calibrationTable()
    + '<div class="finder" role="search" aria-label="Buscar checks"><label for="c-search">Buscar</label>'
    + `<input id="c-search" type="search" placeholder="${esc(CONFIG.checks_busca)}" autocomplete="off">`
    + `<label for="c-area">Área</label><span class="combo"><select id="c-area"><option value="">Todas</option>${areaOptions}</select></span>`
    + '<label for="c-origin">Origem</label><span class="combo"><select id="c-origin"><option value="">Todas</option>'
    + `${originOptions}</select></span>`
    + '<label for="c-feature">Funcionalidade</label><span class="combo"><select id="c-feature"><option value="">Todas</option>'
    + [...CHECKS_OF_FEATURE.keys()].map((f) => `<option value="${f}">${esc(FEATURE[f].nome)}</option>`).join("")
    + '</select></span><span class="count" id="c-count"></span></div>'
    + '<div class="scroller"><table><thead><tr><th scope="col" class="fcol"><span class="cn">Check</span></th>'
    + `<th scope="col" class="icol"><span class="cn">Estágio no ${esc(PRODUCT)}</span></th>`
    + `${matrixHead()}</tr></thead><tbody>${rows.join("")}</tbody></table></div></section>`;
}

/** Every report of every pain, for the 'Ver fontes' dialog (embedded once; the dialog is filled on click). */
function sourcesJson() {
  const keys = ["evidencia", "fonte_url", "fonte_tipo", "data", "perfil", "tamanho_site", "severidade"];
  const payload = new Map([...PAINS.entries()].map(([p, pain]) => [p, new Map([["dor", pain.dor],
    ["relatos", pain.records.map((r) => new Map(keys.map((k) => [k, r[k] ?? ""])))]])]));
  return pyJson(payload).replaceAll("</", "<\\/");
}

function markdownSections() {
  const nav = [], sections = [];
  for (const page of MAP.pages) {
    nav.push(`<a href="#${page.id}" data-page="${page.id}"><b>${esc(page.titulo)}</b><span>${esc(page.subtitulo)}</span></a>`);
    if (page.id === "provas") { sections.push(proofsPage()); continue; }
    const text = GENERATED_MARKDOWN[page.arquivo] || readText(path.join(REPO, page.arquivo));
    const prefix = page.id === "diferenciais" ? differentialsSection() : "";
    if (page.arquivo === "docs/produtos.md") {
      // tabs: overview (generated table + common features + the prose) and one tab per product
      const cut = text.indexOf("\n");
      const title = cut < 0 ? text : text.slice(0, cut), rest = cut < 0 ? "" : text.slice(cut + 1);
      const body = renderMarkdown(title) + productsTabs().replace("{{PROSE}}", () => renderMarkdown(rest));
      sections.push(`<section class="page doc wide" id="${page.id}" hidden><div class="src">fonte: `
        + `<code>docs/mapa/dados/produtos.toml</code> + <code>${page.arquivo}</code></div>${body}</section>`);
      continue;
    }
    const wide = prefix ? " wide" : "";
    const source = prefix ? "docs/mapa/dados/ (funcionalidades, frases, provas) + " + page.arquivo : page.arquivo;
    const body = prefix + renderMarkdown(prefix ? text.replace(/^# .*\n/, "") : text);
    sections.push(`<section class="page doc${wide}" id="${page.id}" hidden><div class="src">fonte: <code>${source}</code></div>${body}</section>`);
  }
  return [nav, sections];
}

function renderPage() {
  const [groupOptions, painOptions] = filterOptions();
  let [nav, sections] = markdownSections();
  nav = ['<a href="#funcionalidades" data-page="funcionalidades"><b>Funcionalidades</b><span>Matriz por módulo × concorrentes e roadmap</span></a>',
    ...(PAINS_FILE ? [`<a href="#dores" data-page="dores"><b>Dores do mercado</b><span>${PAINS.size} dores, ${OPEN_GAPS.length} lacunas abertas</span></a>`] : []),
    ...(HAS_CHECKS ? [`<a href="#checks" data-page="checks"><b>Checks</b><span>${MAP.checks.length} checks, um arquivo cada</span></a>`] : []), ...nav];
  const checksBlock = HAS_CHECKS ? ("<details class=\"checksbox\"><summary>Checks: " + MAP.checks.length + " catalogados, consolidado por área (o detalhe de cada um fica na página Checks)</summary>"
    + checksSummaryTable() + '<p class="note"><a href="#checks" data-page-link="checks">Abrir a página Checks</a></p></details>') : "";
  const replacements = [
    ["{{HEAD}}", matrixHead()], ["{{ROWS}}", matrixRows()], ["{{SUMMARY}}", stageSummary()],
    ["{{DIFFS}}", String(MAP.features.filter((f) => f.diferencial).length)], ["{{STAR}}", ICONS.star],
    ["{{GROUP_OPTIONS}}", groupOptions], ["{{PRODUCT_OPTIONS}}", PRODUCT_OPTIONS], ["{{PAIN_OPTIONS}}", painOptions], ["{{NAV}}", nav.join("\n")],
    ["{{CHECKS_BLOCK}}", checksBlock], ["{{PRODUCT}}", esc(PRODUCT)], ["{{UPDATED}}", esc(CONFIG.atualizado ?? "")],
    ["{{SECTIONS}}", (PAINS_FILE ? painsPage() + "\n" : "") + (HAS_CHECKS ? checksPage() + "\n" : "") + sections.join("\n")],
    ["{{SOURCES_JSON}}", sourcesJson()],
    ["{{WARNINGS}}", WARNINGS.length ? '<div class="warnings"><b>Revisar (avisos do gerador)</b><ul>' + WARNINGS.map((w) => `<li>${esc(w)}</li>`).join("") + "</ul></div>" : ""],
  ];
  let page = readText(path.join(HERE, "map_template.html"));
  for (const [marker, value] of replacements) page = page.replaceAll(marker, () => value);
  if (page.includes("{{")) fail("marcador do modelo sem substituir: " + page.slice(page.indexOf("{{"), page.indexOf("{{") + 30));
  return noticeHtmlComment() + page;
}

// ---------- derived SQL copy

/** .cache/mapa.sqlite: a derived copy for ad-hoc SQL across features, pains, proofs, pitch and facts. Rebuilt every run, never in git.
 * node:sqlite (Node >= 22.5) is loaded only here, so `--check` runs on any Node. */
async function writeQueryDatabase(file) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    fail(`node:sqlite não existe neste Node (${process.version}); use Node >= 22.5 para gerar .cache/mapa.sqlite`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE coluna(id TEXT PRIMARY KEY, nome TEXT, descricao TEXT, proprio INT);
    CREATE TABLE funcionalidade(id TEXT PRIMARY KEY, grupo TEXT, nome TEXT, estagio TEXT, diferencial INT, escopo TEXT, nota TEXT);
    CREATE TABLE cobertura(funcionalidade TEXT, coluna TEXT, codigo TEXT);
    CREATE TABLE dor(id TEXT PRIMARY KEY, dor TEXT, tema TEXT, relatos INT, fontes INT, severidade INT);
    CREATE TABLE relato(dor TEXT, evidencia TEXT, fonte_url TEXT, fonte_tipo TEXT, data TEXT, perfil TEXT, severidade INT);
    CREATE TABLE funcionalidade_dor(funcionalidade TEXT, dor TEXT);
    CREATE TABLE prova(id TEXT PRIMARY KEY, medida TEXT, valor TEXT, condicao TEXT, status TEXT, fonte TEXT, ambiente TEXT);
    CREATE TABLE prova_funcionalidade(prova TEXT, funcionalidade TEXT);
    CREATE TABLE frase(id TEXT PRIMARY KEY, texto TEXT, hoje TEXT, quando TEXT, cuidado TEXT);
    CREATE TABLE frase_funcionalidade(frase TEXT, funcionalidade TEXT);
    CREATE TABLE frase_prova(frase TEXT, prova TEXT);
    CREATE TABLE fato(id TEXT PRIMARY KEY, concorrente TEXT, fato TEXT, tipo TEXT, confianca TEXT, fonte TEXT);
    CREATE TABLE fato_funcionalidade(fato TEXT, funcionalidade TEXT);
    CREATE TABLE fato_dor(fato TEXT, dor TEXT);
    CREATE TABLE checagem(id TEXT PRIMARY KEY, nome TEXT, area TEXT, origem TEXT, estagio TEXT, funcionalidade TEXT, rotulo_sf TEXT, tipo TEXT, vagas INT, arquivo TEXT);
    CREATE TABLE checagem_cobertura(checagem TEXT, coluna TEXT, codigo TEXT);
    CREATE TABLE referencia(id TEXT PRIMARY KEY, titulo TEXT, url TEXT, tipo TEXT, base TEXT);
    CREATE TABLE produto(id TEXT PRIMARY KEY, nome TEXT, coluna TEXT, resumo TEXT, o_que_e TEXT, para_quem TEXT, modelo TEXT);
  `);
  const insert = (table, ...values) => db.prepare(`INSERT INTO ${table} VALUES (${values.map(() => "?").join(",")})`).run(...values);
  const int = (value) => BigInt(Math.trunc(Number(value))); // INT columns: bind as integers, like Python's int
  for (const c of MAP.columns) insert("coluna", c.id, c.nome, c.descricao, int(c.proprio));
  for (const f of MAP.features) {
    insert("funcionalidade", f.id, f.grupo, f.nome, f.estagio, int(f.diferencial), f.escopo, f.nota ?? "");
    for (const [c, code] of entries(f.cobertura)) insert("cobertura", f.id, c, code);
    for (const d of f.dores ?? []) insert("funcionalidade_dor", f.id, d);
  }
  for (const [painId, p] of PAINS) {
    insert("dor", painId, p.dor, p.tema, int(p.reports), int(p.sources.size), int(p.severity));
    for (const r of p.records) insert("relato", painId, r.evidencia, r.fonte_url, r.fonte_tipo, r.data, r.perfil, int(r.severidade));
  }
  for (const p of MAP.proofs) {
    insert("prova", p.id, p.medida, p.valor, p.condicao, p.status, p.fonte, p.ambiente);
    for (const f of p.funcionalidades) insert("prova_funcionalidade", p.id, f);
  }
  for (const p of MAP.phrases) {
    insert("frase", p.id, p.texto, p.hoje ?? "", p.quando, p.cuidado ?? "");
    for (const f of p.funcionalidades) insert("frase_funcionalidade", p.id, f);
    for (const pr of p.provas ?? []) insert("frase_prova", p.id, pr);
  }
  for (const f of MAP.facts) {
    insert("fato", f.id, f.concorrente, f.fato, f.tipo, f.confianca, f.fonte);
    for (const x of f.funcionalidades ?? []) insert("fato_funcionalidade", f.id, x);
    for (const x of f.dores ?? []) insert("fato_dor", f.id, x);
  }
  for (const p of MAP.products) insert("produto", p.id, p.nome, p.coluna ?? "", p.resumo, p.o_que_e, p.para_quem, p.modelo);
  for (const c of MAP.checks) {
    insert("checagem", c.id, c.nome, c.area, c.origin_tool, c.estagio, c.funcionalidade, c.rotulo_sf ?? "", c.tipo ?? "normal", int(c.vagas ?? 0), c.arquivo);
    for (const [k, v] of entries(c.cobertura)) insert("checagem_cobertura", c.id, k, v);
  }
  for (const r of MAP.references) insert("referencia", r.id, r.titulo, r.url, r.tipo, r.base);
  db.close();
}

// ---------- write or check

const OUTPUTS = [[PAGE_FILE, renderPage()], [INDEX_FILE, INDEX_MARKDOWN], [PROOFS_FILE, PROOFS_MARKDOWN]];
if (process.argv.includes("--check")) {
  const stale = OUTPUTS.filter(([name, text]) => !isFile(path.join(REPO, name)) || readText(path.join(REPO, name)) !== text).map(([name]) => name);
  if (stale.length) fail("desatualizado em relação a docs/mapa/dados: " + stale.join(", ") + " (rode o gerador e commite)");
  console.log("mapa em dia:", OUTPUTS.map(([name]) => name).join(", "));
} else {
  for (const [name, text] of OUTPUTS) {
    fs.mkdirSync(path.dirname(path.join(REPO, name)), { recursive: true });
    fs.writeFileSync(path.join(REPO, name), text);
    console.log(name, cpLen(text));
  }
  await writeQueryDatabase(path.join(REPO, ".cache/mapa.sqlite"));
  console.log(".cache/mapa.sqlite (derivado, fora do git)");
}

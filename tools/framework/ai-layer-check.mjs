// Validator of the canonical AI LAYER (`.ai/`) — ADR-019 rev. 2 (SOF-4/SEG-844).
//
// Two proofs:
//  1) DRIFT — runs `rulesync generate --check` over `.ai/` and compares with the
//     versioned outputs (`AGENTS.md`, `CLAUDE.md`, `.claude/skills/**`,
//     `.agents/skills/**`, `.opencode/skills/**`). Any difference fails,
//     naming each file and telling one to run `task ai:generate`. Editing a generated
//     output by hand = fail.
//  2) STRUCTURE — `.ai/rules/*.md` with exactly one `root: true` rule per
//     target; each `.ai/skills/*/SKILL.md` with `name`/`description` in the frontmatter;
//     `.ai/VERSION` SemVer; `.ai/memory/` exists. (The `skills/{project,
//     vendor}` tree of farmega.v2 is no longer required — it is the ADR-019 proportion.)
//
// GLOBAL TOOLING (lives in tools/, NOT under hub/ — hub is the APP).
// Usage: node tools/framework/ai-layer-check.mjs [--root <dir>] [--json]
//   Without the flag = repo root. Exits 0 when the layer is intact and 1 when there is
//   drift or any mandatory piece is missing — it is a gate, not a report.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { jsRuntime } from "./tars-runtime.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const AI = ".ai";

// `rulesync.jsonc` targets — the drift proof runs with the SAME list (and the
// same features), otherwise the comparison is not the translation the repo versions.
export const TARGETS = ["claudecode", "codexcli", "opencode"];
export const FEATURES = ["rules", "skills"];

// The expected NORMATIVE order: each item must match in sequence in the README. If
// someone renumbers/reorders the ladder, the validator reports it (the precedence is the
// contract, not loose text).
export const PRECEDENCE = [
  ".ai/rules/*.md",
  ".ai/governance/*.md",
  ".ai/skills/*/SKILL.md",
  ".ai/memory/README.md",
];

const read = (root, rel) => {
  try {
    return fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    return null;
  }
};

/** Extracts the items of a numbered list ("1. x") in file order. */
export function numberedItems(md) {
  const out = [];
  for (const line of md.split("\n")) {
    const m = line.match(/^\s*\d+\.\s+(.*\S)\s*$/);
    // Drops the backtick and the parenthetical note after the path (e.g. " (raiz)",
    // " — ponte gerada"); what the ladder compares is the PATH, not the prose.
    if (m) out.push(m[1].replace(/`/g, "").replace(/\s+[(—–].*$/, "").replace(/\s+\s.*$/, "").trim());
  }
  return out;
}

/** Simple YAML frontmatter: returns the top-level keys (no external parser). */
const frontmatter = (md) => {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const keys = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*\S)\s*$/);
    if (kv) keys[kv[1]] = kv[2];
  }
  return keys;
};

/** Validates the STRUCTURE (without touching a subprocess). Returns the errors. */
export function validateStructure(root = REPO) {
  const errs = [];
  const aiDir = path.join(root, AI);

  if (!fs.existsSync(aiDir)) return [`falta ${AI}/`];

  const version = read(root, `${AI}/VERSION`);
  if (version === null) errs.push(`falta ${AI}/VERSION`);
  // Full SemVer (X.Y.Z or X.Y.Z-prerelease): the extraction is born at `0.0.1-dev.N`
  // (versionamento-de-extracao doctrine), so the pre-release is also valid.
  else if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?\s*$/.test(version))
    errs.push(`${AI}/VERSION nao e SemVer (esperado X.Y.Z ou X.Y.Z-dev.N)`);

  if (!fs.existsSync(path.join(root, `${AI}/memory`))) errs.push(`falta ${AI}/memory/`);

  // Rules: each `.ai/rules/*.md` needs `root: true` and `targets`; and each
  // target declared in TARGETS must have EXACTLY one root rule covering it.
  const rulesDir = path.join(root, `${AI}/rules`);
  const ruleFiles = fs.existsSync(rulesDir) ? fs.readdirSync(rulesDir).filter((f) => f.endsWith(".md")) : [];
  if (ruleFiles.length === 0) errs.push(`falta ${AI}/rules/*.md (nenhuma regra)`);
  const covered = new Map(TARGETS.map((t) => [t, 0]));
  for (const f of ruleFiles) {
    const fm = frontmatter(read(root, `${AI}/rules/${f}`) ?? "");
    // `root: false` is a declared support rule (`ambiente.md`): it does not count as the target's root.
    if (fm?.root === "false") continue;
    if (!fm || fm.root !== "true") {
      errs.push(`${AI}/rules/${f} sem "root: true" no frontmatter`);
      continue;
    }
    const targets = (fm.targets ?? "").replace(/[[\]"]/g, "").split(",").map((s) => s.trim()).filter(Boolean);
    if (targets.length === 0) errs.push(`${AI}/rules/${f} sem "targets" no frontmatter`);
    for (const t of targets) {
      if (!covered.has(t)) errs.push(`${AI}/rules/${f} aponta alvo desconhecido "${t}"`);
      else covered.set(t, covered.get(t) + 1);
    }
  }
  for (const [t, n] of covered) {
    if (n !== 1) errs.push(`alvo "${t}": esperado exatamente 1 regra root, veio ${n}`);
  }

  // Skills: each `.ai/skills/*/SKILL.md` with `name` and `description`.
  const skillsDir = path.join(root, `${AI}/skills`);
  const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).filter((d) => fs.existsSync(path.join(skillsDir, d, "SKILL.md"))) : [];
  if (skills.length === 0) errs.push(`falta ${AI}/skills/*/SKILL.md`);
  for (const s of skills) {
    const fm = frontmatter(read(root, `${AI}/skills/${s}/SKILL.md`) ?? "");
    if (!fm) errs.push(`${AI}/skills/${s}/SKILL.md sem frontmatter`);
    else {
      if (!fm.name) errs.push(`${AI}/skills/${s}/SKILL.md sem "name"`);
      if (!fm.description) errs.push(`${AI}/skills/${s}/SKILL.md sem "description"`);
    }
  }

  // Precedence ladder: README and source-of-truth number the SAME order.
  const readme = read(root, `${AI}/README.md`);
  if (readme === null) errs.push(`falta ${AI}/README.md`);
  else {
    if (!/nada normativo (vive )?fora de/i.test(readme)) {
      errs.push(`${AI}/README.md sem a regra "nada normativo fora de .ai/"`);
    }
    const got = numberedItems(readme);
    PRECEDENCE.forEach((want, i) => {
      if (got[i] !== want) errs.push(`precedencia: item ${i + 1} esperado "${want}", veio "${got[i] ?? "<vazio>"}"`);
    });
  }

  const sot = read(root, `${AI}/governance/source-of-truth.md`);
  if (sot !== null) {
    const got = numberedItems(sot);
    PRECEDENCE.forEach((want, i) => {
      if (got[i] !== want) errs.push(`source-of-truth: item ${i + 1} esperado "${want}", veio "${got[i] ?? "<vazio>"}"`);
    });
  }

  return errs;
}

/**
 * DRIFT proof: runs `rulesync generate --check` with the repo config and
 * returns the errors. rulesync 25's `--check` exits 1 without printing when it runs
 * under vitest, so the verdict is the BYTE: we generate in a disposable copy of the repo
 * (same tree, same targets) and compare with the versioned outputs.
 */
export function validateDrift(root = REPO) {
  const bin = path.join(root, "node_modules/rulesync/dist/cli/index.js");
  if (!fs.existsSync(bin)) return [`rulesync ausente em node_modules — rode bun install`];

  // The outputs rulesync writes in the repo (versioned): AGENTS.md/CLAUDE.md and
  // `.claude|.agents|.opencode/skills/**`. List assembled BEFORE generating in the copy.
  const tracked = generatedFiles(root);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-layer-drift-"));
  try {
    // Minimal copy: the input source (.ai/), the package.json (rulesync reads the
    // version) and the config. Without the original .git/.claude, the output is born clean.
    for (const rel of [AI, "package.json", "rulesync.jsonc"]) {
      const src = path.join(root, rel);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(tmp, rel), { recursive: true });
    }
    // rulesync is a Node CLI: what runs its `.js` is a REAL JS runtime, not
    // `process.execPath` (which in the compiled Tars binary is `tars` itself — Incident).
    const rt = jsRuntime() ?? { cmd: "node", env: {} };
    const res = spawnSync(
      rt.cmd,
      [bin, "generate", "--input-roots", AI, "--targets", TARGETS.join(","), "--features", FEATURES.join(",")],
      { cwd: tmp, encoding: "utf8", timeout: 180_000, env: { ...process.env, ...rt.env } },
    );
    if (res.status !== 0) {
      return [`rulesync generate falhou (exit ${res.status})`, `rode task ai:generate e encene as saidas geradas (nao editar a mao)`];
    }

    const errs = [];
    for (const rel of tracked) {
      const fresh = read(tmp, rel);
      if (fresh === null) continue; // the source no longer generates this file → drift below
      const cur = read(root, rel);
      if (cur !== fresh) errs.push(`saida gerada divergente da fonte .ai/: ${rel}`);
    }
    if (errs.length) errs.push(`rode task ai:generate e encene as saidas geradas (nao editar a mao)`);
    return errs;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The generated outputs the repo versions (what the gate compares). */
export function generatedFiles(root = REPO) {  const files = ["AGENTS.md", "CLAUDE.md"];
  for (const dir of [".claude/skills", ".agents/skills", ".opencode/skills"]) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else files.push(path.relative(root, p));
      }
    };
    walk(abs);
  }
  return files;
}

/**
 * SEG-869: BOOT BUDGET — estimates the token cost (characters/4, the owner's
 * proportion) of the files the agent reads at boot and fails above the ceiling.
 * Reads `.ai/boot-budget.json` (`{"arquivos": [...], "teto_tokens": N}`); a
 * missing file counts 0 (the name already shows in the table).
 * Returns { linhas, errors, maior }: `linhas` is the table ready for the CLI.
 */
export function validateBootBudget(root = REPO) {
  const budget = JSON.parse(read(root, path.join(AI, "boot-budget.json")) ?? "{}");
  const arquivos = budget.arquivos ?? [];
  const teto = budget.teto_tokens ?? 0;
  const linhas = [];
  let total = 0;
  let maior = "";
  let maiorTok = -1;
  for (const rel of arquivos) {
    const md = read(root, rel);
    const tok = md === null ? 0 : Math.ceil(md.length / 4);
    total += tok;
    if (tok > maiorTok) { maiorTok = tok; maior = rel; }
    linhas.push(`${String(tok).padStart(6)} tok  ${rel}`);
  }
  linhas.push(`${String(total).padStart(6)} tok  TOTAL (teto ${teto})`);
  const errors = total > teto ? [`boot budget: ${total} tokens acima do teto ${teto} (maior: ${maior}, ${maiorTok} tokens)`] : [];
  return { linhas, errors, maior, total };
}

/** Validates structure + drift. */
export function validate(root = REPO) {
  return [...validateStructure(root), ...validateDrift(root)];
}

// CLI — only runs when executed directly (the test imports the functions above).
// Same guard as `ai-memory.mjs`: under `bun build --compile` every embedded module answers the
// entrypoint's `import.meta.url`, so `isMain` would become true when merely IMPORTING this
// module — `TARS_AS_MODULE` (set by `tars.mjs`) turns off the auto-run when we are a library.
const isMain = !process.env.TARS_AS_MODULE && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2);
  const rootIdx = argv.indexOf("--root");
  const root = rootIdx >= 0 ? path.resolve(argv[rootIdx + 1]) : REPO;
  const base = argv.includes("--no-drift") ? validateStructure(root) : validate(root);
  const budget = validateBootBudget(root);
  const errs = [...base, ...budget.errors];
  if (argv.includes("--json")) {
    console.log(JSON.stringify({ ok: errs.length === 0, root, errors: errs, boot: budget.linhas }, null, 2));
  } else if (errs.length === 0) {
    console.log(budget.linhas.join("\n"));
    console.log(`ai-layer-check: OK (estrutura + drift + boot) — ${path.relative(REPO, root) || "."}`);
  } else {
    console.error(budget.linhas.join("\n"));
    console.error(`ai-layer-check: ${errs.length} erro(s) em ${path.relative(REPO, root) || "."}`);
    for (const e of errs) console.error(`  - ${e}`);
  }
  process.exit(errs.length === 0 ? 0 : 1);
}

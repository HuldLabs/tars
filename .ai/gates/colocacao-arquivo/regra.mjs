// colocacao-arquivo — the placement MATRIX (`familia -> allowed`) as a portable RULE.
//
// B1.1 and B1.2 of the 14/10 release plan. Until now the rule existed in TWO places the
// catalog could not reach: the `config/file_placement.toml` matrix (which only segtools has) and
// `tools/framework/layout-check.mjs` (which reads a FIXED repo path). The catalog was left without
// the doctrine — it was the "biggest hole". Here the rule becomes a MODULE: the matrix comes in as data
// (`--matriz`) and the judged files come from the consumer (staged, by default).
//
//   B1.1 — the MATRIX is the gate. Family -> `allowed`; the TOML order is the author's (the most
//          specific before the broad one). What matches no family is `nao-classificado` and
//          BLOCKS: the matrix has to stay COMPLETE — a new file without a family is a hole,
//          not a permission.
//
//   B1.2 — the GLOBAL path (`tools/ packages/ config/ .ai/ docs/ themes/ modules/`…) never
//          lives under the APP (`apps/<app>/`). A global path is the framework's: it is born at the root and the
//          app only CONSUMES it. `forbidden` already expresses this in the family; this module charges the
//          GENERAL form, with the app root coming via `--app` (default `apps/`), so the defect
//          does not depend on someone remembering to write the family.
//
// FAIL-CLOSED: without a matrix, unreadable matrix, empty matrix or no git, the gate FAILS saying
// that it did NOT judge. "Nothing to check" never becomes "all is well" (B2.3).

import path from "node:path";

/** Roots that B1.2 never lets into the app: what is GLOBAL in the framework. */
export const RAIZES_GLOBAIS = [
  "tools/",
  "packages/",
  "config/",
  ".ai/",
  "docs/",
  "themes/",
  "modules/",
  ".githooks/",
  ".devcontainer/",
  "secrets/",
];

/**
 * Reads the matrix. The TOML is parsed in the subset the matrix uses (`[[family]]` + scalar
 * pair or string array, including multiline) — a parser dependency only to
 * read `nome = ["a", "b"]` would be weight without function.
 * Returns the list of families IN FILE ORDER. A line that does not match becomes noise and the
 * caller decides (the gate reads the text again and fails if there is a `[[family]]` without `name`).
 */
export function parseMatriz(texto) {
  const familias = [];
  let atual = null;
  let acumulando = null; // key whose multiline array is open

  for (const linha of String(texto ?? "").split(/\r?\n/)) {
    const limpa = linha.replace(/#.*$/, "");
    if (acumulando) {
      // Closes the array on the line where `]` appears (the matrix writes one item per line).
      const fim = limpa.indexOf("]");
      if (fim >= 0) {
        atual[acumulando].push(...parseItens(limpa.slice(0, fim)));
        acumulando = null;
      } else {
        atual[acumulando].push(...parseItens(limpa));
      }
      continue;
    }
    if (!limpa.trim()) continue;
    if (/^\s*\[\[family\]\]\s*$/.test(limpa)) {
      atual = {};
      familias.push(atual);
      continue;
    }
    if (!atual) continue;
    const m = limpa.match(/^\s*([A-Za-z_-]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const chave = m[1];
    const bruto = m[2].trim();
    if (bruto.startsWith("[")) {
      const fim = bruto.indexOf("]", 1);
      if (fim >= 0) {
        atual[chave] = parseItens(bruto.slice(1, fim));
      } else {
        atual[chave] = parseItens(bruto.slice(1));
        acumulando = chave;
      }
      continue;
    }
    if (bruto === "true" || bruto === "false") atual[chave] = bruto === "true";
    else atual[chave] = bruto.replace(/^["']|["']$/g, "");
  }
  return familias.filter((f) => typeof f.name === "string" && f.name);
}

/** Items of a TOML array on one line: `"a", "b"` (single or double quotes) → ['a','b']. */
function parseItens(trecho) {
  const itens = [];
  for (const m of String(trecho).matchAll(/"([^"]*)"|'([^']*)'/g)) itens.push(m[1] ?? m[2]);
  return itens;
}

/** Classifies ONE relative path (posix) against the matrix. Pure: the test needs no disk. */
export function classify(familias, rel) {
  const base = path.posix.basename(rel);
  for (const fam of familias) {
    if (!casa(fam, rel, base)) continue;
    // `allowed` ABSENT = no location limit (only `forbidden` rules); `allowed = []` is
    // the way to say `forbidden everywhere` (segtools' `core-in-app` uses it this way).
    // Confusing the two turned `rootFile = true` (which does not declare `allowed`) into a
    // family that failed EVERYTHING.
    const allowed = fam.allowed;
    const forbidden = fam.forbidden ?? [];
    const proibido = forbidden.some((p) => rel.startsWith(p));
    const fora = Array.isArray(allowed) && !allowed.some((p) => rel.startsWith(p));
    if (proibido || fora) {
      return {
        family: fam.name,
        severity: fam.severity ?? "block",
        error:
          `familia '${fam.name}' no LOCAL errado` +
          (proibido ? ` (proibido em '${forbidden.join(", ")}')` : "") +
          (fora ? ` (permitido: '${allowed.join(", ")}')` : ""),
      };
    }
    return { family: fam.name, severity: fam.severity ?? "block", error: null };
  }
  return {
    family: null,
    severity: "block",
    error: "nao-classificado (adicione uma familia a matriz de colocacao de arquivo)",
  };
}

function casa(fam, rel, base) {
  const checks = [];
  if (fam.paths) checks.push(fam.paths.some((p) => rel.startsWith(p)));
  if (fam.ext) checks.push(fam.ext.some((e) => base.endsWith(e)));
  if (fam.nameBase) checks.push(fam.nameBase.includes(base.replace(/\.[^.]+$/, "")));
  if (fam.namePrefix) checks.push(fam.namePrefix.some((p) => base.startsWith(p)));
  if (fam.nameSuffix) checks.push(fam.nameSuffix.some((s) => base.endsWith(s)));
  if (fam.rootFile) checks.push(!rel.includes("/"));
  return checks.length > 0 && checks.every(Boolean);
}

/**
 * B1.2 — the GLOBAL path under the APP root. `app` is the root declared by the consumer
 * (default `apps/`): a path inside it that starts again with a global root FAILS.
 */
export function julgaGlobalSobApp(rel, app = "apps/") {
  const prefixo = app.endsWith("/") ? app : app + "/";
  if (!rel.startsWith(prefixo)) return null;
  const partes = rel.slice(prefixo.length).split("/").filter(Boolean);
  // `apps/<app>/<global-root>/...`: the first segment is the app, the second the global root.
  const dentro = partes.slice(1).join("/");
  const achou = RAIZES_GLOBAIS.find((r) => dentro === r.slice(0, -1) || dentro.startsWith(r));
  if (!achou) return null;
  return {
    family: "global-sob-app",
    severity: "block",
    error:
      `familia 'global-sob-app' no LOCAL errado (B1.2): '${achou}' e' caminho GLOBAL do framework ` +
      `e nao mora sob '${app}' — o app CONSOME o global, nunca o hospeda`,
  };
}

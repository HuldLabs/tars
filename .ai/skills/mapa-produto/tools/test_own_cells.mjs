// Regression test (21/10): an own column never says 'Tem' or 'Parcial' for a feature or a check that is not proved.
//
// Run from the repo root after the build: node .ai/skills/mapa-produto/tools/test_own_cells.mjs   (exit != 0 on failure; skill mapa-produto)
import fs from "node:fs";
import path from "node:path";

const page = fs.readFileSync(path.join(process.cwd(), "docs", "mapa-funcionalidades.html"), "utf8").replace(/\r\n?/g, "\n");
const failures = [];
for (const row of page.match(/<tr id="(?:f|c)-[^"]+"[^>]*>.*?<\/tr>/gs) ?? []) {
  const rowId = /id="([^"]+)"/.exec(row)[1];
  const proved = row.includes("s-med-live") || /<td class="st"><span class="s-med">/.test(row);
  if (!proved && /class="c (tem|parc) kerr"/.test(row)) failures.push(rowId);
}
if (failures.length) {
  console.error(`FAIL: ${failures.length} linhas sem prova com 'Tem'/'Parcial' numa coluna própria: [${failures.slice(0, 5).map((f) => `'${f}'`).join(", ")}]`);
  process.exit(1);
}
const rows = (page.match(/<tr id="(?:f|c)-/g) ?? []).length;
console.log(`ok: ${rows} linhas; nenhuma coluna própria diz 'Tem' sem prova`);

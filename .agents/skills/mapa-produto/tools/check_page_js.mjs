// Parses every inline <script> of the generated map page (a syntax error would leave the page without filters, silently).
// Run from the repo root: node .ai/skills/mapa-produto/tools/check_page_js.mjs   (also called by the skill mapa-produto after each build)
import { readFileSync } from "node:fs";

const page = readFileSync(`${process.cwd()}/docs/mapa-funcionalidades.html`, "utf8");
const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
for (const [index, source] of scripts.entries()) {
  try {
    new Function(source);
  } catch (error) {
    console.error(`FAIL mapa: script ${index + 1} não compila: ${error.message}`);
    process.exit(1);
  }
}
console.log(`js ok: ${scripts.length} script(s)`);

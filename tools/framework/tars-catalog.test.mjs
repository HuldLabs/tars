import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AREAS, avaliar, lerDecisoes, markdown, migrateDecisions, recusaInvalida, resumo } from "./tars-catalog.mjs";
import { AREAS as SYNC_AREAS } from "./tars-sync.mjs";

describe("tars catalog", () => {
  const itens = [
    { area: "gates", item: "gitleaks", resumo: "a" },
    { area: "gates", item: "healthcheck", resumo: "b" },
    { area: "guards", item: "prod", resumo: "c" },
  ];
  it("classifica adotado, recusado e pendente", () => {
    const r = avaliar(itens, { gates: { "pre-commit": ["gitleaks"] } }, { "gates/healthcheck": { because: "repo sem servico nenhum" } });
    expect(r.map((i) => i.estado)).toEqual(["adotado", "recusado", "pendente"]);
    expect(r[1].porque).toBe("repo sem servico nenhum");
  });
  it("resumo prefere a description do frontmatter", () => {
    expect(resumo("---\ndescription: faz x\n---\n# t\ntexto")).toBe("faz x");
  });
  it("markdown lista por area", () => {
    expect(markdown(itens)).toContain("| `gitleaks` | a |");
  });
  it("agent_gates conta como adotado", () => {
    expect(avaliar(itens, { agentGates: ["healthcheck"] })[1].estado).toBe("adotado");
  });
  it("evaluates every area the sync copies", () => {
    expect(AREAS.map((a) => a.area).sort()).toEqual([...SYNC_AREAS].sort());
  });
  it("a refusal is bound to the card it was decided on", () => {
    const item = { ficha: "abc" };
    expect(recusaInvalida(item, { because: "motivo com mais de vinte letras", card: "abc" })).toBe(null);
    expect(recusaInvalida(item, { because: "motivo com mais de vinte letras", card: "old" })).toMatch(/mudou/);
    expect(recusaInvalida(item, { because: "motivo com mais de vinte letras" })).toMatch(/hash/);
    expect(recusaInvalida(item, { because: "curto", card: "abc" })).toMatch(/20/);
  });

  it("refuses the old file and the Portuguese keys; --migrate keeps every value and is idempotent", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-decisions-"));
    try {
      fs.mkdirSync(path.join(dir, ".ai"));
      fs.writeFileSync(path.join(dir, ".ai/catalogo-decisoes.json"), JSON.stringify({ "gates/x": { porque: "no service here", ficha: "abc" }, "adopt/y": { porque: "why", evidencia: "a.md" } }));
      expect(() => lerDecisoes(dir)).toThrow(/--migrate/);
      expect(migrateDecisions(dir)).toBe(2);
      const want = { "gates/x": { because: "no service here", card: "abc" }, "adopt/y": { because: "why", evidence: "a.md" } };
      expect(lerDecisoes(dir)).toEqual(want);
      migrateDecisions(dir);
      expect(lerDecisoes(dir)).toEqual(want);
      fs.writeFileSync(path.join(dir, ".ai/catalog-decisions.json"), JSON.stringify({ "gates/x": { porque: "z" } }));
      expect(() => lerDecisoes(dir)).toThrow(/gates\/x/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

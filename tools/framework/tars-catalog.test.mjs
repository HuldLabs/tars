import { describe, expect, it } from "vitest";
import { AREAS, avaliar, markdown, recusaInvalida, resumo } from "./tars-catalog.mjs";
import { AREAS as SYNC_AREAS } from "./tars-sync.mjs";

describe("tars catalog", () => {
  const itens = [
    { area: "gates", item: "gitleaks", resumo: "a" },
    { area: "gates", item: "healthcheck", resumo: "b" },
    { area: "guards", item: "prod", resumo: "c" },
  ];
  it("classifica adotado, recusado e pendente", () => {
    const r = avaliar(itens, { gates: { "pre-commit": ["gitleaks"] } }, { "gates/healthcheck": { porque: "repo sem servico nenhum" } });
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
    expect(recusaInvalida(item, { porque: "motivo com mais de vinte letras", ficha: "abc" })).toBe(null);
    expect(recusaInvalida(item, { porque: "motivo com mais de vinte letras", ficha: "old" })).toMatch(/mudou/);
    expect(recusaInvalida(item, { porque: "motivo com mais de vinte letras" })).toMatch(/hash/);
    expect(recusaInvalida(item, { porque: "curto", ficha: "abc" })).toMatch(/20/);
  });
});

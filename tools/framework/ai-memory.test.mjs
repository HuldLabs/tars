import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { SCHEMA_KEYS, parseSchemaDoc, validateSchemaDoc, validateMemoryEntry, validateMemoryFile, addEntry, doctor, ensureLedger, entryIdentity, pickSurvivor, validateLedgerEntry, renderIndex, renderLedgerIndex, capIndexEntries, mergeFederated, mergeLayers, resolveBaseDir, loadTags, resolveTag, assertNotClobberingEmpty, assertCapNotZero, migrateKeys } from "./ai-memory.mjs";

// Gate da memoria operacional (regra sem teste = sugestao). Portado da ideia do
// contract test do Fabber, adaptado ao nosso schema reduzido. NEGATIVO (as regras
// disparam) + POSITIVO (o arquivo versionado satisfaz todas). Vive em tools/ (tooling
// global), nao sob hub/ (app).
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const exists = (rel) => fs.existsSync(path.join(repo, rel));
// Fixture do SCHEMA (R3: a memoria e' de cada projeto — o Tars e' catalogo e a
// memoria dele nasce vazia). O teste POSITIVO valida este arquivo, nao o store
// real, que hoje e' a memoria do segtools copiada (scope/source_refs alheios).
const memoryFixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "ai-memory-fixtures", "operational-memory.jsonl");
const base = { id: "mem-x", ts: "2026-09-25", scope: "hub", statement: "um fato suficientemente longo", durability: "durable", source_refs: ["AGENTS.md"], confidence: "high", validation_status: "verified" };

/** Escreve um .jsonl num diretorio temporario e devolve o caminho. */
function fixture(name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-"));
  const p = path.join(dir, name);
  fs.writeFileSync(p, content);
  return p;
}

describe("memoria operacional — POSITIVO (fixture + arquivo real se houver)", () => {
  it("a fixture satisfaz o schema (source_refs, enums, sem chave proibida)", () => {
    const { errors, count } = validateMemoryFile(memoryFixture);
    expect(errors, `fixture: ${count} linhas`).toEqual([]);
  });

  // O store do Tars nasce VAZIO (catalogo, nao projeto). So' e' julgado quando
  // tem conteudo proprio; o store herdado do segtools nao e' o gate do Tars.
  const realFile = path.join(repo, ".ai", "memory", "operational-memory.jsonl");
  const realHasContent = fs.existsSync(realFile) && fs.readFileSync(realFile, "utf8").trim().length > 0;

  it.skipIf(!realHasContent)("o store real (se nao vazio) tambem satisfaz o schema", () => {
    const { errors, count } = validateMemoryFile(realFile);
    expect(errors, `arquivo: ${count} linhas`).toEqual([]);
  });
});

describe("memoria operacional — NEGATIVO (as regras disparam)", () => {
  it("falta chave", () => { const e = { ...base }; delete e.source_refs; expect(validateMemoryEntry(e)).not.toEqual([]); });
  it("chave desconhecida", () => expect(validateMemoryEntry({ ...base, extra: 1 })).not.toEqual([]));
  it("id invalido", () => expect(validateMemoryEntry({ ...base, id: "nope" })).not.toEqual([]));
  it("source_refs vazio", () => expect(validateMemoryEntry({ ...base, source_refs: [] })).not.toEqual([]));
  it("source_ref inexistente", () => expect(validateMemoryEntry({ ...base, source_refs: ["docs/nao-existe.md"] }, { exists })).not.toEqual([]));
  it("enum invalido", () => expect(validateMemoryEntry({ ...base, validation_status: "maybe" })).not.toEqual([]));
  it("chave proibida (segredo/transcricao)", () => expect(validateMemoryEntry({ ...base, token: "x" })).not.toEqual([]));
  // AC-02 da SEG-5: a mensagem tem de NOMEAR o campo, senao o pre-commit so diz "invalido".
  it("nomeia o campo que falta", () => {
    const e = { ...base }; delete e.confidence;
    expect(validateMemoryEntry(e)).toContain("falta a chave 'confidence'");
  });
});

describe("memoria operacional — NEGATIVO (linha malformada, AC-01)", () => {
  const good = JSON.stringify(base);

  it("JSON invalido reprova nomeando a linha, sem derrubar o resto do arquivo", () => {
    const { errors, count } = validateMemoryFile(fixture("malformado.jsonl", `{"id": "mem-x", "ts":\n${good}\n`));
    expect(count).toBe(2);
    expect(errors.join("\n")).toMatch(/linha 1: JSON invalido/);
  });

  it("JSON valido que nao e objeto reprova em vez de estourar TypeError", () => {
    const { errors } = validateMemoryFile(fixture("nao-objeto.jsonl", `123\n${good}\n`));
    expect(errors.join("\n")).toMatch(/linha 1: entrada nao e um objeto JSON/);
  });

  it("a linha malformada nao contamina a linha boa", () => {
    // A fixture vive num tmpdir: a `source_refs` e' o proprio caminho (absoluto),
    // senao o `exists` do validateMemoryFile a julga contra a raiz do repo.
    const bom = fixture("bom.jsonl", "");
    const arquivo = fixture("misto.jsonl", `nao-e-json\n${JSON.stringify({ ...base, id: "mem-x", source_refs: [bom] })}\n`);
    const { errors } = validateMemoryFile(arquivo);
    expect(errors).toEqual([expect.stringMatching(/^linha 1: JSON invalido/)]);
  });
});

describe("memoria operacional — contrato doc x gate (AC-03)", () => {
  const readme = fs.readFileSync(path.join(repo, ".ai", "memory", "README.md"), "utf8");
  const docKeys = parseSchemaDoc(readme);

  it("o doc lista todos os campos do gate e nenhum a mais", () => {
    expect([...docKeys].sort()).toEqual([...SCHEMA_KEYS].sort());
    expect(validateSchemaDoc(readme)).toEqual([]);
  });

  it("cada campo documentado passa pelo validateMemoryEntry", () => {
    for (const k of docKeys) expect(validateMemoryEntry({ ...base, [k]: base[k] }), `campo documentado '${k}'`).toEqual([]);
  });

  it("o parser reprova campo documentado que o gate recusa (a guarda do AC-03)", () => {
    const md = "## Campos\n\n| Campo | Quem lê | Valor |\n| --- | --- | --- |\n| `id` | gate | x |\n| `expires_at` | ninguem | x |\n";
    expect(validateSchemaDoc(md)).toContain("campo documentado que o gate recusa: 'expires_at'");
  });

  it("o parser ignora a secao 'Campos recusados' (ela fala do que NAO e do schema)", () => {
    expect(docKeys).not.toContain("expires_at");
    expect(docKeys).not.toContain("kind");
  });
});

// SEG-862: add (identidade/duplicata/segredo), sobrevivente, ledger e doctor.
// KISS: 45 entradas — so' o hash de identidade e o rank de sobrevivente do farmega.v2.
describe("SEG-862 — add: duplicata e segredo", () => {
  const mem = (over = {}) => ({ ...base, ...over });
  const tmp = () => fixture("mem.jsonl", "");

  it("add grava e conta", () => {
    const f = tmp();
    const { count } = addEntry(mem({ id: "mem-aaa", source_refs: ["AGENTS.md"] }), { file: f });
    expect(count).toBe(1);
    expect(fs.readFileSync(f, "utf8").trim().split("\n")).toHaveLength(1);
  });

  it("recusa a duplicata EXATA (mesma identidade)", () => {
    const f = tmp();
    addEntry(mem({ id: "mem-aaa" }), { file: f });
    // identidade nao inclui o `id`: renomear nao engana o gate.
    const same = mem({ id: "mem-bbb" });
    // identidade nao inclui o `id` nem a expressao do `id`: renomear nao engana o gate.
    expect(() => addEntry(same, { file: f })).toThrow(/duplicata exata/);
  });

  it("recusa entrada que casa padrao de segredo", () => {
    const f = tmp();
    expect(() => addEntry(mem({ statement: "colei o token ghp_" + "A".repeat(36) + " no arquivo" }), { file: f })).toThrow(/segredo/);
    expect(fs.existsSync(f) && fs.readFileSync(f, "utf8").trim()).toBeFalsy();
  });

  it("entryIdentity muda com o conteudo", () => {
    expect(entryIdentity(mem({ statement: "um fato suficientemente longo" })))
      .not.toBe(entryIdentity(mem({ statement: "outro fato igualmente longo aqui" })));
  });
});

describe("SEG-862 — sobrevivente (funcao pura) nos 3 casos", () => {
  it("1) duravel vence operacional", () => {
    const a = { id: "a", durability: "ephemeral", origin: "human", ts: "2026-01-01" };
    const b = { id: "b", durability: "durable", origin: "human", ts: "2026-09-01" };
    expect(pickSurvivor([a, b]).id).toBe("b");
  });
  it("2) humano > importado > derivado > ia", () => {
    const ia = { id: "ia", durability: "durable", origin: "ia", ts: "2026-01-01" };
    const hum = { id: "hum", durability: "durable", origin: "human", ts: "2026-09-01" };
    expect(pickSurvivor([ia, hum]).id).toBe("hum");
  });
  it("3) mesmo rank: a mais antiga", () => {
    const velha = { id: "velha", durability: "durable", origin: "human", ts: "2026-01-01" };
    const nova = { id: "nova", durability: "durable", origin: "human", ts: "2026-09-01" };
    expect(pickSurvivor([nova, velha]).id).toBe("velha");
  });
});

describe("SEG-862 — ledger de incidentes", () => {
  const inc = { id: "inc-x", date: "2026-10-03", title: "job travou no retry", what: "o job parou", cause: "sem backoff", fix: "adicionar backoff", recurrence: 1, source: ["tools/framework/ai-memory.mjs"], tags: ["jobs"] };

  it("schema minimo ok", () => expect(validateLedgerEntry(inc)).toEqual([]));
  it("recusa chave faltando", () => { const e = { ...inc }; delete e.cause; expect(validateLedgerEntry(e)).not.toEqual([]); });
  it("recusa recorrencia nao-numerica", () => expect(validateLedgerEntry({ ...inc, recurrence: "talvez" })).not.toEqual([]));
  it("recusa recorrencia zero (1 = primeira ocorrencia)", () => expect(validateLedgerEntry({ ...inc, recurrence: 0 })).not.toEqual([]));
  it("booleano legado passa, mas AVISA a migracao (true->2, false->1)", () => {
    const avisos = [];
    expect(validateLedgerEntry({ ...inc, recurrence: true }, avisos)).toEqual([]);
    expect(avisos.join(" ")).toMatch(/booleana/);
  });
  it("aceita `classe` e `destino` (campos da recorrencia)", () =>
    expect(validateLedgerEntry({ ...inc, class: "gate/commit-msg", destination: "TARS-99" })).toEqual([]));
  // ITIL known error: o contorno vale ate o `destino` fechar a classe (nutrelu, 21/11).
  it("aceita `contorno` (o que fazer enquanto a classe nao fecha)", () =>
    expect(validateLedgerEntry({ ...inc, class: "fonte/captcha-200", workaround: "baixar no navegador do dono" })).toEqual([]));
  it("recusa segredo", () => expect(validateLedgerEntry({ ...inc, what: "AKIA" + "A".repeat(16) })).not.toEqual([]));
  it("ensureLedger cria o arquivo vazio", () => {
    const f = path.join(path.dirname(fixture("x", "")), "novo-ledger.jsonl");
    expect(fs.existsSync(f)).toBe(false);
    ensureLedger(f);
    expect(fs.readFileSync(f, "utf8")).toBe("");
  });
});

describe("SEG-862 — doctor acusa linha invalida e duplicata", () => {
  const memLine = (over = {}) => JSON.stringify({ ...base, ...over });
  it("linha invalida -> erro com o numero da linha", () => {
    const f = fixture("mem.jsonl", `nao-e-json\n${memLine()}\n`);
    const { errors } = doctor([{ file: f, kind: "memory" }]);
    expect(errors.some((e) => /linha 1: JSON invalido/.test(e))).toBe(true);
  });
  it("identidade duplicada -> erro", () => {
    const f = fixture("mem.jsonl", `${memLine({ id: "mem-a" })}\n${memLine({ id: "mem-b" })}\n`);
    const { errors } = doctor([{ file: f, kind: "memory" }]);
    expect(errors.some((e) => /identidade duplicada/.test(e))).toBe(true);
  });
  it("arquivo limpo -> sem erro", () => {
    const bom = fixture("bom.jsonl", ""); // source_ref absoluta que existe no FS real
    const f = fixture("mem.jsonl", `${memLine({ id: "mem-a", source_refs: [bom] })}\n`);
    expect(doctor([{ file: f, kind: "memory" }]).errors).toEqual([]);
  });
});

// TARS-REC-1: a recorrencia vira CONTAGEM e o doctor acusa a classe que repetiu sem
// destino. O limiar e' 2 (decisao do dono, 07/10): 1a ocorrencia e' episodio; 2 e' classe.
describe("TARS-REC-1 — recorrencia conta e o doctor cobra o destino", () => {
  const led = (over = {}) =>
    JSON.stringify({ id: "inc-x", date: "2026-10-03", title: "um incidente suficientemente longo", what: "fato", cause: "causa", fix: "correcao", recurrence: 1, source: ["HANDOFF.md"], tags: ["t"], ...over });

  it("classe com 2 ocorrencias sem destino -> FALHA nomeando a classe", () => {
    const f = fixture("led.jsonl", `${led({ id: "inc-a", class: "gate/sem-teste", recurrence: 2 })}\n`);
    const { errors } = doctor([{ file: f, kind: "ledger" }]);
    expect(errors.some((e) => /classe 'gate\/sem-teste' repetiu 2x sem 'destination'/.test(e))).toBe(true);
  });

  it("duas entradas da MESMA classe com 1 ocorrencia cada somam 2 -> FALHA", () => {
    const f = fixture("led.jsonl", `${led({ id: "inc-a", class: "c/x", recurrence: 1 })}\n${led({ id: "inc-b", class: "c/x", recurrence: 1 })}\n`);
    const { errors } = doctor([{ file: f, kind: "ledger" }]);
    expect(errors.some((e) => /classe 'c\/x' repetiu 2x/.test(e))).toBe(true);
  });

  it("classe recorrente COM destino -> sem erro (a divida esta' nomeada)", () => {
    const f = fixture("led.jsonl", `${led({ id: "inc-a", class: "c/x", recurrence: 3, destination: "TARS-99" })}\n`);
    expect(doctor([{ file: f, kind: "ledger" }]).errors).toEqual([]);
  });

  it("classe com 1 ocorrencia sem destino -> sem erro (episodio, nao classe)", () => {
    const f = fixture("led.jsonl", `${led({ id: "inc-a", class: "c/x", recurrence: 1 })}\n`);
    expect(doctor([{ file: f, kind: "ledger" }]).errors).toEqual([]);
  });

  it("booleano legado conta como 2 -> FALHA se sem destino (migracao honesta)", () => {
    const f = fixture("led.jsonl", `${led({ id: "inc-a", class: "c/y", recurrence: true })}\n`);
    const { errors, avisos } = doctor([{ file: f, kind: "ledger" }]);
    expect(errors.some((e) => /classe 'c\/y' repetiu 2x/.test(e))).toBe(true);
    expect(avisos.join(" ")).toMatch(/booleana/);
  });

  it("o resumo por classe sai ordenado por ocorrencias", () => {
    const f = fixture("led.jsonl", `${led({ id: "inc-a", class: "c/a", recurrence: 1 })}\n${led({ id: "inc-b", class: "c/b", recurrence: 5, destination: "X-1" })}\n`);
    const { classes } = doctor([{ file: f, kind: "ledger" }]);
    expect(classes.map((c) => c.class)).toEqual(["c/b", "c/a"]);
  });
});

describe("SEG-869 — indices do boot (operacional e ledger em arquivos separados)", () => {
  const mem = (over = {}) => JSON.stringify({ ...base, ...over });
  const inc = (over = {}) => JSON.stringify({ id: "inc-x", date: "2026-09-26", title: "um incidente suficientemente longo", what: "fato", cause: "causa", fix: "correcao", recurrence: false, source: ["HANDOFF.md"], tags: ["t"], ...over });
  it("o INDEX do boot tem so a operacional, uma linha por entrada", () => {
    const m = fixture("mem.jsonl", `${mem({ id: "mem-a", statement: "fato A longo o bastante" })}\n${mem({ id: "mem-b" })}\n`);
    const md = renderIndex(m);
    expect(md).toContain("- [mem-a] fato A longo o bastante");
    expect(md.split("\n").filter((x) => x.startsWith("- ["))).toHaveLength(2);
    expect(md).not.toContain("Ledger");
  });
  it("o ledger sai em arquivo proprio, uma linha por incidente", () => {
    const l = fixture("led.jsonl", `${inc({ id: "inc-a" })}\n`);
    const md = renderLedgerIndex(l);
    expect(md).toContain("- [inc-a] um incidente suficientemente longo");
    expect(md.split("\n").filter((x) => x.startsWith("- ["))).toHaveLength(1);
  });
  it("titulo longo e cortado em ~70 caracteres", () => {
    const longo = "x".repeat(200);
    const md = renderIndex(fixture("mem.jsonl", `${mem({ id: "mem-a", statement: longo })}\n`));
    const linha = md.split("\n").find((x) => x.startsWith("- ["));
    expect(linha).toBe(`- [mem-a] ${"x".repeat(69)}…`);
    expect(linha.length).toBeLessThanOrEqual(70 + 12);
  });
  it("e deterministico e arquivo vazio -> '(vazio)'", () => {
    const m = fixture("mem.jsonl", `${mem({ id: "mem-a" })}\n`);
    const semCap = { teto: Infinity };
    expect(renderIndex(m, semCap)).toBe(renderIndex(m, semCap));
    expect(renderIndex(fixture("mem.jsonl", ""), semCap)).toContain("(vazio)");
  });
});

// A4 (530455d8/3f5245fa): o indice COM conteudo nunca e' sobrescrito por um
// `(vazio)` calado — 314 linhas se perderam assim quando a fonte veio vazia.
describe("TARS-MEM-3 — indice nao sobrescreve conteudo por (vazio)", () => {
  const comN = ["- [mem-a] fato A", "- [mem-b] fato B", "- [mem-c] fato C"];
  it("falha alto nomeando a contagem e deixa o arquivo intacto", () => {
    const f = fixture("INDEX.md", comN.join("\n") + "\n");
    const antes = fs.readFileSync(f, "utf8");
    expect(() => assertNotClobberingEmpty(f, "(vazio)\n")).toThrow(/recusaria apagar 3 linha/);
    expect(fs.readFileSync(f, "utf8")).toBe(antes);
  });
  it("indice de destino inexistente ou ja vazio nao trava", () => {
    const vazio = fixture("INDEX.md", "");
    expect(() => assertNotClobberingEmpty(vazio, "(vazio)\n")).not.toThrow();
    const novo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-")), "INDEX.md");
    expect(() => assertNotClobberingEmpty(novo, "- [mem-a] x\n")).not.toThrow();
  });
  it("--force esvazia de proposito", () => {
    const f = fixture("INDEX.md", comN.join("\n") + "\n");
    expect(() => assertNotClobberingEmpty(f, "(vazio)\n", { force: true })).not.toThrow();
  });
  it("indice com entrada nova (nao vazio) nunca dispara", () => {
    const f = fixture("INDEX.md", comN.join("\n") + "\n");
    expect(() => assertNotClobberingEmpty(f, "- [mem-z] outro\n")).not.toThrow();
  });
});

// A-cap (achado 14/10): o indice do segtools caiu para 0 entradas e o
// `memory.index.json` perdeu 3835 linhas porque o ORCAMENTO de boot zerou o
// `cap`. A guarda do TARS-MEM-3 so' olha o store vazio, nao o cap.
describe("A-cap — orcamento de boot nao pode zerar o indice com store cheio", () => {
  it("cap 0 com store cheio falha ALTO nomeando contagem e teto", () => {
    expect(() => assertCapNotZero({ cap: 0, total: 264, teto: 100, file: "/tmp/INDEX.md" })).toThrow(/264 entrada.*teto 100 tokens.*cap 0/);
  });
  it("store vazio com cap 0 nao trava (nada a perder)", () => {
    expect(() => assertCapNotZero({ cap: 0, total: 0, teto: 100 })).not.toThrow();
  });
  it("cap >= 1 nunca dispara", () => {
    expect(() => assertCapNotZero({ cap: 1, total: 264, teto: 100 })).not.toThrow();
  });
  it("o PISO de 1 do corte: teto apertado nunca devolve cap 0 com store preenchido", () => {
    // O corte sempre deixa AO MENOS uma entrada quando ha' elegiveis (o `n > 0` do laco).
    // A prova e' o estado que o segtools atingiu: teto apertado + store cheio.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-cap-"));
    const m = path.join(dir, "operational-memory.jsonl");
    fs.writeFileSync(m, JSON.stringify({ ...base, id: "mem-a", statement: "x".repeat(200) }) + "\n");
    const { cap, total } = capIndexEntries({ file: m, teto: 10, arquivos: [] });
    expect(total).toBeGreaterThan(0);
    expect(cap).toBeGreaterThanOrEqual(1); // o piso protege: cap 0 so' por `entries` vazio
    expect(() => assertCapNotZero({ cap, total, teto: 10 })).not.toThrow();
    // E se `entries` chega vazio COM o arquivo cheio (o caso real), a guarda dispara.
    expect(() => assertCapNotZero({ cap: 0, total: 264, teto: 10 })).toThrow(/orcamento de boot zerou o indice/);
  });
});

// SOFON-MEM-1: a memoria federada (7 repos) nao cabe no boot — o INDEX corta
// pelo teto do `.ai/boot-budget.json` e o resto fica sob demanda.
describe("SOFON-MEM-1 — teto do boot no indice e mescla federada", () => {
  const mem = (over = {}) => JSON.stringify({ ...base, ...over });
  const linha = (id, repo) => mem({ id, statement: `fato ${id} com tamanho suficiente`, repo });

  it("para no teto do boot e reporta o que ficou de fora", () => {
    const m = fixture("mem.jsonl", [linha("mem-a"), linha("mem-b"), linha("mem-c"), linha("mem-d")].join("\n") + "\n");
    const { entries, cap, dropped, available } = capIndexEntries({ file: m, entries: [{ id: "mem-a", statement: "x".repeat(200) }, { id: "mem-b", statement: "x".repeat(200) }], teto: 100, arquivos: [] });
    expect(cap).toBeLessThanOrEqual(2);
    expect(entries.length).toBe(cap);
    const md = renderIndex(fixture("mem.jsonl", [linha("mem-a"), linha("mem-b"), linha("mem-c")].join("\n") + "\n"), { teto: 60, arquivos: [] });
    expect(md).toMatch(/Teto do boot: 60 tokens/);
    expect(md).toContain("_Fora do boot:");
    expect(dropped).toBeGreaterThanOrEqual(0);
    expect(available).toBeGreaterThanOrEqual(0);
  });

  it("sem teto (Infinity) mantem tudo — o teto e' do boot, nao da memoria", () => {
    const m = fixture("mem.jsonl", [linha("mem-a"), linha("mem-b")].join("\n") + "\n");
    const md = renderIndex(m, { teto: Infinity });
    expect(md.split("\n").filter((l) => l.startsWith("- ["))).toHaveLength(2);
    expect(md).not.toContain("_Fora do boot:");
  });

  it("a linha do indice carrega a origem (repo) da entrada federada", () => {
    const m = fixture("mem.jsonl", `${linha("mem-a", "dotfiles")}\n`);
    expect(renderIndex(m, { teto: Infinity })).toContain("·  dotfiles");
  });

  it("mescla so' repo != segtools, com dedup por id e por statement", () => {
    const src = fixture("src.jsonl", [
      JSON.stringify({ ...base, id: "mem-x", repo: "dotfiles", statement: "fato importado do dotfiles" }),
      JSON.stringify({ ...base, id: "mem-y", repo: "dotfiles", statement: "fato importado do dotfiles" }), // mesmo statement: dup
      JSON.stringify({ ...base, id: "mem-z", repo: "segtools", statement: "fato da casa nao re-importa" }),
    ].join("\n") + "\n");
    const dest = fixture("dest.jsonl", `${mem({ id: "mem-a" })}\n`);
    const { entradas, report } = mergeFederated({ memoryFile: dest, ledgerFile: fixture("led.jsonl", ""), indexFile: fixture("idx.md", ""), ledgerIndexFile: fixture("lid.md", ""), sourceFile: src, sourceLedger: fixture("src-led.jsonl", "") });
    expect(entradas).toBe(1);
    expect(report.dup).toBe(1);
    const linhas = fs.readFileSync(dest, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(linhas.map((e) => e.id)).not.toContain("mem-z");
    expect(linhas.find((e) => e.repo === "dotfiles").source_id).toBe("mem-x");
    expect(linhas.every((e) => e.source_refs.length === 1)).toBe(true);
  });

  it("traduz os enums da origem (operational -> ephemeral, sem confidence -> medium)", () => {
    const src = fixture("src.jsonl", JSON.stringify({ ...base, id: "mem-w", repo: "farmega", durability: "operational", confidence: undefined, statement: "fato operacional importado" }) + "\n");
    const dest = fixture("dest.jsonl", "");
    mergeFederated({ memoryFile: dest, ledgerFile: fixture("led.jsonl", ""), indexFile: fixture("idx.md", ""), ledgerIndexFile: fixture("lid.md", ""), sourceFile: src, sourceLedger: fixture("src-led.jsonl", "") });
    const e = JSON.parse(fs.readFileSync(dest, "utf8").trim());
    expect(e.durability).toBe("ephemeral");
    expect(e.confidence).toBe("medium");
    expect(validateMemoryEntry(e).filter((x) => !/source_ref/.test(x))).toEqual([]);
  });

  it("descarta entrada vazia de teste em vez de gravar lixo", () => {
    const src = fixture("src.jsonl", JSON.stringify({ ...base, id: "mem-v", repo: "farmega", statement: "ok" }) + "\n");
    const dest = fixture("dest.jsonl", "");
    const { entradas, report } = mergeFederated({ memoryFile: dest, ledgerFile: fixture("led.jsonl", ""), indexFile: fixture("idx.md", ""), ledgerIndexFile: fixture("lid.md", ""), sourceFile: src, sourceLedger: fixture("src-led.jsonl", "") });
    expect(entradas).toBe(0);
    expect(report.vazias).toBe(1);
  });

  // REGRESSAO (revisao SOFON-MEM-1): o indice foi commitado VAZIO com 484 entradas
  // no store — o gerador contou o tamanho do store como se ele fosse o boot e
  // zerou o orcamento. Este teste falha se o INDEX gerado tiver 0 entradas com o
  // store cheio (o defeito exato que foi para o disco).
  it("store cheio NUNCA gera indice vazio", () => {
    const m = fixture("mem.jsonl", [linha("mem-a"), linha("mem-b"), linha("mem-c")].join("\n") + "\n");
    // Orcamento minusculo: mesmo assim o indice TEM de listar (nunca 0).
    const { cap, total } = capIndexEntries({ file: m, teto: 40, arquivos: [] });
    expect(total).toBeGreaterThan(0);
    expect(cap).toBeGreaterThan(0);
    const md = renderIndex(m, { teto: 40, arquivos: [] });
    expect(md.split("\n").filter((l) => l.startsWith("- [")).length).toBeGreaterThan(0);
    expect(md).not.toContain("(vazio)");
  });

  // O boot NAO carrega o store: o orcamento do indice nao pode ser descontado por ele.
  it("o tamanho do store nao come o orcamento do indice", () => {
    const vazio = fixture("mem.jsonl", "");
    const cheio = fixture("mem.jsonl", Array.from({ length: 50 }, (_, i) => linha(`mem-${i}`)).join("\n") + "\n");
    const a = capIndexEntries({ file: vazio, teto: 2000, arquivos: [] });
    const b = capIndexEntries({ file: cheio, teto: 2000, arquivos: [] });
    expect(b.available).toBe(a.available);
    expect(b.cap).toBeGreaterThan(0);
  });

  // O INDEX lista as durable do segtools primeiro, depois as dos outros repos.
  it("ordena: durable do segtools primeiro, federadas depois", () => {
    const m = fixture("mem.jsonl", [
      linha("mem-fed", "dotfiles"), // federada, durable, primeira no arquivo
      mem({ id: "mem-efemero", statement: "fato efemero da casa com tamanho", durability: "ephemeral" }),
      mem({ id: "mem-duro", statement: "fato durable da casa com tamanho" }),
    ].join("\n") + "\n");
    const md = renderIndex(m, { teto: Infinity });
    const ids = md.split("\n").filter((l) => l.startsWith("- [")).map((l) => l.slice(3, l.indexOf("]")));
    expect(ids).toEqual(["mem-duro", "mem-efemero", "mem-fed"]);
  });
});

// TARS-MEM-2: memoria em DUAS camadas — base (copia do Tars, versionada) + projeto
// (onde a sessao escreve). O boot le a uniao; o projeto vence a base. A escrita
// (addEntry) NUNCA toca a base: e' sempre no arquivo do projeto.
describe("TARS-MEM-2 — duas camadas (base + projeto)", () => {
  const linha = (over = {}) => JSON.stringify({ ...base, ...over });
  /** Dir temporario com `base/operational-memory.jsonl`; devolve {root, base, proj}. */
  function duasCamadas(baseLinhas, projLinhas) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-2c-"));
    const bdir = path.join(root, "base");
    fs.mkdirSync(bdir, { recursive: true });
    const bfile = path.join(bdir, "operational-memory.jsonl");
    const pfile = path.join(root, "projeto.jsonl");
    if (baseLinhas !== null) fs.writeFileSync(bfile, baseLinhas);
    fs.writeFileSync(pfile, projLinhas ?? "");
    return { root, base: bdir, bfile, proj: pfile };
  }

  it("1) so' base: a entrada aparece no indice marcada com a camada base", () => {
    const { base, proj } = duasCamadas(linha({ id: "mem-b", statement: "fato que veio do Tars" }) + "\n", "");
    const md = renderIndex(proj, { baseDir: base, teto: Infinity });
    expect(md).toContain("- [mem-b] fato que veio do Tars");
    expect(md).toContain("·  base");
    expect(mergeLayers({ baseDir: base, projFile: proj }).entries.map((e) => e.camada)).toEqual(["base"]);
  });

  it("2) so' projeto: entra sem marca de camada (o projeto e' o default)", () => {
    const { base, proj } = duasCamadas("", linha({ id: "mem-p", statement: "fato que nasceu aqui" }) + "\n");
    const md = renderIndex(proj, { baseDir: base, teto: Infinity });
    expect(md).toContain("- [mem-p] fato que nasceu aqui");
    expect(md).not.toContain("·  base");
    expect(mergeLayers({ baseDir: base, projFile: proj }).entries.map((e) => e.camada)).toEqual(["projeto"]);
  });

  it("3) uniao das duas: cada entrada traz a camada de origem", () => {
    const { base: bdir, proj } = duasCamadas(linha({ id: "mem-b" }) + "\n", linha({ id: "mem-p" }) + "\n");
    const { entries } = mergeLayers({ baseDir: bdir, projFile: proj });
    expect(entries.map((e) => e.id)).toEqual(["mem-b", "mem-p"]);
    expect(entries.map((e) => e.camada)).toEqual(["base", "projeto"]);
  });

  it("4) MESMO id: o projeto vence (uma linha so', a do projeto)", () => {
    const { base, proj } = duasCamadas(
      linha({ id: "mem-x", statement: "versao da base, ja' antiga" }) + "\n",
      linha({ id: "mem-x", statement: "versao do projeto, mais nova" }) + "\n",
    );
    const { entries } = mergeLayers({ baseDir: base, projFile: proj });
    expect(entries).toHaveLength(1);
    expect(entries[0].statement).toBe("versao do projeto, mais nova");
    expect(entries[0].camada).toBe("projeto");
  });

  it("5) MESMO name: o projeto vence mesmo com id diferente", () => {
    const { base, proj } = duasCamadas(
      linha({ id: "mem-base1", name: "regra-do-dono" }) + "\n",
      linha({ id: "mem-proj1", name: "regra-do-dono" }) + "\n",
    );
    const { entries } = mergeLayers({ baseDir: base, projFile: proj });
    expect(entries.map((e) => e.id)).toEqual(["mem-proj1"]);
  });

  it("6) escrita vai SEMPRE para a camada projeto (a base fica intacta)", () => {
    const { base: bdir2, bfile, proj } = duasCamadas(linha({ id: "mem-b" }) + "\n", "");
    const antes = fs.readFileSync(bfile, "utf8");
    addEntry({ ...JSON.parse(linha({ id: "mem-novo", statement: "fato escrito pela sessao" })) }, { file: proj });
    expect(fs.readFileSync(bfile, "utf8")).toBe(antes);
    expect(fs.readFileSync(proj, "utf8")).toContain("mem-novo");
    expect(mergeLayers({ baseDir: bdir2, projFile: proj }).entries.map((e) => e.id)).toEqual(["mem-b", "mem-novo"]);
  });

  it("7) base AUSENTE nao quebra; base DECLARADA e ausente falha ruidoso", () => {
    const { root, proj } = duasCamadas("", linha({ id: "mem-p" }) + "\n");
    // Sem `baseDir` (base opcional): resolve o default, que nao existe -> sem erro.
    expect(mergeLayers({ projFile: proj }).errors).toEqual([]);
    // Declarada e inexistente: erro nomeando o caminho.
    const errs = mergeLayers({ baseDir: path.join(root, "nao-existe"), projFile: proj }).errors;
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/camada 'base' declarada e ausente/);
  });

  it("8) a config decide o diretorio da base (default `.ai/base/memory`)", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-cfg-"));
    expect(resolveBaseDir(root)).toBe(path.join(root, ".ai/base/memory"));
    fs.mkdirSync(path.join(root, ".ai"), { recursive: true });
    fs.writeFileSync(path.join(root, ".ai", "memory.config.json"), JSON.stringify({ base: "vendor/tars-memory" }));
    expect(resolveBaseDir(root)).toBe(path.join(root, "vendor/tars-memory"));
    // `--base` (override) ganha da config.
    expect(resolveBaseDir(root, "outro/dir")).toBe(path.join(root, "outro/dir"));
  });
});

// TARS-TAGS-1 (F1): vocabulario CONTROLADO de tags (`tags.toml`). A tag livre ja'
// produziu 373 vocabulos para 192 incidentes; o gate passa a reprovar o que esta'
// fora da lista e a SUGERIR o id (R4). A migracao das entradas antigas e' a F3:
// aqui a entrada SEM tag continua valida.
describe("tags controladas (TARS-TAGS-1)", () => {
  const cat = loadTags();
  const baseInc = { id: "inc-x", date: "2026-10-03", title: "job travou no retry", what: "o job parou", cause: "sem backoff", fix: "adicionar backoff", recurrence: 1, source: ["tools/framework/ai-memory.mjs"], tags: ["banco"] };
  const inc = (extra) => ({ ...baseInc, ...extra });

  it("1) alias sugere o id: `db`/`postgres` resolvem para `banco` e PASSAM", () => {
    expect(cat.alias.get("db")).toBe("banco");
    expect(resolveTag("postgres", cat)).toBe("banco");
    expect(validateLedgerEntry(inc({ tags: ["db"] }), [], cat)).toEqual([]);
    expect(validateLedgerEntry(inc({ tags: ["postgres"] }), [], cat)).toEqual([]);
    expect(validateLedgerEntry(inc({ tags: ["banco"] }), [], cat)).toEqual([]);
  });

  it("2) tag fora da lista REPROVA nomeando a tag", () => {
    const errs = validateLedgerEntry(inc({ tags: ["zzz-inventada"] }), [], cat);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/tags\[0\]='zzz-inventada' fora de tags\.toml/);
  });

  it("3) virgula dentro da tag REPROVA (as 9 entradas antigas desmembram na F3)", () => {
    const errs = validateLedgerEntry(inc({ tags: ["context,governance,session-start"] }), [], cat);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/tem virgula/);
  });

  it("4) ambiente invalido REPROVA; o valido (e a faceta shell) passa", () => {
    expect(validateLedgerEntry(inc({ tags: ["banco"], environment: "solaris" }), [], cat)[0]).toMatch(/environment='solaris' invalido/);
    expect(validateLedgerEntry(inc({ tags: ["banco"], environment: "any" }), [], cat)).toEqual([]);
    expect(validateLedgerEntry(inc({ tags: ["banco"], environment: "posix", shell: "fish" }), [], cat)[0]).toMatch(/shell='fish' invalido/);
    expect(validateLedgerEntry(inc({ tags: ["prompt"], environment: "posix", shell: "bash", prompt_rule: "heredoc <<'EOF'" }), [], cat)).toEqual([]);
  });

  it("5) classe invalida REPROVA (catalogo fechado A-D)", () => {
    expect(validateLedgerEntry(inc({ tags: ["banco"], class: "Z" }), [], cat)[0]).toMatch(/class='Z' invalida/);
    expect(validateLedgerEntry(inc({ tags: ["banco"], class: "D" }), [], cat)).toEqual([]);
  });

  it("6) entrada ANTIGA sem tag continua VALIDA nesta fatia (a migracao e' F3)", () => {
    expect(validateLedgerEntry(inc({ tags: [] }), [], cat)).toEqual([]);
    expect(validateMemoryEntry({ ...base })).toEqual([]);
  });

  it("7) `tags` opcional na memoria operacional, mas validado quando presente", () => {
    expect(validateMemoryEntry({ ...base, tags: ["db"] })).toEqual([]);
    expect(validateMemoryEntry({ ...base, tags: ["zzz"] })[0]).toMatch(/fora de tags\.toml/);
  });

  it("8) o catalogo versionado e' coerente: id unico, alias nao colide com id", () => {
    const ids = cat.tags.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(cat.tags.length).toBeGreaterThanOrEqual(30);
    expect(cat.ambientes).toEqual(["any", "posix", "linux", "wsl", "macos", "windows"]);
    expect(cat.classes).toEqual(["A", "B", "C", "D"]);
  });
});

// Incident: dist/tars procura `.ai/` na raiz `/` (familia E do import.meta.url).
// No `bun build --compile` TODO modulo embutido responde o MESMO `import.meta.url` do
// entrypoint; o guard de auto-run `process.argv[1] === import.meta.url` do ai-memory.mjs
// ficava verdadeiro quando o `tars.mjs` so' o IMPORTAVA, e o main do ai-memory rodava lendo
// `FILE` (o `.ai/` ao lado do modulo, que no binario vira `/$bunfs` -> raiz `/`). O teste
// REPRODUZ a compilacao real (`bun build --compile tars.mjs`) e roda um comando que NAO e'
// do ai-memory: sem o guard, o main dele dispara no import e a leitura de FILE explode.
describe("ai-memory como BIBLIOTECA (nao roda o main no import)", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bun = join(process.env.HOME ?? "/root", ".bun", "bin", "bun");
  const temBun = fs.existsSync(bun);

  it("binario compilado (tars.mjs) nao dispara o gate do ai-memory no import", () => {
    if (!temBun) return; // sem bun nao ha' como compilar (o binario e' o objeto do defeito)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-bin-"));
    const bin = join(dir, "tars");
    const build = spawnSync(bun, ["build", "--compile", join(here, "tars.mjs"), "--outfile", bin], { encoding: "utf8" });
    expect(build.status).toBe(0);
    // `--help` NAO toca a memoria: se o main do ai-memory rodar no import, ele le FILE e morre
    // com ENOENT da raiz `/` antes de a ajuda responder.
    const r = spawnSync(bin, ["--help"], { encoding: "utf8", cwd: dir, env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME } });
    expect(r.stderr).not.toMatch(/ENOENT|operational-memory\.jsonl/);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("uso: tars <comando>");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("ledger keys in English", () => {
  const old = { id: "inc-x", data: "2026-10-03", titulo: "job travou no retry", o_que: "o job parou", causa: "c", correcao: "r", recorrencia: 1, fonte: ["a"], tags: [], origem: "o", propagacao: "p" };
  it("refuses the Portuguese keys naming the swap", () => {
    expect(validateLedgerEntry(old)[0]).toMatch(/data -> date.*tars memory migrate/);
  });
  it("migrates keeping order and values, and is idempotent", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "led-")), "l.jsonl");
    fs.writeFileSync(f, JSON.stringify(old) + "\n");
    expect(migrateKeys(f)).toBe(1);
    const e = JSON.parse(fs.readFileSync(f, "utf8"));
    expect(Object.values(e)).toEqual(Object.values(old));
    expect(validateLedgerEntry(e)).toEqual([]);
    expect(migrateKeys(f)).toBe(0);
  });
  it("stops on an entry that has both names", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "led-")), "l.jsonl");
    fs.writeFileSync(f, JSON.stringify({ ...old, date: "2026-10-04" }) + "\n");
    expect(() => migrateKeys(f)).toThrow(/both data and date/);
  });
});

it("tars memory migrate --project renames in that project", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-"));
  fs.mkdirSync(path.join(dir, ".ai", "memory"), { recursive: true });
  const f = path.join(dir, ".ai", "memory", "incident-ledger.jsonl");
  fs.writeFileSync(f, '{"titulo":"x"}\n');
  const r = spawnSync("node", [path.join(import.meta.dirname, "tars.mjs"), "memory", "migrate", "--project", dir], { encoding: "utf8" });
  expect(r.stdout).toMatch(/incident-ledger.jsonl: 1 entries renamed/);
  expect(fs.readFileSync(f, "utf8")).toBe('{"title":"x"}\n');
});

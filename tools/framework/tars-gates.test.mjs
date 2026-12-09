import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Tests of the catalog GATES (slice 4) and of the engine's CLI tip. Each gate is a
// program: it is proven by the exit code and by the message, with the real payload/file — not
// by reading the code. The `commit-msg` gate is the only one that depends on the app (commit
// message); `gitleaks` exits 0 with a warning when the binary is missing; `no-add-all` judges the PreToolUse
// payload.
// `new URL(...).pathname` on win32 returns `/C:/...` — `fileURLToPath` is the right disk
// on both platforms (same class as the parity incident).
const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = (nome, arquivo) => path.join(HERE, "..", "..", ".ai", "gates", nome, arquivo);

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "tars-gate-"));

function rodar(argv, { input = "", env = {} } = {}) {
  const r = spawnSync(process.execPath, argv, { encoding: "utf8", input, env: { ...process.env, ...env } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe("gate commit-msg", () => {
  const gate = GATE("commit-msg", "gate.mjs");
  const valida = (msg) => {
    const dir = tmp();
    const f = path.join(dir, "COMMIT_EDITMSG");
    fs.writeFileSync(f, msg);
    return rodar([gate, f], { env: { TARS_PROJECT: dir } });
  };

  it("aceita <emoji> <type>(<scope>): <descr> com Lesson em feat", () => {
    const r = valida("✨ feat(hub): encurta o motor\n\nLesson: o parser acumulava na secao errada\n");
    expect(r.status).toBe(0);
  });

  it("recusa descricao fora do padrao", () => {
    const r = valida("sem emoji nem tipo\n");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/commit|formato|emoji|tipo/i);
  });

  it("aceita fix com o escape No-Incident documentado (bug U13, nutrelu 21/11)", () => {
    const r = valida(
      "🐛 fix(hub): corrige o texto do aviso\n\nNo-Incident: revisao de texto, sem mudanca de comportamento\n" +
        "No-Test: so texto, nada a testar aqui\n",
    );
    expect(r.status).toBe(0);
  });

  it("recusa fix com No-Incident curto demais", () => {
    const r = valida("🐛 fix(hub): corrige o texto\n\nNo-Incident: texto\nNo-Test: so texto, nada a testar aqui\n");
    expect(r.status).not.toBe(0);
  });

  it("recusa feat SEM Lesson/No-Lesson (INV-LESSON-1)", () => {
    const r = valida("✨ feat(hub): mexe no motor\n");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/licao|Lesson/i);
  });

  it("aceita Lesson em 4 campos (a licao que forca a causa)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  origin: o contrato nasceu sem o campo de reset — ninguem escreveu quem zera\n" +
        "  hypotheses: o log lia a secao errada (descartada: apontava a certa)\n" +
        "  correction: tools/framework/tars-verify.mjs\n",
    );
    expect(r.status).toBe(0);
  });

  it("refuses Portuguese lesson keys and says the English name of each", () => {
    const r = valida("✨ feat(hub): touch the engine\n\nLesson:\n  erro: a\n  causa raiz: b\n");
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/erro: -> error:/);
    expect(r.stderr).toMatch(/causa raiz: -> root cause:/);
  });

  it("never suggests --no-verify on a bad subject", () => {
    const r = valida("bad subject\n");
    expect(r.status).toBe(1);
    expect(r.stderr).not.toMatch(/git commit --no-verify/);
  });

  it("recusa Lesson em 4 campos com 'causa raiz' == 'porque' (cave um nivel)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o parser nunca zerava por item\n" +
        "  correction: tools/framework/tars-verify.mjs\n",
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/root cause/);
  });

  it("origin: REPROVA o bloco de licao sem ela (a causa raiz vem ANTES do sintoma)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  hypotheses: o log lia a secao errada (descartada: apontava a certa)\n" +
        "  correction: tools/framework/tars-verify.mjs\n  propagation: guard abc123\n",
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/origin/i);
  });

  it("hypotheses: REPROVA o bloco de licao sem ela (o descarte tem de ficar registrado)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  origin: o contrato nasceu sem o campo de reset — ninguem escreveu quem zera\n" +
        "  correction: tools/framework/tars-verify.mjs\n  propagation: guard abc123\n",
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/hypotheses/i);
  });

  it("hypotheses: aceita o bloco completo (7 campos, hipoteses entre origem e correcao)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  origin: o contrato nasceu sem o campo de reset — ninguem escreveu quem zera\n" +
        "  hypotheses: o log lia a secao errada (descartada: apontava a certa)\n" +
        "  correction: tools/framework/tars-verify.mjs\n  propagation: guard abc123\n",
    );
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/origem|hipoteses|propagacao/i);
  });

  it("origin: aceita o bloco completo (6 campos, origem antes de propagacao)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  origin: o contrato nasceu sem o campo de reset — ninguem escreveu quem zera\n" +
        "  hypotheses: o log lia a secao errada (descartada: apontava a certa)\n" +
        "  correction: tools/framework/tars-verify.mjs\n  propagation: guard abc123\n",
    );
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/origem|propagacao/i);
  });

  it("origin: licao em 1 linha (legado) so' AVISA — nao quebra o historico", () => {
    const r = valida("✨ feat(hub): encurta o motor\n\nLesson: o parser acumulava na secao errada\n");
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/origin/i);
    expect(r.stderr).toMatch(/hypotheses/i);
  });

  it("propagacao ausente no bloco AVISA (nao quebra o historico)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  origin: o contrato nasceu sem o campo de reset — ninguem escreveu quem zera\n" +
        "  hypotheses: o log lia a secao errada (descartada: apontava a certa)\n" +
        "  correction: tools/framework/tars-verify.mjs\n",
    );
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/propagation/i);
  });

  it("propagation: aceita o 5o campo no bloco (a camada que impede a classe de voltar)", () => {
    const r = valida(
      "✨ feat(hub): mexe no motor\n\nLesson:\n  error: o acumulador da secao errada\n" +
        "  why: o parser nunca zerava por item\n  root cause: o contrato nao exigia reset por item\n" +
        "  origin: o contrato nasceu sem o campo de reset — ninguem escreveu quem zera\n" +
        "  hypotheses: o log lia a secao errada (descartada: apontava a certa)\n" +
        "  correction: tools/framework/tars-verify.mjs\n  propagation: guard abc123\n",
    );
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/propagation/i);
  });

  it("Incident de fix exige os 4 campos (1 linha NAO basta)", () => {
    const r = valida("🐛 fix(hub): conserta o parser\n\nIncident: o parser acumulava na secao errada\n");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/4 campos|Incident/i);
  });

  it("aceita Incident de fix com os 4 campos", () => {
    const r = valida(
      "🐛 fix(hub): conserta o parser\n\nIncident:\n  error: pipocava no host errado\n" +
        "  why: o adapter lia o env do MCP\n  root cause: nao havia gate de origem de host\n" +
        "  origin: o adapter nunca teve o host como parametro explicito — veio do ambiente\n" +
        "  hypotheses: o env vinha do shell do hook (descartada: o hook nao exporta isso)\n" +
        "  correction: .ai/gates/commit-msg/validate-commit.mjs\n",
    );
    expect(r.status).toBe(0);
  });

  it("sem o arquivo da mensagem reprova com a instrucao", () => {
    const r = rodar([gate], { env: { TARS_PROJECT: os.tmpdir() } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/arquivo da mensagem/);
  });
});

// dev.8 fatia 2: `lesson = "agent"` torna a exigencia de licao/incidente CONDICIONAL ao
// ator. Quem escreve e' o motor (TARS_ACTOR no env); sem ele, o gate deriva da propria
// mensagem. O default (`always`) continua cobrando de todo mundo — afrouxar e' opt-in.
describe("gate commit-msg — licao condicional por ator (lesson=agent)", () => {
  const gate = GATE("commit-msg", "gate.mjs");
  // CLAUDECODE/TARS_ACTOR zerados: a fixture deste repo roda DENTRO de um harness de
  // agente, e herdar isso faria todo caso "humano" virar agente.
  const valida = (msg, params, env = {}) => {
    const dir = tmp();
    const f = path.join(dir, "COMMIT_EDITMSG");
    fs.writeFileSync(f, msg);
    return rodar([gate, f], {
      env: { TARS_PROJECT: dir, TARS_GATE_PARAMS: params ?? "", TARS_ACTOR: "", CLAUDECODE: "", ...env },
    });
  };
  const FEAT = "✨ feat(hub): mexe no motor\n";
  const AGENTE = JSON.stringify({ lesson: "agent" });

  it("humano SEM trailer + lesson=agent: dispensa a Lesson", () => {
    const r = valida(FEAT, AGENTE);
    expect(r.status).toBe(0);
  });

  it("humano + lesson=agent: fix tambem dispensa o Incident", () => {
    expect(valida("🐛 fix(hub): conserta o parser\n", AGENTE).status).toBe(0);
  });

  it("trailer Co-Authored-By: Claude COBRA a Lesson (agente registra)", () => {
    const r = valida(`${FEAT}\nCo-Authored-By: Claude <noreply@anthropic.com>\n`, AGENTE);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/licao|Lesson/i);
  });

  it("TARS_ACTOR=agent vindo do motor COBRA a Lesson mesmo sem trailer", () => {
    const r = valida(FEAT, AGENTE, { TARS_ACTOR: "agent" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/licao|Lesson/i);
  });

  // O atalho do env so' vale para `agent` (o valor que AFROUXA o gate). Valor nenhum outro
  // prova o ator: `TARS_ACTOR=human` no ambiente — do operador, herdado, esquecido — nao
  // pode isentar o commit do agente, que o harness ja' denunciou por CLAUDECODE/trailer.
  it("TARS_ACTOR=human NAO atalha: com CLAUDECODE=1 o agente ainda COBRA a Lesson", () => {
    const r = valida(FEAT, AGENTE, { TARS_ACTOR: "human", CLAUDECODE: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/licao|Lesson/i);
  });

  it("TARS_ACTOR=0 NAO atalha: trailer de IA ainda COBRA a Lesson", () => {
    const r = valida(`${FEAT}\nCo-Authored-By: Claude <noreply@anthropic.com>\n`, AGENTE, {
      TARS_ACTOR: "0",
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/licao|Lesson/i);
  });

  it("SEM o param lesson (default always) COBRA de humano tambem", () => {
    expect(valida(FEAT).status).not.toBe(0);
    expect(valida(FEAT, JSON.stringify({})).status).not.toBe(0);
    expect(valida(FEAT, JSON.stringify({ lesson: "always" })).status).not.toBe(0);
  });

  it("lesson=agent NAO afrouxa emoji/tipo/72 chars", () => {
    expect(valida("sem emoji nem tipo\n", AGENTE).status).not.toBe(0);
    expect(valida(`✨ feat(hub): ${"x".repeat(80)}\n`, AGENTE).status).not.toBe(0);
  });
});

// TARS-RED-1: `fix:` sem tocar teste e' correcao sem prova. O gate le os caminhos staged
// no repo de TARS_PROJECT; a fixture monta um repo git minimo com o arquivo ja' em stage.
describe("gate commit-msg — teste vermelho no fix (TARS-RED-1)", () => {
  const gate = GATE("commit-msg", "gate.mjs");
  const FIX = "🐛 fix(hub): conserta o parser\n\nIncident:\n  error: pipocava no host errado\n" +
    "  why: o adapter lia o env do MCP\n  root cause: nao havia gate de origem de host\n" +
    "  origin: o adapter nunca teve o host como parametro explicito — veio do ambiente\n" +
    "  hypotheses: o env vinha do shell do hook (descartada: o hook nao exporta isso)\n" +
    "  correction: tools/framework/tars-verify.mjs\n";

  /** Repo git minimo com `arquivos` em stage; devolve o dir. */
  const repoCom = (arquivos) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-red-"));
    const g = (a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    g(["init", "-q"]); g(["config", "user.email", "t@t.local"]); g(["config", "user.name", "t"]);
    for (const f of arquivos) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), "x\n");
    }
    g(["add", "--", ...arquivos]);
    return dir;
  };
  const valida = (msg, dir) => {
    const f = path.join(dir, "COMMIT_EDITMSG");
    fs.writeFileSync(f, msg);
    return rodar([gate, f], { env: { TARS_PROJECT: dir } });
  };

  it("fix que NAO toca teste reprova (a correcao sem prova)", () => {
    const r = valida(FIX, repoCom(["tools/framework/tars-verify.mjs"]));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/TARS-RED-1|TESTE/);
  });

  it("fix que toca um *.test.mjs passa", () => {
    const r = valida(FIX, repoCom(["tools/framework/tars-verify.mjs", "tools/framework/tars-verify.test.mjs"]));
    expect(r.status).toBe(0);
  });

  it("fix que toca teste em shell passa: *.test.sh, *_test.sh, *.bats e test/ (Endurance, 14/10)", () => {
    for (const t of ["tools/gen-catalogo.test.sh", "tools/x_test.sh", "test/x.bats", "test/node-bun/test.sh", ".ai/guards/test-x.sh"]) {
      expect(valida(FIX, repoCom(["tools/framework/tars-verify.mjs", t])).status).toBe(0);
    }
  });

  it("fix que toca um test_*.py passa", () => {
    const r = valida(FIX, repoCom(["tools/framework/rename.py", "tools/framework/rename_test.py"]));
    expect(r.status).toBe(0);
  });

  it("fix so' de doc escapa com No-Test: <motivo>", () => {
    const r = valida(`${FIX}\nNo-Test: correcao de comentario em doc, sem codigo executavel afetado\n`, repoCom(["docs/X.md"]));
    expect(r.status).toBe(0);
  });

  it("No-Test curto NAO escapa (motivo >= 10 chars)", () => {
    const r = valida(`${FIX}\nNo-Test: typo\n`, repoCom(["docs/X.md"]));
    expect(r.status).not.toBe(0);
  });

  it("feat nao paga o teste vermelho (so' o fix)", () => {
    const r = valida("✨ feat(hub): mexe no motor\n\nLesson: o parser acumulava na secao errada\n", repoCom(["tools/framework/x.mjs"]));
    expect(r.status).toBe(0);
  });

  it("sem repo git nao julga (fixture isolada, nao falso-positivo)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-red-nogit-"));
    const f = path.join(dir, "COMMIT_EDITMSG");
    fs.writeFileSync(f, FIX);
    const r = rodar([gate, f], { env: { TARS_PROJECT: dir } });
    expect(r.status).toBe(0);
  });
});

// TARS-SWALLOW-1: erro engolido (`catch {}` / `except: pass`) esconde a falha. O gate le'
// os arquivos STAGED do TARS_PROJECT; a fixture monta um repo minimo com o arquivo em stage.
describe("gate action-idempotent — acionador de acao feito a mao", () => {
  const gate = GATE("action-idempotent", "gate.mjs");
  const repoCom = (nome, conteudo) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-action-"));
    const g = (a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    g(["init", "-q"]); g(["config", "user.email", "t@t.local"]); g(["config", "user.name", "t"]);
    const p = path.join(dir, nome);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, conteudo);
    g(["add", "--", nome]);
    return dir;
  };
  const roda = (dir, params) => rodar([gate], { env: { TARS_PROJECT: dir, TARS_GATE_PARAMS: params ?? "" } });

  it("listener async de click/submit em JS puro reprova com arquivo:linha", () => {
    const r = roda(repoCom("pages/a.mjs", "const x = 1\nb.addEventListener('click', async () => { await f() })\n"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/pages\/a\.mjs:2/);
    expect(roda(repoCom("pages/b.mjs", "f.addEventListener(\"submit\", async (e) => {})\n")).status).toBe(1);
  });

  it("handler async inline em JSX e setBusy(true) a mao reprovam", () => {
    expect(roda(repoCom("c/a.tsx", "<button onClick={async () => save()}>x</button>\n")).status).toBe(1);
    expect(roda(repoCom("c/b.tsx", "function go() { setBusy(true); save() }\n")).status).toBe(1);
  });

  it("primitiva, listener sincrono, teste e comentario passam", () => {
    expect(roda(repoCom("c/ok.tsx", "const { run } = useAction(save)\n<button onClick={() => run()}>x</button>\n")).status).toBe(0);
    expect(roda(repoCom("p/ok.mjs", "b.addEventListener('click', () => action(b, go))\n")).status).toBe(0);
    expect(roda(repoCom("c/a.test.tsx", "<button onClick={async () => save()}>x</button>\n")).status).toBe(0);
    expect(roda(repoCom("p/c.mjs", "// b.addEventListener('click', async () => {})\n")).status).toBe(0);
  });

  it("o arquivo da primitiva declarado em `primitive` fica isento", () => {
    const dir = repoCom("components/action-button.tsx", "export function useAction() { setPending(true) }\n");
    expect(roda(dir).status).toBe(1);
    expect(roda(dir, JSON.stringify({ primitive: ["components/action-button.tsx"] })).status).toBe(0);
  });
});

describe("gate lint-swallow — erro engolido (TARS-SWALLOW-1)", () => {
  const gate = GATE("lint-swallow", "gate.mjs");
  const repoCom = (nome, conteudo) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-swallow-"));
    const g = (a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    g(["init", "-q"]); g(["config", "user.email", "t@t.local"]); g(["config", "user.name", "t"]);
    const p = path.join(dir, nome);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, conteudo);
    g(["add", "--", nome]);
    return dir;
  };
  const roda = (dir, params) => rodar([gate], { env: { TARS_PROJECT: dir, TARS_GATE_PARAMS: params ?? "" } });

  it("`catch` com corpo vazio no staged reprova com arquivo:linha", () => {
    const r = roda(repoCom("src/a.mjs", "try { f() } catch" + " {}\n"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/src\/a\.mjs:1/);
  });

  it("`catch (e)` com so comentario no corpo, de uma linha, reprova", () => {
    const r = roda(repoCom("src/b.ts", "try { f() } catch (e)" + " { /* ignora */ }\n"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/src\/b\.ts:1/);
  });

  it("`except: pass` em Python reprova (uma linha e bloco), inclusive `except Exception:`", () => {
    expect(roda(repoCom("a.py", "try:\n    f()\nexcept: pass\n")).status).toBe(1);
    const r = roda(repoCom("b.py", "try:\n    f()\nexcept Exception:\n    pass\n"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/b\.py:3/);
  });

  it("shell: `git commit` filtrado ou anulado reprova; commit normal passa (BUG-7)", () => {
    expect(roda(repoCom("a.sh", "git commit -m x | grep erro\n")).status).toBe(1);
    expect(roda(repoCom("b.sh", "git commit -m x || true\n")).status).toBe(1);
    expect(roda(repoCom("c.sh", "git commit -m x\nls | grep y\n")).status).toBe(0);
  });

  it("Rust: descarte solto reprova; uso do valor e motivo escrito passam (BUG-7)", () => {
    expect(roda(repoCom("a.rs", "    let _ = f();\n")).status).toBe(1);
    expect(roda(repoCom("b.rs", "    f().ok();\n")).status).toBe(1);
    expect(roda(repoCom("c.rs", "    let x = f().ok();\n")).status).toBe(0);
    expect(roda(repoCom("d.rs", "    let v = g\n        .ok();\n")).status).toBe(0);
    expect(roda(repoCom("e.rs", "    let _guard = l.lock();\n")).status).toBe(0);
    expect(roda(repoCom("f.rs", "    let _ = tx.send(1); // receptor pode ter saido\n")).status).toBe(0);
  });

  it("arquivo limpo passa (catch que trata e except que propaga)", () => {
    expect(roda(repoCom("src/ok.mjs", "try { f() } catch (e) { log(e); throw e }\n")).status).toBe(0);
    expect(roda(repoCom("ok.py", "try:\n    f()\nexcept ValueError as e:\n    raise\n")).status).toBe(0);
  });

  it("comentario com `except: pass` NAO reprova (o codigo e' que conta)", () => {
    expect(roda(repoCom("c.py", "# nunca use except: pass aqui\nx = 1\n")).status).toBe(0);
  });

  it("allow isenta o trecho declarado nos params", () => {
    const dir = repoCom("vendor/lib.mjs", "try { f() } catch" + " {}\n");
    expect(roda(dir, JSON.stringify({ allow: ["vendor/"] })).status).toBe(0);
    expect(roda(dir, "").status).toBe(1);
  });

  it("sem repo git nao julga (fixture isolada, nao falso-positivo)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-swallow-nogit-"));
    fs.writeFileSync(path.join(dir, "a.mjs"), "try { f() } catch" + " {}\n");
    expect(roda(dir).status).toBe(0);
  });
});

describe("gate lint-swallow — LINHA DE BASE (B3.3)", () => {
  const gate = GATE("lint-swallow", "gate.mjs");
  const lib = path.join(HERE, "..", "..", ".ai", "gates", "lib-baseline.mjs");
  const repoCom = (conteudo) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-base-"));
    const g = (a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    g(["init", "-q"]); g(["config", "user.email", "t@t.local"]); g(["config", "user.name", "t"]);
    fs.writeFileSync(path.join(dir, "a.mjs"), conteudo);
    g(["add", "--", "a.mjs"]);
    return dir;
  };
  const roda = (dir) => rodar([gate], { env: { TARS_PROJECT: dir, TARS_GATE: "lint-swallow" } });
  const gravaBase = (dir, hash) => {
    fs.mkdirSync(path.join(dir, ".ai"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".ai", "gates-baseline.json"), JSON.stringify({ versao: 1, gates: { "lint-swallow": [{ key: "a.mjs:1", hash }] } }));
  };

  it("o adotado na base ISENTA; so' o NOVO reprova", async () => {
    const mod = await import(lib);
    const dir = repoCom("try { f() } catch {}\n");
    gravaBase(dir, mod.hashTrecho("try { f() } catch {}")); // a linha crua do disco
    const r = roda(dir);
    expect(r.status).toBe(0); // o achado e' divida adotada
  });

  it("base com hash de OUTRO trecho NAO isenta (o conteudo manda)", () => {
    const dir = repoCom("try { f() } catch {}\n");
    gravaBase(dir, "0000000000000000");
    expect(roda(dir).status).toBe(1);
  });
});

describe("gate lint-swallow — so' o RASTREADO (regra do dono, 14/10)", () => {
  const gate = GATE("lint-swallow", "gate.mjs");
  const roda = (dir) => rodar([gate], { env: { TARS_PROJECT: dir, TARS_GATE: "lint-swallow" } });

  it("`.cache/` gitignored SO' no disco nao entra: o gate julga o INDICE, nao a arvore", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-swallow-tracked-"));
    const g = (a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    g(["init", "-q"]); g(["config", "user.email", "t@t.local"]); g(["config", "user.name", "t"]);
    fs.writeFileSync(path.join(dir, ".gitignore"), ".cache/\n");
    fs.mkdirSync(path.join(dir, ".cache"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".cache", "sujo.mjs"), "try { f() } catch {}\n"); // sujo, na arvore
    fs.writeFileSync(path.join(dir, "limpo.mjs"), "export const a = 1\n");
    g(["add", "--", ".gitignore", "limpo.mjs"]);
    // O `sujo.mjs` existe no disco e nao esta' no indice: nao e' superficie de gate nenhum.
    expect(roda(dir).status).toBe(0);
  });
});

describe("gate gitleaks", () => {
  const gate = GATE("gitleaks", "gate.mjs");

  it("sem o binario REPROVA (fail-closed, dev.21)", () => {
    // Kipp, 14/10: com exit 0 o commit da adocao passou sem varredura nenhuma.
    const r = rodar([gate], { env: { TARS_PROJECT: os.tmpdir(), PATH: "/nonexistent" } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/binario ausente/i);
  });
});

describe("gate no-add-all", () => {
  const gate = GATE("no-add-all", "no-add-all.mjs");
  const payload = (command) =>
    JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });

  it.each(["git add -A", "git add .", "git add --all", "git add -f .cache/x", "git commit -a"])(
    "barra %s com exit 2 (o harness le' isso)",
    (cmd) => {
      const r = rodar([gate], { input: payload(cmd) });
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/ADD AMPLO BARRADO/);
    },
  );

  it.each(["git add -- src/a.ts", "git commit -F msg -- src/a.ts", "git status", "ls -la", "git add -- a.txt\ngit commit -q -F - <<'M'\nmsg\nM\ngit push -q -u origin x"])(
    "deixa passar %s",
    (cmd) => {
      const r = rodar([gate], { input: payload(cmd) });
      expect(r.status).toBe(0);
    },
  );

  it("falha ABERTA em payload vazio/roto", () => {
    expect(rodar([gate], { input: "" }).status).toBe(0);
    expect(rodar([gate], { input: "{nao-e-json" }).status).toBe(0);
  });
});

// B1.4: nada em producao muda sem ordem direta do dono. A ordem viaja na linha do
// comando (`TARS_PROD_ORDER=...`); sem ela o gate barra a MUDANCA e deixa a leitura.
describe("gate prod-guard — ordem direta do dono (B1.4)", () => {
  const gate = GATE("prod-guard", "gate.mjs");
  const payload = (command) =>
    JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });

  it.each([
    "docker compose up -d",
    "docker compose down",
    "docker stack deploy -c x.yml app",
    "systemctl restart nginx",
    "kubectl rollout restart deploy/api",
    "helm upgrade app ./chart",
    "git push --force origin main",
  ])("barra %s com exit 2", (cmd) => {
    const r = rodar([gate], { input: payload(cmd) });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/PROD BARRADO/);
  });

  it.each([
    "docker ps",
    "docker compose config",
    "systemctl status nginx",
    "kubectl get pods",
    "curl -s localhost:47000/health",
    "git push origin main",
  ])("deixa passar a leitura %s", (cmd) => {
    const r = rodar([gate], { input: payload(cmd) });
    expect(r.status).toBe(0);
  });

  it("a ordem direta do dono libera o comando", () => {
    const r = rodar([gate], { input: payload("TARS_PROD_ORDER=2026-10-11 docker compose up -d") });
    expect(r.status).toBe(0);
  });

  it("falha ABERTA em payload vazio/roto", () => {
    expect(rodar([gate], { input: "" }).status).toBe(0);
    expect(rodar([gate], { input: "{nao-e-json" }).status).toBe(0);
  });
});

describe("gate release-guard", () => {
  const gate = GATE("release-guard", "gate.mjs");
  const V = "0.0.1-dev.6";

  // Repo de fixture com commit: o gate compara `.ai/VERSION` do worktree com o HEAD.
  // `staged` (arquivos do commit) e' injetado pelo proprio `julgar`; a ponta CLI le o git.
  function repo({ versaoHead = V, versaoAtual = V, arquivos = [], changelogStaged = false } = {}) {
    const dir = tmp();
    const git = (...args) => execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
    execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" });
    fs.mkdirSync(path.join(dir, ".ai"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".ai", "VERSION"), `${versaoHead}\n`);
    git("add", ".ai/VERSION");
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "base");
    fs.writeFileSync(path.join(dir, ".ai", "VERSION"), `${versaoAtual}\n`);
    for (const a of arquivos) {
      fs.mkdirSync(path.dirname(path.join(dir, a)), { recursive: true });
      fs.writeFileSync(path.join(dir, a), "x\n");
      git("add", a);
    }
    if (changelogStaged) {
      fs.writeFileSync(path.join(dir, "CHANGELOG.md"), "## 0.0.1-dev.7\n");
      git("add", "CHANGELOG.md");
    }
    return dir;
  }

  const julgar = async (dir, mensagem = "") => {
    const mod = await import(path.join(HERE, "..", "..", ".ai", "gates", "release-guard", "gate.mjs"));
    return mod.julgar(dir, { mensagem });
  };

  it("REPROVA motor tocado sem subir versao nem CHANGELOG", () => {
    return julgar(repo({ arquivos: ["tools/framework/tars-sync.mjs"] })).then((r) => {
      expect(r.ok).toBe(false);
      expect(r.motivo).toMatch(/VERSION|CHANGELOG/);
    });
  });

  it("REPROVA quando sobe a versao mas falta o CHANGELOG", () =>
    julgar(repo({ versaoAtual: "0.0.1-dev.7", arquivos: ["tools/framework/tars-sync.mjs"] })).then((r) =>
      expect(r.ok).toBe(false),
    ));

  it("APROVA versao + CHANGELOG juntos", () =>
    julgar(repo({ versaoAtual: "0.0.1-dev.7", arquivos: ["tools/framework/tars-sync.mjs", ".ai/VERSION"], changelogStaged: true })).then(
      (r) => expect(r.ok).toBe(true),
    ));

  it("APROVA `No-Release: <motivo>` no corpo", () =>
    julgar(repo({ arquivos: [".ai/guards/lib-json.sh"] }), "chore: ajuste\n\nNo-Release: regeneracao de indice\n").then((r) =>
      expect(r.ok).toBe(true),
    ));

  it("APROVA commit que nao toca o motor do Tars", () =>
    julgar(repo({ arquivos: ["docs/x.md"] })).then((r) => expect(r.ok).toBe(true)));

  it("REPROVA pela ponta CLI (exit 1) e passa com No-Release no COMMIT_EDITMSG", () => {
    const dir = repo({ arquivos: ["tools/framework/tars-sync.mjs"] });
    const r = rodar([gate], { env: { TARS_PROJECT: dir } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/RELEASE GUARD/);
    fs.writeFileSync(path.join(dir, ".git", "COMMIT_EDITMSG"), "chore: x\n\nNo-Release: regeneracao de indice\n");
    expect(rodar([gate], { env: { TARS_PROJECT: dir } }).status).toBe(0);
  });

  // O hook commit-msg passa o ARQUIVO da mensagem em argv[2]; no pre-commit ele ainda nao
  // existe, e por isso o gate vive no commit-msg (tars.toml). Aqui se prova a fonte direta.
  it("APROVA pelo ARQUIVO da mensagem em argv (a fonte do hook commit-msg)", () => {
    const dir = repo({ arquivos: ["tools/framework/tars-sync.mjs"] });
    const msg = path.join(dir, "MSG.txt");
    fs.writeFileSync(msg, "chore: x\n\nNo-Release: regeneracao de indice\n");
    const r = rodar([gate, msg], { env: { TARS_PROJECT: dir } });
    expect(r.status).toBe(0);
  });

  it("REPROVA sem No-Release mesmo com o arquivo da mensagem em argv", () => {
    const dir = repo({ arquivos: ["tools/framework/tars-sync.mjs"] });
    const msg = path.join(dir, "MSG.txt");
    fs.writeFileSync(msg, "chore: x\n\nsem escape\n");
    expect(rodar([gate, msg], { env: { TARS_PROJECT: dir } }).status).toBe(1);
  });

  // NUM WORKTREE `.git` e' um ARQUIVO (`gitdir: ...`), nao um diretorio: `join(root, '.git')`
  // nunca existe e o escape `No-Release:` era ignorado CALADO — o gate reprovava todo commit
  // isento feito em worktree (o bug conhecido). A mensagem mora no git-dir real.
  it("le o No-Release no COMMIT_EDITMSG de um WORKTREE (o `.git` e' arquivo)", () => {
    const dir = repo({ arquivos: [] });
    const wt = path.join(tmp(), "wt");
    execFileSync("git", ["-C", dir, "worktree", "add", "-q", "-b", "w/wt", wt], { stdio: "ignore" });
    // O motor visto do worktree: sem a correcao o gate nem acha a mensagem.
    fs.mkdirSync(path.join(wt, "tools/framework"), { recursive: true });
    fs.writeFileSync(path.join(wt, "tools/framework/tars-sync.mjs"), "x\n");
    execFileSync("git", ["-C", wt, "add", "tools/framework/tars-sync.mjs"], { stdio: "ignore" });
    const gitDir = execFileSync("git", ["-C", wt, "rev-parse", "--git-dir"], { encoding: "utf8" }).trim();
    expect(fs.statSync(path.join(wt, ".git")).isFile()).toBe(true); // a premissa do caso
    expect(rodar([gate], { env: { TARS_PROJECT: wt } }).status).toBe(1); // sem a mensagem, REPROVA
    const msgFile = path.join(path.isAbsolute(gitDir) ? gitDir : path.join(wt, gitDir), "COMMIT_EDITMSG");
    fs.writeFileSync(msgFile, "chore: x\n\nNo-Release: regeneracao de indice\n");
    expect(rodar([gate], { env: { TARS_PROJECT: wt } }).status).toBe(0);
  });

  // LEVEL change (release.md): dev.N -> dev.N+1 is the coord's call; dropping -dev,
  // bumping patch/minor/major or skipping N is the OWNER's, and the commit says so.
  const dev = { versaoHead: "0.0.1-dev.6", versaoAtual: "0.0.1-dev.7", arquivos: ["tools/framework/tars-sync.mjs"], changelogStaged: true };
  it("APROVA dev.N -> dev.N+1 sem Level-Approved", () => julgar(repo({ ...dev, versaoAtual: "0.0.1-dev.7" })).then((r) => expect(r.ok).toBe(true)));

  it.each([
    ["dropping -dev", "0.0.1-dev.6", "0.0.1"],
    ["patch", "0.0.1-dev.6", "0.0.2"],
    ["minor", "0.0.1-dev.6", "0.1.0"],
    ["major", "0.0.1-dev.6", "1.0.0"],
    ["skipping N", "0.0.1-dev.6", "0.0.1-dev.9"],
  ])("REPROVA %s sem Level-Approved", (_, versaoHead, versaoAtual) =>
    julgar(repo({ ...dev, versaoHead, versaoAtual })).then((r) => {
      expect(r.ok).toBe(false);
      expect(r.motivo).toMatch(/Level-Approved/);
    }),
  );

  it.each([
    ["dropping -dev", "0.0.1"],
    ["minor", "0.1.0"],
    ["skipping N", "0.0.1-dev.9"],
  ])("APROVA %s com Level-Approved do dono", (_, versaoAtual) =>
    julgar(repo({ ...dev, versaoAtual }), "✨ feat(tars): corte\n\nLevel-Approved: 2026-12-03 ordem do dono no canal\n").then((r) =>
      expect(r.ok).toBe(true),
    ),
  );

  it("REPROVA Level-Approved sem data", () =>
    julgar(repo({ ...dev, versaoAtual: "0.1.0" }), "x\n\nLevel-Approved: o dono aprovou\n").then((r) => expect(r.ok).toBe(false)));

  it("No-Release NAO isenta troca de nivel", () =>
    julgar(repo({ ...dev, versaoAtual: "0.0.1" }), "x\n\nNo-Release: regeneracao de indice\n").then((r) => expect(r.ok).toBe(false)));

  it("REPROVA -rc.M na fonte da versao (o RC e' tag)", () =>
    julgar(repo({ ...dev, versaoAtual: "0.0.1-dev.7-rc.1" }), "x\n\nLevel-Approved: 2026-12-03 canal\n").then((r) => {
      expect(r.ok).toBe(false);
      expect(r.motivo).toMatch(/-rc/);
    }));
});

describe("o catalogo passa no proprio lint-swallow (BUG-26)", () => {
  it("nenhum gate do catalogo engole erro", () => {
    const r = spawnSync(process.execPath, [GATE("lint-swallow", "gate.mjs"), "--findings"], {
      encoding: "utf8",
      env: { ...process.env, TARS_PROJECT: path.join(HERE, "..", "..") },
    });
    expect(r.stdout.split("\n").filter((l) => l.startsWith(".ai/gates/"))).toEqual([]);
  });
});

describe("commit-msg com campo ausente (Endurance, 01/11)", () => {
  it("bloco sem `porque` reprova nomeando o que falta, sem TypeError", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-cm-"));
    const msg = path.join(dir, "m");
    fs.writeFileSync(msg, "🐛 fix(x): y\n\nIncident:\n  sintoma: a\n  root cause: b\n  origin: c\n  hypotheses: d\n");
    const r = rodar([GATE("commit-msg", "gate.mjs"), msg], { env: { TARS_PROJECT: dir, TARS_ACTOR: "", CLAUDECODE: "" } });
    expect(r.status).toBe(1);
    expect(r.stderr).not.toMatch(/TypeError/);
    expect(r.stderr).toMatch(/why/);
  });
});

// Button que vira link (Base UI `render={<Link|a>}`) sem `nativeButton={false}`: o Base UI acusa erro no dev e o
// elemento perde a semantica de link (SELD Admin, 08/12/2026).
describe("gate button-native-link — Button renderizado como link sem nativeButton={false}", () => {
  const gate = GATE("button-native-link", "gate.mjs");
  const repoCom = (nome, conteudo) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-bnl-"));
    const g = (a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    g(["init", "-q"]); g(["config", "user.email", "t@t.local"]); g(["config", "user.name", "t"]);
    const p = path.join(dir, nome);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, conteudo);
    g(["add", "--", nome]);
    return dir;
  };
  const roda = (dir) => rodar([gate], { env: { TARS_PROJECT: dir, TARS_GATE_PARAMS: "" } });

  it("Button com render de Link ou <a> sem nativeButton reprova com arquivo:linha", () => {
    const r = roda(repoCom("c/a.tsx", "const x = 1\n<Button render={<Link href=\"/x\" />}>Ir</Button>\n"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/c\/a\.tsx:2/);
    expect(roda(repoCom("c/b.tsx", "<Button variant=\"ghost\" render={<a href=\"/x\" />}>Ir</Button>\n")).status).toBe(1);
  });

  it("com nativeButton={false}, render de outro elemento, teste e comentario passam", () => {
    expect(roda(repoCom("c/ok.tsx", "<Button nativeButton={false} render={<Link href=\"/x\" />}>Ir</Button>\n")).status).toBe(0);
    expect(roda(repoCom("c/ok2.tsx", "<Button render={<Link href=\"/x\" />} nativeButton={false}>Ir</Button>\n")).status).toBe(0);
    expect(roda(repoCom("c/ok3.tsx", "<Button render={<span />}>x</Button>\n")).status).toBe(0);
    expect(roda(repoCom("c/a.test.tsx", "<Button render={<Link href=\"/x\" />}>Ir</Button>\n")).status).toBe(0);
    expect(roda(repoCom("c/c.tsx", "// <Button render={<Link href=\"/x\" />}>Ir</Button>\n")).status).toBe(0);
  });
});

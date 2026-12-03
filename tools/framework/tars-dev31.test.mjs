// Consumer reports closed in dev.31: TARS-BUG-31, 33, 6 and B4, B5, B6, B8.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adopt } from "./tars-adopt.mjs";
import { listar } from "./tars-catalog.mjs";
import { format } from "./tars-doctrines.mjs";
import { selfUpdate, syncFailure } from "./tars-self-update.mjs";
import { bootPaths, missingBootPaths, nearestProject } from "./tars-sync.mjs";

const REPO = path.resolve(import.meta.dirname, "../..");
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|TARS_)/.test(k)));
let dir;
const put = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-dev31-"))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("dev.31 reports", () => {
  it("BUG-31: the manifest is found above, never past the repo root", () => {
    put("r/.ai/tars.toml", "");
    put("r/a/b/x", "");
    execFileSync("git", ["init", "-q", path.join(dir, "r")], { env: ENV });
    expect(nearestProject(path.join(dir, "r/a/b"))).toBe(path.join(dir, "r"));
    execFileSync("git", ["init", "-q", path.join(dir, "r/a")], { env: ENV });
    expect(nearestProject(path.join(dir, "r/a/b"))).toBe(null);
  });
  it("BUG-31: without a manifest the error says which folder was read", () => {
    execFileSync("git", ["init", "-q", dir], { env: ENV });
    const r = spawnSync(process.execPath, [path.join(REPO, "tools/framework/tars.mjs"), "secrets", "exec", "--", "true"], { cwd: dir, encoding: "utf8", env: ENV });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`no .ai/tars.toml in ${fs.realpathSync(dir)}`);
  });
  it("BUG-33: the boot cites the path that exists in the consumer and warns about the others", () => {
    put(".ai/base/governance/contrib.md", "x");
    put(".ai/governance/own.md", "x");
    const text = bootPaths(dir, "see `.ai/governance/contrib.md`, `.ai/governance/own.md`, `.ai/governance/release.md`, `.ai/memory/`");
    expect(text).toBe("see `.ai/base/governance/contrib.md`, `.ai/governance/own.md`, `.ai/governance/release.md`, `.ai/memory/`");
    put("CLAUDE.md", `<!-- tars:boot (gerado pelo tars sync; nao edite) -->\n${text}\n<!-- /tars:boot -->\n\`.ai/gates/mine.md\``);
    expect(missingBootPaths(dir)).toEqual([".ai/governance/release.md"]);
  });
  it("BUG-6: a failed sync says why", () => {
    expect(syncFailure({ status: 1, stderr: "engine != lock" })).toMatch(/exit 1.*engine != lock/);
    expect(syncFailure({ status: null, signal: "SIGKILL", stderr: "" })).toMatch(/SIGKILL.*no error output/);
  });
  it("B4: every guard has a description", () => {
    const guards = listar(REPO).filter((i) => i.area === "guards");
    expect(guards.length).toBeGreaterThan(0);
    expect(guards.filter((g) => g.resumo.length < 20)).toEqual([]);
  });
  it("B5: lock behind the engine asks for the upgrade", () => {
    put(".ai/tars.toml", '[tars]\nversion = "0.0.1-dev.1"\n');
    put(".ai/tars.lock", '{"tars":{"version":"0.0.1-dev.1"}}');
    const base = adopt({ project: dir }).itens.find((i) => i.id === "base");
    expect([base.estado, base.comando]).toEqual(["aviso", "tars sync --upgrade"]);
  });
  it("B6: a binary that belongs to mise is refused before any download", async () => {
    const fetchFn = () => { throw new Error("downloaded"); };
    await expect(selfUpdate({ exe: "/home/x/.local/share/mise/installs/tars/1/tars", atual: "0.0.1-dev.1", fetchFn, log: () => {}, nome: "tars-linux-amd64" })).rejects.toThrow(/belongs to mise/);
  });
  it("B8: doctrines of other projects are counted, not listed", () => {
    const out = [];
    const item = (status, id) => ({ status, id, onde: "x", gate: "y", detalhe: "z" });
    format({ itens: [item("OK", "git/a"), item("PROJETO", "segtools/b")], porStatus: { OK: 1, PHANTOM: 0, "SEM GATE": 0, DRIFT: 0, PROJETO: 1 } }, (l) => out.push(l));
    expect(out.join("\n")).toMatch(/git\/a/);
    expect(out.join("\n")).not.toMatch(/segtools\/b/);
    expect(out.join("\n")).toMatch(/PROJETO 1/);
  });
});

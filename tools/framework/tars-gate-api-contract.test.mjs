// Tests for the `api-contract` gate: versioned OpenAPI snapshot. The gate is a program, so every case is
// proven by exit code and message against a real temporary git repo with a real snapshot file.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashTrecho } from "../../.ai/gates/lib-baseline.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(HERE, "..", "..", ".ai", "gates", "api-contract", "gate.mjs");
const TARS = path.join(HERE, "tars.mjs");

const operation = (verb) => ({
  "x-permission": `product.users.${verb}`,
  responses: { 204: { description: "ok" } },
});

const ownOperation = (verb, justification) => ({
  ...operation(verb),
  "x-permission-justification": justification,
});

const INFO = { title: "Users API", version: "1.0.0" };

const DOC = (over = {}) => ({
  openapi: "3.0.0",
  info: INFO,
  paths: {
    "/users": {
      get: {
        "x-permission": "product.users.list",
        responses: {
          200: {
            content: {
              "application/json": {
                schema: { type: "object", required: ["id", "name"], properties: { id: { type: "integer" }, name: { type: "string" } } },
              },
            },
          },
        },
      },
      post: operation("create"),
    },
    ...over,
  },
});

/** Temp repo with `head` as the committed snapshot (null for the first snapshot) and `disk` as the working file. */
function repo(head, disk = head) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-api-"));
  const git = (...a) => {
    const r = spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
  };
  git("init", "-q");
  git("config", "user.email", "t@t.local");
  git("config", "user.name", "t");
  if (head !== null) {
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(head, null, 2));
    git("add", "--", "api.json");
  }
  git("commit", "-q", "--allow-empty", "-m", "initial version");
  fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(disk, null, 2));
  return dir;
}

const run = (dir, params, message, { stage = true } = {}) => {
  const argv = [GATE];
  if (message !== undefined) {
    const f = path.join(dir, "MSG");
    fs.writeFileSync(f, message);
    argv.push(f);
  }
  if (stage) spawnSync("git", ["add", "api.json"], { cwd: dir });
  const r = spawnSync(process.execPath, argv, {
    encoding: "utf8",
    env: { ...process.env, TARS_PROJECT: dir, TARS_GATE_PARAMS: JSON.stringify(params) },
  });
  return { status: r.status, stderr: r.stderr };
};
// The generator prints a file of the repo: the working `api.json` is the "current" contract.
const params = { snapshot: "api.json", command: "cat api.json" };

describe("gate api-contract", () => {
  it("generated contract equal to the snapshot passes (key order does not count)", () => {
    const dir = repo(DOC());
    const reordered = JSON.parse(JSON.stringify(DOC(), (_k, v) => v));
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(reordered));
    expect(run(dir, params).status).toBe(0);
  });

  it("generated contract different from the snapshot fails and asks to regenerate", () => {
    const dir = repo(DOC());
    // Adding a route in the working copy but not in the staged snapshot: drift.
    fs.writeFileSync(path.join(dir, "gen.json"), JSON.stringify(DOC({ "/teams": { get: operation("list") } })));
    const r = run(dir, { ...params, command: "cat gen.json" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/differs from the snapshot/);
    expect(r.stderr).toMatch(/regenerate/);
  });

  it("missing params fails closed", () => {
    const r = run(repo(DOC()), {});
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/`snapshot` and `command` are required/);
  });

  it("generator that fails fails the gate with its stderr", () => {
    const r = run(repo(DOC()), { snapshot: "api.json", command: "node -e \"console.error('boom');process.exit(2)\"" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/boom/);
  });

  it("validates permissions in the first version of the snapshot", () => {
    expect(run(repo(null, DOC()), params).status).toBe(0);
    const doc = DOC();
    delete doc.paths["/users"].get["x-permission"];
    expect(run(repo(null, doc), params).stderr).toMatch(/GET \/users.*R12/);
  });

  it("checks permissions through a local Path Item reference", () => {
    const doc = DOC({ "/people": { $ref: "#/components/pathItems/People~1List" } });
    doc.openapi = "3.1.0";
    doc.components = { pathItems: { "People/List": { get: { responses: { 204: { description: "ok" } } } } } };
    const result = run(repo(doc), params);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/GET \/people.*R12/);
  });

  it("accepts an OpenAPI 3.1 component document without HTTP paths", () => {
    const doc = { openapi: "3.1.0", info: INFO, components: { schemas: { User: { type: "object" } } } };
    const result = run(repo(doc), params);
    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    [{ ...DOC(), openapi: null }, /openapi.*version/],
    [{ ...DOC(), info: null }, /info.*title.*version/],
    [{ ...DOC(), paths: [] }, /paths.*object/],
    [{ openapi: "3.1.0", info: INFO }, /paths.*object/],
    [DOC({ "/people": null }), /Path Item.*\/people/],
    [DOC({ "/people": { get: null } }), /GET \/people.*object/],
    [DOC({ "/people": { $ref: "#/paths/~1missing" } }), /\/people.*cannot resolve.*~1missing/],
    [DOC({ "/people": { $ref: "#/paths/~1people" } }), /\/people.*circular.*~1people/],
    [DOC({ "/people": { summary: 42 } }), /Path Item \/people.*summary.*string/],
    [DOC({ "/people": { parameters: {} } }), /Path Item \/people.*parameters.*array/],
    [DOC({
      "/people": { $ref: "#/paths/~1users", summary: "People" },
      "/users": { summary: "Users" },
    }), /Path Item \/people.*summary.*more than once/],
  ])("rejects malformed route surfaces even when generator and snapshot agree", (doc, diagnostic) => {
    const result = run(repo(doc), params);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(diagnostic);
  });

  it("removed route fails without a Breaking trailer and passes with one", () => {
    const dir = repo(DOC());
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify({ ...DOC(), paths: {} }));
    const denied = run(dir, params);
    expect(denied.status).toBe(1);
    expect(denied.stderr).toMatch(/route\/method removed: GET \/USERS/);
    expect(run(dir, params, "✨ feat(api): drop users\n\nBreaking: users move to /v2/users\n").status).toBe(0);
  });

  it("repairs a legacy HEAD snapshot only with a Breaking trailer and a valid replacement", () => {
    const legacy = DOC({ "/people": { $ref: "#/paths/~1missing" } });
    const dir = repo(legacy, DOC());
    const withoutTrailer = run(dir, params, "Repair the snapshot\n");
    expect(withoutTrailer.status).toBe(1);
    expect(withoutTrailer.stderr).toMatch(/without the `Breaking: <reason>` trailer/);
    expect(withoutTrailer.stderr).toMatch(/HEAD:api\.json: Path Item \/people.*cannot resolve/);

    const trailer = "Breaking: replace an unresolvable legacy Path Item\n";
    const repaired = run(dir, params, trailer);
    expect(repaired.status, repaired.stderr).toBe(0);
    expect(repaired.stderr).toMatch(/HEAD:api\.json: Path Item \/people.*cannot resolve/);

    const invalid = DOC({ "/people": { $ref: "#/paths/~1still-missing" } });
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(invalid));
    const notRepaired = run(dir, params, trailer);
    expect(notRepaired.status).toBe(1);
    expect(notRepaired.stderr).toMatch(/api\.json: Path Item \/people.*cannot resolve.*~1still-missing/);
  });

  it("without a message file (wired in pre-commit) a break fails naming the wiring, not the trailer", () => {
    const dir = repo(DOC());
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify({ ...DOC(), paths: {} }));
    const noMessage = run(dir, params);
    expect(noMessage.status).toBe(1);
    expect(noMessage.stderr).toMatch(/no commit message to read `Breaking:` from/);
    expect(noMessage.stderr).toMatch(/commit-msg hook/);
    const noTrailer = run(dir, params, "✨ feat(api): drop users\n");
    expect(noTrailer.status).toBe(1);
    expect(noTrailer.stderr).toMatch(/without the `Breaking: <reason>` trailer/);
  });

  it("removed method of a kept route fails", () => {
    const dir = repo(DOC());
    const doc = DOC();
    delete doc.paths["/users"].post;
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
    const r = run(dir, params);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/POST \/USERS/);
  });

  it("removed required response field fails", () => {
    const dir = repo(DOC());
    const doc = DOC();
    doc.paths["/users"].get.responses[200].content["application/json"].schema.required = ["id"];
    delete doc.paths["/users"].get.responses[200].content["application/json"].schema.properties.name;
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
    const r = run(dir, params);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/required response field removed: GET \/USERS 200\.name/);
  });

  it("changed type of a required response field fails", () => {
    const dir = repo(DOC());
    const doc = DOC();
    doc.paths["/users"].get.responses[200].content["application/json"].schema.properties.id = { type: "string" };
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
    const r = run(dir, params);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/type changed: GET \/USERS 200\.id integer -> string/);
  });

  it("an unchanged OpenAPI 3.1 union type is not breaking (compared by value, order-free)", () => {
    const doc = (type) => {
      const d = DOC();
      d.openapi = "3.1.0";
      d.paths["/users"].get.responses[200].content["application/json"].schema.properties.name = { type };
      return d;
    };
    expect(run(repo(doc(["string", "null"])), params).status).toBe(0);
    expect(run(repo(doc(["string", "null"]), doc(["null", "string"])), params).status).toBe(0);
    const r = run(repo(doc(["string", "null"]), doc(["integer", "null"])), params);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/type changed: GET \/USERS 200\.name null,string -> integer,null/);
  });

  it("adding an optional field or a new route is not breaking", () => {
    const doc = DOC();
    doc.paths["/users"].get.responses[200].content["application/json"].schema.properties.age = { type: "integer" };
    doc.paths["/teams"] = { get: { ...operation("list"), "x-permission": "product.teams.list" } };
    expect(run(repo(DOC(), doc), params).status).toBe(0);
  });

  it("reduced one required field plus a `Breaking:` trailer passes (the dangerous case stays barred without it)", () => {
    const dir = repo(DOC());
    const doc = DOC();
    doc.paths["/users"].get.responses[200].content["application/json"].schema.required = ["id"];
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
    // Same break, no trailer: still denied. Trailer: passes.
    expect(run(dir, params, "🐛 fix(api): name optional\n").status).toBe(1);
    expect(run(dir, params, "✨ feat(api): name optional\n\nBreaking: the name is unknown for anonymous users\n").status).toBe(0);
  });

  it("reads the staged snapshot, not the working copy", () => {
    const doc = DOC();
    doc.paths["/users"].get.summary = "List users";
    const dir = repo(DOC(), doc);
    run(dir, params);
    fs.writeFileSync(path.join(dir, "gen.json"), JSON.stringify(doc));
    const p = { snapshot: "api.json", command: "cat gen.json" };
    fs.writeFileSync(path.join(dir, "api.json"), "{}");
    const r = spawnSync(process.execPath, [GATE], { cwd: dir, encoding: "utf8", env: { ...process.env, TARS_PROJECT: dir, TARS_GATE_PARAMS: JSON.stringify(p) } });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("follows $ref: a required field removed from a component is breaking", () => {
    const doc = (required) => ({
      openapi: "3.0.0",
      info: INFO,
      paths: { "/u": { get: { ...operation("get"), responses: { 200: { content: { "application/json": { schema: { $ref: "#/components/schemas/U" } } } } } } } },
      components: { schemas: { U: { type: "object", required, properties: { id: { type: "integer" }, name: { type: "string" } } } } },
    });
    const dir = repo(doc(["id", "name"]));
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc(["id"])));
    const r = run(dir, params);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/GET \/U 200\.name/);
  });

  describe("route style (api-standards R2/R4)", () => {
    const styled = (routes) => DOC(
      Object.fromEntries(routes.map((route) => [
        route, { post: route.endsWith(":cancelOrder")
          ? ownOperation("cancelOrder", { risk: "Terminates fulfillment and refunds payment" })
          : operation("create") },
      ])),
    );

    it("verb in the path warns by default and passes", () => {
      const r = run(repo(styled(["/sign-in/email", "/two-factor/enable"])), params);
      expect(r.status).toBe(0);
      expect(r.stderr).toMatch(/warning: route style/);
      expect(r.stderr).toMatch(/\/sign-in\/email: verb `sign-in`/);
      expect(r.stderr).toMatch(/\/two-factor\/enable: verb `enable`/);
    });

    it("verb in the path fails with route_style block", () => {
      const r = run(repo(styled(["/sign-out"])), { ...params, route_style: "block" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/violates api-standards/);
    });

    it("resources and a custom method on the last segment pass in block mode", () => {
      const r = run(repo(styled(["/v1/me/sessions", "/v1/me/sessions/{id}", "/v1/orders/{id}:cancelOrder"])), { ...params, route_style: "block", own_verbs: ["cancelOrder"] });
      expect(r.status).toBe(0);
      expect(r.stderr).not.toMatch(/route style/);
    });

    it("custom method before the last segment fails in block mode", () => {
      const r = run(repo(styled(["/v1/orders:cancel/{id}"])), { ...params, route_style: "block" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/only on the last segment/);
    });

    it("exempt prefixes (protocol endpoints) are not judged", () => {
      const r = run(repo(styled(["/oauth2/token", "/.well-known/openid-configuration"])), { ...params, route_style: "block", route_exempt: ["/oauth2", "/.well-known"] });
      expect(r.status).toBe(0);
    });

    it("unknown route_style fails closed", () => {
      const r = run(repo(DOC()), { ...params, route_style: "maybe" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/route_style must be/);
    });
  });

  describe("permissions and verbs (api-standards R10–R12)", () => {
    const contract = (route, method, op) => DOC({ [route]: { [method]: op } });

    it("accepts the standard verbs and a declared custom action", () => {
      const doc = DOC();
      Object.assign(doc.paths, {
        "/users/{id}": {
          get: operation("get"), patch: operation("update"), put: operation("update"), delete: operation("delete"),
        },
        "/users/{id}:undelete": { post: operation("undelete") },
        "/users/{id}:approveChange": { post: ownOperation("approveChange", { owner: "Change review team" }) },
      });
      expect(run(repo(doc), { ...params, route_style: "block", own_verbs: ["approveChange"] }).status).toBe(0);
    });

    it.each([
      ["get", "/users", {}, "R12", /declare .*x-permission/],
      ["get", "/users", { "x-permission": "product.users.read-all" }, "R12", /<product>\.<resource>\.<verb>/],
      ["get", "/users", { "x-permission": ["product.users.list"] }, "R12", /<product>\.<resource>\.<verb>/],
      ["post", "/users:manage", operation("manage"), "R11", /own_verbs/],
      ["post", "/users", operation("list"), "R10", /GET/],
      ["get", "/users", operation("create"), "R10", /POST/],
      ["post", "/users", operation("undelete"), "R10", /POST .*:undelete/],
      ["get", "/users:approveChange", operation("approveChange"), "R11", /POST .*:approveChange/],
      ["post", "/users:approveChange/extra", operation("approveChange"), "R11", /POST .*:approveChange/],
      ["post", "/users:other", operation("approveChange"), "R11", /POST .*:approveChange/],
    ])("rejects %s %s with operation %j (%s)", (method, route, op, rule, fix) => {
      const doc = contract(route, method, op);
      const result = run(repo(DOC(), doc), { ...params, own_verbs: ["approveChange"] }, "Breaking: route changed\n");
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`${method.toUpperCase()} ${route}`);
      expect(result.stderr).toContain(rule);
      expect(result.stderr).toMatch(fix);
    });

    it("honors R8 for the configured protocol subtree only", () => {
      const doc = contract("/oauth2/token", "post", {});
      const settings = { ...params, route_style: "block", route_exempt: ["/oauth2"] };
      const protocol = run(repo(doc), settings, undefined, { stage: false });
      expect(protocol.status, protocol.stderr).toBe(0);
      doc.paths["/oauth2-other/token"] = { post: {} };
      const neighboringRoute = run(repo(doc), settings, undefined, { stage: false });
      expect(neighboringRoute.status).toBe(1);
      expect(neighboringRoute.stderr).toMatch(/POST \/oauth2-other\/token.*R12/);
    });

    it("checks drift and breaking changes for R8 protocol routes", () => {
      const protocol = contract("/oauth2/token", "post", { responses: { 200: { description: "Token issued" } } });
      const dir = repo(protocol, DOC());
      const settings = { ...params, route_exempt: ["/oauth2"] };
      fs.writeFileSync(path.join(dir, "gen.json"), JSON.stringify(protocol));
      const drift = run(dir, { ...settings, command: "cat gen.json" });
      expect(drift.status).toBe(1);
      expect(drift.stderr).toMatch(/generated contract differs/);
      const breaking = run(dir, settings, "Remove old token endpoint\n");
      expect(breaking.status).toBe(1);
      expect(breaking.stderr).toMatch(/route\/method removed: POST \/OAUTH2\/TOKEN/);
    });

    it("accepts the R10 undelete subresource in block mode", () => {
      const result = run(repo(contract("/users/{id}/undelete", "post", operation("undelete"))), {
        ...params, route_style: "block",
      });
      expect(result.status, result.stderr).toBe(0);
    });

    it("requires the permission verb to match an explicit route action", () => {
      const result = run(repo(contract("/users/{id}:archive", "post", operation("create"))), params);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/POST \/users\/\{id\}:archive.*R10.*archive/);
    });

    it("rejects a generic manage action even when declared and justified", () => {
      const op = { ...operation("manage"), "x-permission-justification": { risk: "All CRUD operations" } };
      const result = run(repo(contract("/users/{id}:manage", "post", op)), { ...params, own_verbs: ["manage"] });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/R11.*manage/);
    });

    it("requires the operation to justify its own verb by risk or owner", () => {
      const op = { ...operation("approveChange"), "x-permission-justification": { owner: " " } };
      const result = run(repo(contract("/users/{id}:approveChange", "post", op)), { ...params, own_verbs: ["approveChange"] });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/R11.*x-permission-justification/);
    });

    it.each([undefined, "", "invalid"])("refuses an exemption with hash %j", (hash) => {
      const doc = contract("/users", "get", { summary: "List users" });
      const dir = repo(doc);
      fs.mkdirSync(path.join(dir, ".ai"));
      fs.writeFileSync(path.join(dir, ".ai", "gates-baseline.json"), JSON.stringify({
        versao: 1, gates: { "api-contract": [{ key: "api.json#GET /users [R12 missing-permission]", hash }] },
      }));
      const result = run(dir, params, undefined, { stage: false });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/GET \/users.*R12/);
    });

    it("uses the indexed baseline in commit mode and the working baseline in proof mode", () => {
      const doc = contract("/users", "get", { summary: "List users" });
      const dir = repo(DOC(), doc);
      const key = "api.json#GET /users [R12 missing-permission]";
      const hash = hashTrecho(JSON.stringify(doc.paths["/users"].get));
      const baselinePath = ".ai/gates-baseline.json";
      fs.mkdirSync(path.join(dir, ".ai"));
      fs.writeFileSync(path.join(dir, baselinePath), JSON.stringify({ versao: 1, gates: { "api-contract": [{ key, hash }] } }));
      const proof = run(dir, params, undefined, { stage: false });
      expect(proof.status, proof.stderr).toBe(0);
      expect(run(dir, params).stderr).toMatch(/GET \/users.*R12/);
      expect(spawnSync("git", ["add", baselinePath], { cwd: dir }).status).toBe(0);
      fs.writeFileSync(path.join(dir, baselinePath), "{}");
      const result = run(dir, params, "Breaking: response fields moved\n");
      expect(result.status, result.stderr).toBe(0);
    });

    it("adopts legacy operations through the commit-msg manifest and refuses new or changed debt", () => {
      const doc = contract("/users", "get", {});
      doc.paths["/users:approveChange"] = { post: ownOperation("approveChange", { owner: "Change review team" }) };
      const dir = repo(doc);
      fs.cpSync(path.dirname(path.dirname(GATE)), path.join(dir, ".ai", "base", "gates"), { recursive: true });
      fs.writeFileSync(path.join(dir, ".ai", "tars.toml"), `
[gates]
commit-msg = ["api-contract"]
[gates.params.api-contract]
snapshot = ${JSON.stringify(params.snapshot)}
command = ${JSON.stringify(params.command)}
own_verbs = ["approveChange"]
`);
      const baseline = (...args) => spawnSync(process.execPath, [TARS, "gates", "baseline", ...args], {
        cwd: dir, encoding: "utf8", env: { ...process.env, TARS_PROJECT: dir },
      });
      const result = baseline();
      expect(result.status, result.stderr).toBe(0);
      const file = path.join(dir, ".ai", "gates-baseline.json");
      expect(JSON.parse(fs.readFileSync(file, "utf8")).gates["api-contract"]).toHaveLength(1);

      fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
      const gateParams = { ...params, own_verbs: ["approveChange"] };
      expect(run(dir, gateParams, undefined, { stage: false }).status).toBe(0);
      expect(spawnSync("git", ["add", ".ai/gates-baseline.json"], { cwd: dir }).status).toBe(0);

      doc.paths["/users"].post = { responses: {} };
      fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
      const newDebt = run(dir, gateParams);
      expect(newDebt.status).toBe(1);
      expect(newDebt.stderr).toMatch(/POST \/users.*R12/);
      expect(newDebt.stderr).not.toMatch(/GET \/users.*R12/);

      doc.paths["/users"].get.summary = "Changed operation";
      fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
      expect(run(dir, gateParams).stderr).toMatch(/GET \/users.*R12/);

      doc.paths["/users"] = { get: operation("list"), post: operation("create") };
      fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify(doc));
      expect(baseline("--prune").status).toBe(0);
      expect(JSON.parse(fs.readFileSync(file, "utf8")).gates).toEqual({});
    });

    it("preserves the baseline when the findings subprocess exceeds its output limit", () => {
      const dir = repo(DOC());
      fs.mkdirSync(path.join(dir, ".ai"));
      fs.writeFileSync(path.join(dir, ".ai", "tars.toml"), '[gates]\npre-commit = ["./findings.mjs"]\n');
      fs.writeFileSync(path.join(dir, "findings.mjs"), `
import { writeFileSync } from 'node:fs';
writeFileSync(1, 'api.json:1\\n'.repeat(200_000));
`);
      const file = path.join(dir, ".ai", "gates-baseline.json");
      const exemption = '{"versao":1,"gates":{"./findings.mjs":[{"key":"api.json:1","hash":"0123456789abcdef"}]}}\n';
      fs.writeFileSync(file, exemption);
      const result = spawnSync(process.execPath, [TARS, "gates", "baseline", "--prune"], {
        cwd: dir, encoding: "utf8",
      });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toMatch(/\.\/findings\.mjs:.*ENOBUFS/);
      expect(fs.readFileSync(file, "utf8")).toBe(exemption);
    });

    it.each([[], ["--prune"]].map((flags) => [flags]))(
      "preserves the baseline for a structured finding with a missing file (flags: %j)", (flags) => {
        const dir = repo(DOC());
        fs.mkdirSync(path.join(dir, ".ai"));
        fs.writeFileSync(path.join(dir, ".ai", "tars.toml"), '[gates]\npre-commit = ["./findings.mjs"]\n');
        const hash = hashTrecho("an existing finding");
        const records = [
          { key: "existing", file: "api.json", hash },
          { key: "missing", file: "missing.json", hash },
        ];
        fs.writeFileSync(path.join(dir, "findings.mjs"),
          `console.log(${JSON.stringify(records.map((record) => JSON.stringify(record)).join("\n"))});\n`);
        const file = path.join(dir, ".ai", "gates-baseline.json");
        const exemption = JSON.stringify({ versao: 1, gates: { "./findings.mjs": [{ key: "missing", hash }] } }) + "\n";
        fs.writeFileSync(file, exemption);

        const result = spawnSync(process.execPath, [TARS, "gates", "baseline", ...flags], { cwd: dir, encoding: "utf8" });
        expect(result.status, result.stderr).toBe(1);
        expect(result.stderr).toMatch(/cannot collect findings for \.\/findings\.mjs:.*missing\.json/);
        expect(fs.readFileSync(file, "utf8")).toBe(exemption);
      },
    );

    it.each([
      ["echo 'generator unavailable' >&2; exit 2", true, /generator unavailable/],
      [params.command, false, /cannot read the staged snapshot/],
      ["head -c 2097152 /dev/zero", true, /ENOBUFS/],
    ])("preserves the baseline when collection fails for %s", (command, trackSnapshot, diagnostic) => {
      const dir = trackSnapshot ? repo(DOC()) : repo(null, DOC());
      fs.cpSync(path.dirname(path.dirname(GATE)), path.join(dir, ".ai", "base", "gates"), { recursive: true });
      fs.writeFileSync(path.join(dir, ".ai", "tars.toml"), `
[gates]
commit-msg = ["api-contract"]
[gates.params.api-contract]
snapshot = "api.json"
command = ${JSON.stringify(command)}
`);
      const exemption = '{"versao":1,"gates":{"api-contract":[{"key":"legacy","hash":"0123456789abcdef"}]}}\n';
      const file = path.join(dir, ".ai", "gates-baseline.json");
      fs.writeFileSync(file, exemption);
      for (const flags of [[], ["--prune"]]) {
        const result = spawnSync(process.execPath, [TARS, "gates", "baseline", ...flags], { cwd: dir, encoding: "utf8" });
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/api-contract/);
        expect(result.stderr).toMatch(diagnostic);
        expect(fs.readFileSync(file, "utf8")).toBe(exemption);
      }
    });
  });
});

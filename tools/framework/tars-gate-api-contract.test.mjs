// Tests for the `api-contract` gate: versioned OpenAPI snapshot. The gate is a program, so every case is
// proven by exit code and message against a real temporary git repo with a real snapshot file.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE = path.join(HERE, "..", "..", ".ai", "gates", "api-contract", "gate.mjs");
const TARS = path.join(HERE, "tars.mjs");

const operation = (verb) => ({
  "x-permission": `product.users.${verb}`,
  responses: { 204: { description: "ok" } },
});

const DOC = (over = {}) => ({
  openapi: "3.0.0",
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
const params = { snapshot: "api.json", command: "node -e \"process.stdout.write(require('fs').readFileSync('api.json','utf8'))\"" };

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
    const r = run(dir, { ...params, command: `node -e "process.stdout.write(JSON.stringify({...require('./api.json'),info:{title:'x'}}))"` });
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

  it("removed route fails without a Breaking trailer and passes with one", () => {
    const dir = repo(DOC());
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify({ openapi: "3.0.0", paths: {} }));
    const denied = run(dir, params);
    expect(denied.status).toBe(1);
    expect(denied.stderr).toMatch(/route\/method removed: GET \/USERS/);
    expect(run(dir, params, "✨ feat(api): drop users\n\nBreaking: users move to /v2/users\n").status).toBe(0);
  });

  it("without a message file (wired in pre-commit) a break fails naming the wiring, not the trailer", () => {
    const dir = repo(DOC());
    fs.writeFileSync(path.join(dir, "api.json"), JSON.stringify({ openapi: "3.0.0", paths: {} }));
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
    const p = { snapshot: "api.json", command: `node -e "process.stdout.write(require('fs').readFileSync('gen.json','utf8'))"` };
    fs.writeFileSync(path.join(dir, "api.json"), "{}");
    const r = spawnSync(process.execPath, [GATE], { cwd: dir, encoding: "utf8", env: { ...process.env, TARS_PROJECT: dir, TARS_GATE_PARAMS: JSON.stringify(p) } });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("follows $ref: a required field removed from a component is breaking", () => {
    const doc = (required) => ({
      openapi: "3.0.0",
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
        route, { post: operation(route.endsWith(":cancel") ? "cancel" : "create") },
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
      const r = run(repo(styled(["/v1/me/sessions", "/v1/me/sessions/{id}", "/v1/orders/{id}:cancel"])), { ...params, route_style: "block", own_verbs: ["cancel"] });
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
        "/users/{id}:approveChange": { post: operation("approveChange") },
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

    it("applies R12 in proof mode, including style-exempt routes", () => {
      const doc = contract("/oauth2/token", "post", {});
      const result = run(repo(doc), { ...params, route_exempt: ["/oauth2"] }, undefined, { stage: false });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/proof mode/);
      expect(result.stderr).toMatch(/POST \/oauth2\/token.*R12/);
    });

    it("adopts legacy operations through the commit-msg manifest and refuses new or changed debt", () => {
      const doc = contract("/users", "get", {});
      doc.paths["/users:approveChange"] = { post: operation("approveChange") };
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
  });
});

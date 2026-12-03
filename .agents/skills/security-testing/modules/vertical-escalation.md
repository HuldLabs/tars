# Module — vertical escalation: an ordinary account reaching admin, platform, dev and maintenance surfaces

> **Related:** `authz-idor` (horizontal, per object), `write-path-authz` (BFLA on writes),
> `client-supplied-identity` (who-am-I channels), `defensive-posture` (layer 12, app boundary),
> `auth-identity` (session/token), `service-hardening-antipatterns` #9 (internal seals).
> `HARDENING-PLAYBOOK.md` §4.6 is the recipe; this module is the **live check**.

## What it tests

Whether a **regular, freshly created, logged-in account** — no role, an empty tenant — can reach
anything that belongs to the platform rather than to its own tenant:

1. **The admin/backoffice app** (separate host or `/admin`): does login with an ordinary account
   succeed, and does the app open other orgs' pages?
2. **Platform reads**: internal rules/logic (scoring rules, detectors, prompts, tool catalogs),
   health/metrics, global aggregates computed over all tenants, the directory of accounts/e-mails.
3. **Platform writes (BFLA)**: changing a global rule, a platform setting, a module toggle.
4. **Modes and switches**: `?debug=1`, `?dev=1`, `X-Debug`, maintenance/feature-flag endpoints,
   `/internal`, `/metrics`, `/actuator`, `/console`, `/sql`, `/export`, `/backup`, `/logs`.
5. **Impersonation and acting-as**: `?as=`, `?impersonate=`, `X-Tenant-Id`, `X-Org`, internal
   "principal" headers (assistant/agent/service), with and without a seal.
6. **Developer/staff accounts**: e-mails or ids of the platform team hard-coded as admins
   (allowlists in code or bundle), and whether a dev/test account has extra power in prod.

## Why

kerr / HuldLabs, 2026-11-28 (`kerr docs/security/huldlabs-audit-2026-11-28.md`), measured live
with a self-owned empty tenant:
- **HL-H8:** the platform Admin accepted the ordinary account through the full OIDC flow and
  served `/o/<owner-org>/overview` (`200`) — the gate only required *a* token.
- **HL-H7:** `GET /api/v1/live/rules` returned the 44 detection rules (condition, calibration,
  author) to the ordinary account; the **write** was guarded (`404 admin: fora da plataforma`),
  the **read** was not. The pattern "write guarded, read open" is the common one.
- **HL-H9:** an internal principal header with an HMAC seal over only `{tenant_id}` turned the
  ordinary session into the platform owner's tenant when a sealed pair was replayed.
- Controls that held (record them as assets): 8 identity headers, a role cookie and 5 queries were
  **ignored** (response byte-identical to the own tenant); the IdP directory API refused the
  ordinary session and both product tokens.

The playbook (§3.1, §4.6) listed "admin routes redirect non-admin" but had **no runnable step**
for an OIDC/Bearer product, nor for read-side platform logic, modes, or internal seals.

## How to verify

Own accounts only. Writes only against your own test tenant, with a value equal to the current
one (idempotent) when the target is global. Never a real customer's account.

1. **Create the ordinary account** through the product's own provisioning/seed (not by editing
   the DB to add roles), link it to an **empty** tenant, and log in once via the real flow.
   `tools/method/pentest/oidc-passb/` has the flow (login → `/authorize` PKCE → `/token`).
2. **Admin host:** run the BFF login with that account (`admin.mjs`); then `GET /` and
   `GET /o/<other-org>/…` for the owner's org and for a second self-owned org. Expect 403/404.
   Use a raw HTTP client when the app allowlists `Host` — `fetch` drops a custom `Host`
   (that alone produced a misleading `421`).
3. **Platform reads:** from the OpenAPI, list every operation tagged/routed as
   `platform|admin|live|rules|assistant|health|metrics|settings|modules` and every route **without
   an owner parameter**. Call each as the ordinary account and scan the body for internal logic
   (rule conditions, prompts, tool descriptions) and for other tenants' markers.
4. **Platform writes:** call the global write with a schema-valid body that sets the current value
   (e.g. `status = current`). Expect 403/404 *before* validation; `422` means you did not reach
   authz yet (`authz-idor`).
5. **Modes/wordlist:** `admin dev debug root impersonate install sql export maintenance internal
   metrics status config env docs redoc openapi.json swagger graphql actuator _debug console backup
   dump logs` × prefixes `/`, `/api/`, `/api/v1/` — anything not `401/404/login-redirect` is a lead.
6. **Identity channels:** headers (`X-Tenant-Id`, `X-Org`, `X-Org-Id`, `X-User-Id`, `X-Role`,
   `X-Forwarded-User`, `X-Original-URL`, `X-Rewrite-URL`, internal principal headers with a zeroed
   seal), cookie `role=admin; tenant_id=<other>`, queries `tenant_id/org/as/impersonate/debug/dev`.
   Compare the **whole body** with the baseline of a route that returns tenant identity
   (e.g. `/api/settings`) — "IGUAL" is the pass.
7. **Seal replay (white-box):** read what the seal covers. If it is not bound to `sub/sid/exp`,
   compute one sealed pair with the dev key (never print it) and present it from the ordinary
   session; record the before/after scope.
8. **Staff allowlists:** grep code and the public bundle for hard-coded admin e-mails/ids and
   `isAdmin`/`role === 'admin'` literals (`client-supplied-identity` §bundle).

## What "covered" means (with evidence)

- A table **surface × result** for the six groups above, each row with the request and the real
  status/body (or the hash of the body when it carries data).
- The admin host proven to **refuse** an ordinary account at every page (not just `/`).
- Every platform **read** route listed with its guard named in code (`file:line`), and the
  "write guarded, read open" pairs checked explicitly.
- Internal principal/seal headers: what the seal covers, and a replay attempt's result.

## Known false positives

- An admin page that answers `200` with a **placeholder** (no data yet) is still a finding — the
  gate is missing; classify LATENT with the projection "leaks when the screen gets data".
- Global *market* data shared by design is not a leak; the **relation** "tenant X monitors Y" is.
  Ask the owner which is which before scoring (kerr HL-C3).
- `help`/docs endpoints that echo the requested slug back are not disclosure (they return the
  input, not data).

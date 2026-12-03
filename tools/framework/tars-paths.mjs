// Catalog item path — ALWAYS with `/`, on any system (R3: a single place).
//
// WHY IT EXISTS (Incident: lock key diverging between Linux and Windows): `destOf` built
// the `.ai/tars.lock` key with `path.join`, which on win32 separates with a backslash. The Windows
// consumer wrote the backslash form to the lock and Linux (or CI, or the shared repo) compared with
// `gates/commit-msg`: `tars sync --check` accused a FALSE DRIFT on an untouched project, and the
// D family (orphan output prune, which matches the lock key against `skills/<nome>`) did not
// recognize any skill. A catalog path is an identifier, not a disk path: it
// cannot depend on who wrote it.
//
// What does NOT change: the DISK path (join of `project`, `tars`, `.ai`) keeps the
// platform separator — whoever opens a file uses `node:path.join`. Only the identifier
// written/compared (lock, drift, prune, dedupe keys) goes through here.

/**
 * Normaliza UM caminho para separador `/`. Idempotente: o que ja' e' `/` volta igual, e
 * `a//b`/`a/./b` nao aparecem porque a entrada vem de `relative`/`join` do node.
 */
export const posix = (p) => String(p).replace(/\\/g, '/')

/**
 * Junta partes com `/` — a versao de `node:path.join` que NAO depende da plataforma. E' o
 * que `destOf`/`sourceOf` usam para montar a chave: no win32 o `join` do node devolveria
 * `gates\commit-msg` e o lock divergiria do Linux.
 */
export const joinPosix = (...parts) => posix(parts.filter((p) => p !== '' && p != null).join('/'))

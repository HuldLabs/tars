// Marks that the OWNER modules (`tars-sync.mjs`, `tars-hooks.mjs`, `tars-promote.mjs`) are
// being loaded as a LIBRARY by the dispatcher `tars.mjs` — and not as a CLI.
//
// Why it exists (Incident: `dist/tars` loses a module at runtime): in `bun build --compile`
// every embedded module answers the SAME `import.meta.url` as the entrypoint (`/$bunfs/root/tars`).
// The auto-run guard `process.argv[1] === import.meta.url` became true in all
// modules and their main ran on import, before `tars.mjs` — `--help` answered `sync`.
// This file is imported BEFORE the owners, so `process.env` is already marked when their
// body runs (a static import is synchronous and evaluates in the order written).
process.env.TARS_AS_MODULE = '1'

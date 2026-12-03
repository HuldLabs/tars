#!/usr/bin/env node
// gate commit-msg — validates the commit MESSAGE (INV-GIT-2 + INV-LESSON-1).
//
// Engine contract (tars-hooks.mjs): receives the hook argument in argv (the message
// file path, in commit-msg) and the project in TARS_PROJECT. exit != 0 = the commit
// does not pass. The rule itself (types, emoji, 72 chars, trailers) does NOT live here: this file
// only calls `validate-commit.mjs`, which is the single source — duplicating the regex would be the defect
// that R3 forbids.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const project = process.env.TARS_PROJECT ?? process.cwd()

// The validator travels with the gate (catalog item = folder). The project path is the
// emergency exit for whoever already has the segtools layer in place.
const validator =
  [join(here, 'validate-commit.mjs'), join(project, 'tools', 'framework', 'githooks', 'validate-commit.mjs')].find((p) =>
    existsSync(p),
  ) ?? join(here, 'validate-commit.mjs')

const msgFile = process.argv[2]
if (!msgFile) {
  console.error('gate commit-msg: o hook nao passou o arquivo da mensagem (uso: gate.mjs <msgFile>)')
  process.exit(1)
}

const r = spawnSync(process.execPath, [validator, '--validate', msgFile], { stdio: 'inherit' })
process.exit(r.status ?? 1)

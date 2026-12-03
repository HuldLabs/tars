#!/usr/bin/env node
// gate affected-tests: run only the tests affected by what the commit stages.
//
// Parameters (`[gates.params.affected-tests]`): `map` (object `glob -> command`; the glob is matched
// against the staged path, first match in declaration order wins) and `default` (command for a staged
// path no glob claims). A path no glob claims without a `default` fails loud naming the path: a test
// silently not run is the false green this gate exists to prevent.
//
// The glob is anchored at the project root, with the `.gitignore` rules that matter here: a glob
// without `/` matches at any depth, `*` stops at `/`, `**` crosses it. A leading `!` is not accepted:
// every glob claims, none un-claims.
//
// Each command runs ONCE, in file order, at the project root. The child env carries no GIT_*
// variables: git exports GIT_DIR/GIT_INDEX_FILE to hooks, and a child `git` would then read the
// hook's index instead of the repo's.
import { spawnSync } from 'node:child_process'

const project = process.env.TARS_PROJECT ?? process.cwd()
const { map, default: fallback } = JSON.parse(process.env.TARS_GATE_PARAMS || '{}')
const die = (msg) => (console.error(`gate affected-tests: ${msg}`), process.exit(1))
const childEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k !== 'TARS_GATE_PARAMS'))

/** The staged paths of the commit (`git diff --cached --name-only`); null without git. */
const stagedPaths = () => {
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: project, encoding: 'utf8', env: childEnv() })
  return r.status === 0 ? r.stdout.split('\0').filter(Boolean) : null
}

const toRegExp = (glob) => {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith('**/', i)) re += '(?:.*/)?', (i += 2)
    else if (glob.startsWith('**', i)) re += '.*', (i += 1)
    else if (glob[i] === '*') re += '[^/]*'
    else if (glob[i] === '?') re += '[^/]'
    else re += glob[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${glob.includes('/') ? '' : '(?:.*/)?'}${re}$`)
}
const matches = (glob, file) => toRegExp(glob).test(file)

if (!map || !Object.keys(map).length) die('param `map` (glob -> command) is required (TARS_GATE_PARAMS).')
const staged = stagedPaths()
if (staged === null) die('no git here - I cannot know what is staged; nothing was run.')

const commands = []
for (const file of staged) {
  const glob = Object.keys(map).find((g) => matches(g, file))
  const chosen = glob ? map[glob] : fallback
  if (!chosen) die(`staged path \`${file}\` has no entry in \`map\` and there is no \`default\`: add one, or commit with the test of that area.`)
  if (!commands.includes(chosen)) commands.push(chosen)
}

for (const command of commands) {
  console.error(`gate affected-tests: ${command}`)
  const r = spawnSync(command, { cwd: project, shell: true, env: childEnv(), stdio: 'inherit' })
  if (r.status !== 0) die(`\`${command}\` failed (exit ${r.status}).`)
}

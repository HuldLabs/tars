#!/usr/bin/env node
// gate push-after-commit: an agent commit goes to origin at once (segredos-e-identidade section 9).
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export function pushAfterCommit({ project, env = process.env, spawn = spawnSync, log = console.log, err = console.error }) {
  if (env.TARS_ACTOR !== 'agent') return 0
  // The hook's GIT_* point to the commit's index; the push only needs the working directory.
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_(DIR|INDEX_FILE|WORK_TREE|PREFIX)$/.test(k)))
  const git = (...args) => spawn('git', args, { cwd: project, env: clean, encoding: 'utf8' })
  const branch = git('symbolic-ref', '--short', '-q', 'HEAD').stdout?.trim()
  if (!branch) {
    log('gate push-after-commit: detached HEAD or rebase in progress, nothing pushed')
    return 0
  }
  const { command = ['git', 'push', '-u', 'origin', 'HEAD'] } = JSON.parse(env.TARS_GATE_PARAMS || '{}')
  const r = spawn(command[0], command.slice(1), { cwd: project, env: clean, encoding: 'utf8' })
  if (r.status === 0) return 0
  err(`gate push-after-commit: PUSH FAILED; the commit of ${branch} is only on this machine.`)
  err(`  ${command.join(' ')}: ${(r.error?.message ?? r.stderr ?? '').trim()}`)
  return 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(pushAfterCommit({ project: process.cwd() }))

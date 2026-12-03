#!/usr/bin/env node
// `tars git prune` — takes out of the repo the ALREADY merged branches (governanca `.ai/governance/git.md`).
// Why it exists: in segtools this was done by hand (43 local + 44 merged remote
// branches deleted); it is "how we work", so it lives in the catalog and goes to everyone by default.
//
// RULES (the policy of this slice):
//   * deletes a LOCAL branch merged into the current branch AND into `main` (both are pruneable);
//   * NEVER deletes `main` nor the current branch (these have no way back);
//   * `git branch -d` (never `-D`): `-d` blocks what is not merged — it is the
//     latch that makes the prune safe even if the merge check errs;
//   * `--remote` extends to `origin` and ONLY to `origin` (never another remote);
//   * ALWAYS prints what it will delete; `--dry-run` does not delete;
//   * idempotent: running again with nothing new changes nothing.
import { spawnSync } from 'node:child_process'

/** `git <args>` in folder `cwd`; returns `{ ok, out }` (never throws — the caller decides). */
function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}

/** Local branches (names) via `for-each-ref` — without the `* `/`+ ` of `git branch`. */
function localBranches(cwd) {
  const r = git(['for-each-ref', '--format=%(refname:short)', 'refs/heads'], cwd)
  return r.ok ? r.out.split('\n').filter(Boolean) : []
}

/** Remote branches (names) via `git ls-remote --heads`. */
function remoteHeads(remote, cwd) {
  const r = git(['ls-remote', '--heads', remote], cwd)
  if (!r.ok) return []
  return r.out
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t')[1])
    .filter((ref) => ref?.startsWith('refs/heads/'))
    .map((ref) => ref.slice('refs/heads/'.length))
}

/** `true` if the branch was merged into any of the `targets` (merge-base is already an ancestor). */
function mergedInto(sha, targets, cwd) {
  return targets.some((t) => {
    const r = git(['merge-base', '--is-ancestor', sha, t], cwd)
    // exit 0 = merged; 1 = not; 128 = ref absent (target does not exist here).
    return r.ok
  })
}

export async function gitPrune({ project = process.cwd(), remote = false, dryRun = false, log = console.log } = {}) {
  const cwd = project
  const top = git(['rev-parse', '--show-toplevel'], cwd)
  if (!top.ok) throw new Error(`nao achei um repo git em ${cwd}`)

  const current = git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd).out
  // Prune branches: `main` when it EXISTS here, and the current one.
  const targets = []
  if (localBranches(cwd).includes('main')) targets.push('main')
  if (current && current !== 'HEAD') targets.push(current)

  // --- local ----------------------------------------------------------------
  const locals = []
  for (const b of localBranches(cwd)) {
    if (b === 'main') continue
    if (b === current) continue
    const sha = git(['rev-parse', b], cwd).out
    if (!sha || !mergedInto(sha, targets, cwd)) continue
    locals.push(b)
  }

  // --- remote (only `origin`) ----------------------------------------------
  const remotes = []
  if (remote) {
    const known = new Set(localBranches(cwd))
    for (const b of remoteHeads('origin', cwd)) {
      if (b === 'main') continue
      // Does a local one of the same name already exist? If it is pruneable, the local prune already
      // resolves it; if it is NOT (A has commits only on origin), deleting origin would lose
      // work — so the local one rules and the remote stays.
      if (known.has(b)) continue
      const sha = git(['ls-remote', '--heads', 'origin', b], cwd).out.split('\t')[0]
      if (!sha || !mergedInto(sha, targets, cwd)) continue
      remotes.push(b)
    }
  }

  const nothing = !locals.length && !remotes.length
  if (nothing) {
    log('nada a podar.')
    return { locals: [], remotes: [], dryRun }
  }

  // ALWAYS prints what it will delete, before deleting.
  for (const b of locals) log(`branch local: ${dryRun ? 'apagaria' : 'apagando'} ${b}`)
  for (const b of remotes) log(`branch origin: ${dryRun ? 'apagaria' : 'apagando'} ${b}`)
  if (dryRun) return { locals, remotes, dryRun }

  for (const b of locals) {
    // `-d` on purpose: if it is not merged (race between the computation and the
    // delete), git blocks instead of losing the branch.
    const r = git(['branch', '-d', b], cwd)
    if (!r.ok) log(`  (nao apaguei ${b}: ${r.out.split('\n')[0]})`)
  }
  for (const b of remotes) {
    const r = git(['push', 'origin', '--delete', b], cwd)
    if (!r.ok) log(`  (nao apaguei origin/${b}: ${r.out.split('\n')[0]})`)
  }
  return { locals, remotes, dryRun }
}

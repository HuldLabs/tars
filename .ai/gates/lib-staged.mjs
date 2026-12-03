// What the COMMIT judges: only what is in the index, only what git tracks.
//
// Port of the IDEA of SEG-236/SEG-245 from segtools (tools/framework/git-index.mjs): pre-commit
// judges the INDEX (what the commit carries), never the working tree. In a checkout shared
// by several workers, a tracked file dirtied by ANOTHER worker entered the count of whoever never
// touched it and brought down someone else's commit. The two functions that close this live here for the same
// reason: "what the commit carries" is a question about the index, not about each gate.
//
// The owner's two rules (14/10):
//  1. the gate judges `git diff --cached --name-only` (the staged), never the tree;
//  2. and only what git TRACKS (`git ls-files`) — a file in `.cache/` or gitignored is not a
//     surface of any gate, even if it shows up on disk.
//
// ERRS TOWARD RUNNING (R4, fail loud): without git, `stagedPaths` returns `null` and the
// caller decides — in `touchesStaged` that means RUN, never skip. A gate skipped for not
// knowing what the commit carries would be the false green.
//
// Pure on read: never writes to the repo.
import { spawnSync } from 'node:child_process'

/** The paths the COMMIT carries, relative to the project root (`git diff --cached --name-only`).
 *
 *  WITHOUT `--diff-filter`: here the DELETED one counts. The question is "does the commit touch this family?", and
 *  DELETING the source of a generated artifact without regenerating the artifact is exactly the drift to bar.
 *  Gates that need to READ the blob use `--diff-filter=ACM` on their own — there the deleted one
 *  has no content. They are different questions; do not unify.
 *
 *  `null` = not a git repo (or git absent). Pure on read. */
export function stagedPaths(cwd) {
  const r = spawnSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd, encoding: 'utf8' })
  if (r.status !== 0 || typeof r.stdout !== 'string') return null
  return r.stdout.split('\0').filter(Boolean)
}

/** Does the commit touch any of the gate's FAMILIES? It is the RELEVANCE gate (SEG-245).
 *
 *  `patterns` accepts three forms, because each gate describes the family with the ruler it already has:
 *   - string: directory/file PREFIX (`"tools/framework/"`);
 *   - RegExp: match on the relative path;
 *   - function `(rel) => boolean`: the scan's own ruler (the gate passes the same function that
 *     decides the set it scans — two rulers would diverge over time).
 *
 *  Without this, ANOTHER worker's draft in the tree brought down the commit of whoever never touched it. */
export function touchesStaged(staged, patterns) {
  if (staged === null) return true
  const list = Array.isArray(patterns) ? patterns : [patterns]
  return staged.some((rel) =>
    list.some((p) => (p instanceof RegExp ? p.test(rel) : typeof p === 'function' ? p(rel) : rel.startsWith(p))),
  )
}

/** What git TRACKS, by relative path (`git ls-files`). `null` = no git.
 *
 *  No gate's surface includes what git does not track: `.cache/`, `node_modules/` and
 *  any gitignored file exist on the worker's disk and do not go into a commit — judging them would be
 *  failing for something the repo will never see (and would still pay the read). */
export function trackedPaths(cwd) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd, encoding: 'utf8' })
  if (r.status !== 0 || typeof r.stdout !== 'string') return null
  return new Set(r.stdout.split('\0').filter(Boolean))
}

/** Is path `rel` tracked? Without git (`null`), returns `true`: do not judge what cannot
 *  be known — the same safe side as `touchesStaged`. */
export function isTracked(tracked, rel) {
  return tracked === null || tracked.has(rel)
}

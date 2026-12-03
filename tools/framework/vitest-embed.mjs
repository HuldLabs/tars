// The embedded catalog module is generated at build time and gitignored, so the tests that
// import it (tars.test.mjs, tars-embedded.test.mjs) failed on a fresh clone/worktree. Generate
// it before the suite so imports resolve; the embedded test regenerates and compiles anyway.
import { ensureEmbedded } from './tars-embed-catalog.mjs'

ensureEmbedded()

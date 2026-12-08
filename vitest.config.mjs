import { defineConfig } from 'vitest/config'

// Inside a git hook the suite would inherit GIT_DIR and a fixture's `git config/commit` would write to the real repo.
for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k]

export default defineConfig({
  test: {
    // .cache/ holds disposable worktrees (rc rounds, other branches): their copies of the suite are not this tree (dev.32-rc.1, 08/12).
    exclude: ["**/node_modules/**", "**/.cache/**", "**/dist/**"],
    // A hang detector, not a speed limit: the suite spawns processes and 5 s failed under parallel load (TEST-FLAKY-1).
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Os testes criam diretorio em os.tmpdir() e nao apagam: em 01/11 eram ~12 mil pastas no
    // /tmp do container. O setup da a cada rodada um TMPDIR proprio e o apaga no fim.
    globalSetup: './tools/framework/vitest-tmpdir.mjs',
    setupFiles: ['./tools/framework/vitest-embed.mjs'],
  },
})

import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // A hang detector, not a speed limit: the suite spawns processes and 5 s failed under parallel load (TEST-FLAKY-1).
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Os testes criam diretorio em os.tmpdir() e nao apagam: em 01/11 eram ~12 mil pastas no
    // /tmp do container. O setup da a cada rodada um TMPDIR proprio e o apaga no fim.
    globalSetup: './tools/framework/vitest-tmpdir.mjs',
    setupFiles: ['./tools/framework/vitest-embed.mjs'],
  },
})

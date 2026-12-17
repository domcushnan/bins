import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Lets vitest load server modules: stub the `server-only` import guard and resolve the `@` alias.
export default defineConfig({
  test: {
    // Don't scan build output for tests.
    exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**' ],
  },
  resolve: {
    alias: {
      'server-only': fileURLToPath(new URL('./test/stubs/server-only.ts', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})

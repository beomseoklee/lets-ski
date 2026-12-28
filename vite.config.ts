import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  server: {
    watch: { ignored: [fileURLToPath(new URL('.worktrees/**', import.meta.url))] },
  },
  test: {
    environment: 'jsdom',
    environmentOptions: {
      jsdom: { url: 'http://localhost/' },
    },
    include: ['src/**/*.test.ts'],
    exclude: ['.worktrees/**', '**/node_modules/**'],
  },
})

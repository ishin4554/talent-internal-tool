import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The Firestore emulator serialises contended transactions slowly (the concurrency tests take several seconds).
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: process.env.TEST_STORE === 'firestore' ? 30_000 : 5_000 },
})

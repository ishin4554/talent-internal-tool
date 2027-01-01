import { defineConfig } from '@playwright/test'

// E2E runs against an isolated seeded store on separate ports: SQLite by default, or the Firestore emulator
// (pnpm e2e:firestore, which sets FIRESTORE_EMULATOR_HOST; the seed skips if the emulator already has users).
const store = process.env.E2E_STORE === 'firestore' ? 'DATA_STORE=firestore' : 'DB_PATH=e2e.db'
// Overridable so two worktrees can run E2E at the same time.
const API = process.env.E2E_API_PORT ?? '8797'
const WEB = process.env.E2E_WEB_PORT ?? '5183'

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: `http://localhost:${WEB}`,
    viewport: { width: 1440, height: 900 },
    video: { mode: 'on', size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: Number(process.env.SLOWMO ?? 0) },
  },
  webServer: [
    {
      command: `rm -f e2e.db e2e-mail.jsonl && ${store} pnpm -s seed && OTP_RESEND_SECONDS=0 OTP_MAX_ISSUES_PER_HOUR=50 AUTH_CODE_RATE_LIMIT=50 APPLY_RATE_LIMIT=100 ADMIN_EMAIL=minw.contacts@gmail.com MAIL_FILE=e2e-mail.jsonl ${store} API_PORT=${API} pnpm -s start:api`,
      url: `http://localhost:${API}/api/me`,
      reuseExistingServer: false,
    },
    {
      command: `API_PORT=${API} npx vite --port ${WEB} --strictPort`,
      url: `http://localhost:${WEB}`,
      reuseExistingServer: false,
    },
  ],
})

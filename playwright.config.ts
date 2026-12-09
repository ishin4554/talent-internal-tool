import { defineConfig } from '@playwright/test'

// E2E runs against an isolated seeded DB on separate ports.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:5183',
    viewport: { width: 1440, height: 900 },
    video: { mode: 'on', size: { width: 1440, height: 900 } },
    launchOptions: { slowMo: Number(process.env.SLOWMO ?? 0) },
  },
  webServer: [
    {
      command: 'rm -f e2e.db e2e-mail.jsonl && DB_PATH=e2e.db pnpm -s seed && OTP_RESEND_SECONDS=0 MAIL_FILE=e2e-mail.jsonl DB_PATH=e2e.db API_PORT=8797 pnpm -s start:api',
      url: 'http://localhost:8797/api/me',
      reuseExistingServer: false,
    },
    {
      command: 'API_PORT=8797 npx vite --port 5183 --strictPort',
      url: 'http://localhost:5183',
      reuseExistingServer: false,
    },
  ],
})

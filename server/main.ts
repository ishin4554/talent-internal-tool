import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { ensureAdmin } from './bootstrap.ts'
import { mailerFromEnv } from './mailer.ts'
import { repoFromEnv } from './store.ts'

const PORT = Number(process.env.API_PORT ?? 8787)

const { repo, label } = await repoFromEnv(process.env)
if (process.env.ADMIN_EMAIL) await ensureAdmin(repo, process.env.ADMIN_EMAIL)

const mailer = mailerFromEnv(process.env)
if (!mailer.delivers) {
  // Without a mail service, login codes only exist in the local console / MAIL_FILE: keep the server on loopback.
  process.stdout.write('No SMTP_URL configured: emails are logged locally only; listening on 127.0.0.1.\n')
}

serve({ fetch: createApp(repo, { mailer }).fetch, port: PORT, hostname: mailer.delivers ? undefined : '127.0.0.1' }, (info) => {
  process.stdout.write(`API listening on http://localhost:${info.port} (${label})\n`)
})

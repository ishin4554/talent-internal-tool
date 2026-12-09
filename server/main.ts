import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { openDb } from './db.ts'
import { mailerFromEnv } from './mailer.ts'
import { createRepo } from './repo.ts'

const DB_PATH = process.env.DB_PATH ?? 'data.db'
const PORT = Number(process.env.API_PORT ?? 8787)

const repo = createRepo(openDb(DB_PATH))
const bootstrapAdmin = process.env.ADMIN_EMAIL
if (bootstrapAdmin && !repo.findUserByEmail(bootstrapAdmin)) {
  repo.createUser({ email: bootstrapAdmin, name: 'Admin', isAdmin: true })
}

const mailer = mailerFromEnv(process.env)
if (!mailer.delivers) {
  // Without a mail service, login codes only exist in the local console / MAIL_FILE: keep the server on loopback.
  process.stdout.write('No SMTP_URL configured: emails are logged locally only; listening on 127.0.0.1.\n')
}

serve({ fetch: createApp(repo, { mailer }).fetch, port: PORT, hostname: mailer.delivers ? undefined : '127.0.0.1' }, (info) => {
  process.stdout.write(`API listening on http://localhost:${info.port} (db: ${DB_PATH})\n`)
})

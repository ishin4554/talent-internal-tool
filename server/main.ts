import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { openDb } from './db.ts'
import { createRepo } from './repo.ts'

const DB_PATH = process.env.DB_PATH ?? 'data.db'
const PORT = Number(process.env.API_PORT ?? 8787)

const repo = createRepo(openDb(DB_PATH))
const bootstrapAdmin = process.env.ADMIN_EMAIL
if (bootstrapAdmin && !repo.findUserByEmail(bootstrapAdmin)) {
  repo.createUser({ email: bootstrapAdmin, name: 'Admin', isAdmin: true })
}

// Fail closed: passwordless login only when explicitly requested, never in production, and only on loopback.
const devLogin = process.env.AUTH_MODE === 'dev' && process.env.NODE_ENV !== 'production'
if (devLogin) process.stdout.write('WARNING: passwordless email login enabled (AUTH_MODE=dev), listening on 127.0.0.1 only.\n')

serve({ fetch: createApp(repo, { devLogin }).fetch, port: PORT, hostname: devLogin ? '127.0.0.1' : undefined }, (info) => {
  process.stdout.write(`API listening on http://localhost:${info.port} (db: ${DB_PATH})\n`)
})

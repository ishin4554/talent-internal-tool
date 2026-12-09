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

serve({ fetch: createApp(repo).fetch, port: PORT }, (info) => {
  process.stdout.write(`API listening on http://localhost:${info.port} (db: ${DB_PATH})\n`)
})

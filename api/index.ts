import { waitUntil } from '@vercel/functions'
import { createFirestore } from '../server/firestore.ts'
import { createSmtpMailer } from '../server/mailer.ts'
import { createFirestoreRepo } from '../server/repoFirestore.ts'
import { createVercelApp, originalRequest, productionEnv } from '../server/vercel.ts'

const env = productionEnv(process.env)
const app = createVercelApp({
  repo: createFirestoreRepo(createFirestore(env.serviceAccount, env.databaseId)),
  mailer: createSmtpMailer(env.smtpUrl, env.mailFrom),
  adminEmail: env.adminEmail,
  waitUntil,
})

// Web-standard handlers (Node.js runtime): one per method, all served by the Hono app.
const handler = (req: Request) => app.fetch(originalRequest(req))
export const GET = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler

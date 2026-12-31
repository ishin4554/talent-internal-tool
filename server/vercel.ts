import { ensureAdmin } from './bootstrap.ts'
import { createApp } from './app.ts'
import type { Background } from './http.ts'
import type { Mailer } from './mailer.ts'
import type { ClientIp } from './rateLimit.ts'
import type { Repo } from './repo.ts'
import { parseServiceAccount, type ServiceAccount } from './firestore.ts'

export { parseServiceAccount }

export interface ProductionEnv {
  adminEmail?: string
  smtpUrl: string
  mailFrom: string
  serviceAccount: ServiceAccount
  databaseId: string
}

const REQUIRED = ['OTP_SECRET', 'GCP_SERVICE_ACCOUNT_JSON'] as const
const SMTP = ['SMTP_URL', 'MAIL_FROM'] as const
const MIN_OTP_SECRET = 32

const SMTP_PROTOCOLS = new Set(['smtp:', 'smtps:'])

/**
 * Never echo the value: SMTP_URL carries the mailbox password.
 * Query options are refused because nodemailer applies them as transport options (e.g. ignoreTLS, tls.rejectUnauthorized).
 */
function assertSmtpUrl(value: string) {
  let url: URL | undefined
  try {
    url = new URL(value)
  } catch {
    url = undefined
  }
  if (!url || !SMTP_PROTOCOLS.has(url.protocol)) throw new Error('SMTP_URL must be an smtp:// or smtps:// URL')
  if (url.search || url.hash) throw new Error('SMTP_URL must not contain ?options or #fragments')
}

/**
 * Fail fast instead of the local fallbacks: without SMTP the login code would only reach the function logs,
 * and without OTP_SECRET each instance hashes codes with its own random key, so verification fails at random.
 */
export function productionEnv(env: Record<string, string | undefined>): ProductionEnv {
  // Login codes only travel by mail, so without SMTP nobody could ever log in.
  const missing = [...SMTP, ...REQUIRED].filter((k) => !env[k])
  if (missing.length > 0) throw new Error(`Missing environment variables: ${missing.join(', ')}`)
  if (env.OTP_SECRET!.length < MIN_OTP_SECRET) throw new Error(`OTP_SECRET must be at least ${MIN_OTP_SECRET} characters`)
  assertSmtpUrl(env.SMTP_URL!)
  return {
    adminEmail: env.ADMIN_EMAIL?.trim().toLowerCase() || undefined,
    smtpUrl: env.SMTP_URL!,
    mailFrom: env.MAIL_FROM!,
    serviceAccount: parseServiceAccount(env.GCP_SERVICE_ACCOUNT_JSON!),
    databaseId: env.FIRESTORE_DATABASE_ID || '(default)',
  }
}

/** Vercel's edge network sets x-real-ip / x-forwarded-for itself, so behind it they are trustworthy. */
export const vercelClientIp: ClientIp = (c) =>
  c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim()

export interface VercelAppDeps {
  repo: Repo
  mailer: Mailer
  adminEmail?: string
  waitUntil: Background
}

export function createVercelApp({ repo, mailer, adminEmail, waitUntil }: VercelAppDeps) {
  // Once per instance; a failed bootstrap is retried on the next request instead of being cached.
  let bootstrapped: Promise<void> | undefined
  const ready = () => {
    if (!adminEmail) return Promise.resolve()
    bootstrapped ??= ensureAdmin(repo, adminEmail).catch((err) => {
      bootstrapped = undefined
      throw err
    })
    return bootstrapped
  }
  return createApp(repo, { mailer, background: waitUntil, clientIp: vercelClientIp, ready })
}

/**
 * vercel.json rewrites /api/* to this one function; the platform may pass the rewritten URL (/api?path=a/b)
 * instead of the original. Hono routes on the original path, so rebuild it.
 */
export function originalRequest(req: Request): Request {
  const url = new URL(req.url)
  const path = url.searchParams.get('path')
  if (url.pathname !== '/api' || path === null) return req
  url.searchParams.delete('path')
  url.pathname = `/api/${path}`
  return new Request(url, req)
}

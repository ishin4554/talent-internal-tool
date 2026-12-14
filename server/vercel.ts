import { ensureAdmin } from './bootstrap.ts'
import { createApp } from './app.ts'
import type { Background } from './http.ts'
import type { Mailer } from './mailer.ts'
import type { FixedLogin } from './otp.ts'
import type { ClientIp } from './rateLimit.ts'
import type { Repo } from './repo.ts'
import { parseServiceAccount, type ServiceAccount } from './firestore.ts'

export { parseServiceAccount }

export interface ProductionEnv {
  adminEmail?: string
  /** Unset only when a fixed test login stands in for mail. */
  smtpUrl?: string
  mailFrom?: string
  fixedLogin?: FixedLogin
  serviceAccount: ServiceAccount
  databaseId: string
}

const REQUIRED = ['OTP_SECRET', 'GCP_SERVICE_ACCOUNT_JSON'] as const
const SMTP = ['SMTP_URL', 'MAIL_FROM'] as const
const MIN_OTP_SECRET = 32

function fixedLoginFrom(env: Record<string, string | undefined>): FixedLogin | undefined {
  const email = env.FIXED_LOGIN_EMAIL?.trim().toLowerCase()
  const code = env.FIXED_LOGIN_CODE?.trim()
  if (!email && !code) return undefined
  if (!email || !code) throw new Error(`${email ? 'FIXED_LOGIN_CODE' : 'FIXED_LOGIN_EMAIL'} is required when the other is set`)
  if (!/^\d{6}$/.test(code)) throw new Error('FIXED_LOGIN_CODE must be 6 digits')
  return { email, code }
}

/**
 * Fail fast instead of the local fallbacks: without SMTP the login code would only reach the function logs,
 * and without OTP_SECRET each instance hashes codes with its own random key, so verification fails at random.
 */
export function productionEnv(env: Record<string, string | undefined>): ProductionEnv {
  const fixedLogin = fixedLoginFrom(env)
  // A fixed test login can stand in for mail; otherwise nobody could ever log in.
  const missing = [...(fixedLogin ? [] : SMTP), ...REQUIRED].filter((k) => !env[k])
  if (missing.length > 0) throw new Error(`Missing environment variables: ${missing.join(', ')}`)
  if (env.OTP_SECRET!.length < MIN_OTP_SECRET) throw new Error(`OTP_SECRET must be at least ${MIN_OTP_SECRET} characters`)
  return {
    adminEmail: env.ADMIN_EMAIL?.trim().toLowerCase() || undefined,
    smtpUrl: env.SMTP_URL || undefined,
    mailFrom: env.MAIL_FROM || undefined,
    fixedLogin,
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
  fixedLogin?: FixedLogin
  waitUntil: Background
}

export function createVercelApp({ repo, mailer, adminEmail, fixedLogin, waitUntil }: VercelAppDeps) {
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
  return createApp(repo, { mailer, background: waitUntil, clientIp: vercelClientIp, ready, fixedLogin })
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

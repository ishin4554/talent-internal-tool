import type { Context } from 'hono'
import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'
import type { User } from '../shared/types.ts'
import type { Mailer } from './mailer.ts'
import type { FixedLogin } from './otp.ts'
import type { Repo } from './repo.ts'

/** Runs work that must outlive the response (Vercel: waitUntil). Errors are already logged by the caller. */
export type Background = (work: Promise<unknown>) => void
export type Env = { Variables: { user: User; repo: Repo; mailer: Mailer; background: Background; fixedLogin?: FixedLogin } }
export const router = () => new Hono<Env>()

export const ok = <T>(c: Context, data: T, status: ContentfulStatusCode = 200) => c.json({ success: true, data }, status)
export const fail = (c: Context, status: ContentfulStatusCode, error: string, details?: unknown) =>
  c.json({ success: false, error, ...(details ? { details } : {}) }, status)

export class HttpError extends Error {
  constructor(public status: ContentfulStatusCode, message: string, public details?: unknown) {
    super(message)
  }
}

export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  const raw = await c.req.json().catch(() => {
    throw new HttpError(400, '請求內容不是合法 JSON')
  })
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw new HttpError(400, '輸入格式不正確', parsed.error.issues)
  return parsed.data
}

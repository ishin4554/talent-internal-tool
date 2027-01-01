import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie } from 'hono/cookie'
import { type Background, type Env, fail, HttpError } from './http.ts'
import type { Mailer } from './mailer.ts'
import { type ClientIp, rateLimit } from './rateLimit.ts'
import type { Repo } from './repo.ts'
import { adminRoutes } from './routes/admin.ts'
import { authRoutes, meRoutes, SESSION_COOKIE } from './routes/auth.ts'
import { candidateRoutes } from './routes/candidates.ts'
import { eventRoutes } from './routes/events.ts'
import { interviewRoutes } from './routes/interviews.ts'
import { outboxRoutes } from './routes/outbox.ts'
import { publicRoutes } from './routes/public.ts'
import { reviewRoutes } from './routes/review.ts'

export interface AppOptions {
  /** Sends login codes and transition emails. */
  mailer: Mailer
  /** Work that must outlive the response. Default: fire and forget (fine for a long-running Node server). */
  background?: Background
  /** Client address for rate limiting. Default: the socket peer. */
  clientIp?: ClientIp
  /** Awaited before handling requests, e.g. bootstrapping the first admin on a serverless cold start. */
  ready?: () => Promise<void>
}

export function createApp(repo: Repo, { mailer, background = () => {}, clientIp, ready }: AppOptions) {
  const app = new Hono<Env>()
  const runInBackground: Background = (work) =>
    background(work.catch((err) => console.error('Background task failed:', err)))

  app.use('*', async (c, next) => {
    await ready?.()
    c.set('repo', repo)
    c.set('mailer', mailer)
    c.set('background', runInBackground)
    await next()
  })

  app.onError((err, c) => {
    if (err instanceof HttpError) return fail(c, err.status, err.message, err.details)
    console.error('Unhandled API error:', err)
    return fail(c, 500, '伺服器發生錯誤')
  })

  const authed = new Hono<Env>()
  authed.use('*', async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE)
    const user = token ? await repo.userForSession(token) : null
    if (!user) return fail(c, 401, '請先登入')
    c.set('user', user)
    await next()
  })
  authed.route('/me', meRoutes)
  authed.route('/admin', adminRoutes)
  authed.route('/events', eventRoutes)
  authed.route('/events', interviewRoutes)
  authed.route('/events', reviewRoutes)
  authed.route('/candidates', candidateRoutes)
  authed.route('/outbox', outboxRoutes)

  app.use('/api/*', bodyLimit({ maxSize: 256 * 1024, onError: (c) => fail(c, 413, '送出的內容太大') }))
  const TEN_MIN = 10 * 60 * 1000
  // AUTH_CODE_RATE_LIMIT exists for E2E: the whole suite logs in from one address (same idea as OTP_RESEND_SECONDS).
  const codeLimit = Number(process.env.AUTH_CODE_RATE_LIMIT ?? 10)
  // APPLY_RATE_LIMIT: same reason, the E2E suite submits many applications from one address.
  const applyLimit = Number(process.env.APPLY_RATE_LIMIT ?? 20)
  app.post('/api/auth/request-code', rateLimit({ limit: codeLimit, windowMs: TEN_MIN, clientIp }))
  app.post('/api/auth/verify', rateLimit({ limit: 30, windowMs: TEN_MIN, clientIp }))
  app.post('/api/public/events/:id/apply', rateLimit({ limit: applyLimit, windowMs: TEN_MIN, clientIp }))
  app.route('/api/auth', authRoutes)
  app.route('/api/public', publicRoutes)
  app.route('/api', authed)
  app.notFound((c) => fail(c, 404, 'Not found'))
  return app
}

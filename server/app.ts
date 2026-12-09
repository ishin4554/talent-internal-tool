import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { type Env, fail, HttpError } from './http.ts'
import type { Repo } from './repo.ts'
import { adminRoutes } from './routes/admin.ts'
import { authRoutes, meRoutes, SESSION_COOKIE } from './routes/auth.ts'
import { candidateRoutes } from './routes/candidates.ts'
import { eventRoutes } from './routes/events.ts'
import { publicRoutes } from './routes/public.ts'

export function createApp(repo: Repo) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.set('repo', repo)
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
    const user = token ? repo.userForSession(token) : null
    if (!user) return fail(c, 401, '請先登入')
    c.set('user', user)
    await next()
  })
  authed.route('/me', meRoutes)
  authed.route('/admin', adminRoutes)
  authed.route('/events', eventRoutes)
  authed.route('/candidates', candidateRoutes)

  app.route('/api/auth', authRoutes)
  app.route('/api/public', publicRoutes)
  app.route('/api', authed)
  app.notFound((c) => fail(c, 404, 'Not found'))
  return app
}

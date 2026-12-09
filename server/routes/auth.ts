import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { roleFor } from '../../shared/permissions.ts'
import { body, fail, ok, router } from '../http.ts'
import { SESSION_TTL_MS } from '../repo.ts'
import { loginSchema } from '../schemas.ts'

export const SESSION_COOKIE = 'sid'

export const authRoutes = router()
  .post('/login', async (c) => {
    const { email } = await body(c, loginSchema)
    const user = c.get('repo').findUserByEmail(email)
    if (!user) return fail(c, 401, '此 Email 沒有使用權限，請聯絡管理員')
    const token = c.get('repo').createSession(user.id)
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: SESSION_TTL_MS / 1000,
    })
    return ok(c, user)
  })
  .post('/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) c.get('repo').deleteSession(token)
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return ok(c, null)
  })

export const meRoutes = router().get('/', (c) => {
  const user = c.get('user')
  const perms = c.get('repo').permissionsForUser(user.id)
  const roles = Object.fromEntries(
    c.get('repo').listEvents().map((e) => [e.id, roleFor(user, e.id, perms)]).filter(([, role]) => role !== null),
  )
  return ok(c, { user, roles })
})

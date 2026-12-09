import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { roleFor } from '../../shared/permissions.ts'
import { body, fail, ok, router } from '../http.ts'
import { codeMatches, generateCode, hashCode, loginMail, OTP_MAX_ATTEMPTS, OTP_RESEND_MS, OTP_TTL_MS } from '../otp.ts'
import { SESSION_TTL_MS } from '../repo.ts'
import { requestCodeSchema, verifySchema } from '../schemas.ts'

export const SESSION_COOKIE = 'sid'
const INVALID_CODE = '登入碼不正確或已過期，請重新取得'

export const authRoutes = router()
  // Uniform response whether or not the email is registered, so this cannot enumerate members.
  .post('/request-code', async (c) => {
    const email = (await body(c, requestCodeSchema)).email.toLowerCase()
    const repo = c.get('repo')
    const user = repo.findUserByEmail(email)
    const existing = repo.findLoginCode(email)
    const nowMs = Date.parse(repo.now())
    const recentlySent = existing && nowMs - Date.parse(existing.createdAt) < OTP_RESEND_MS
    if (user && !recentlySent) {
      const code = generateCode()
      repo.saveLoginCode({
        email, codeHash: hashCode(email, code), createdAt: repo.now(), expiresAt: new Date(nowMs + OTP_TTL_MS).toISOString(), attempts: 0,
      })
      try {
        await c.get('mailer').send({ to: email, ...loginMail(code) })
      } catch (err) {
        console.error('Failed to send login code:', err)
      }
    }
    return ok(c, { message: '如果這個 Email 已開通，登入碼會在一分鐘內寄到。' })
  })
  .post('/verify', async (c) => {
    const input = await body(c, verifySchema)
    const email = input.email.toLowerCase()
    const repo = c.get('repo')
    const stored = repo.findLoginCode(email)
    const user = repo.findUserByEmail(email)
    const usable = stored && user && stored.attempts < OTP_MAX_ATTEMPTS && Date.parse(repo.now()) < Date.parse(stored.expiresAt)
    if (!usable || !codeMatches(stored.codeHash, email, input.code)) {
      if (stored) repo.bumpLoginAttempts(email)
      return fail(c, 401, INVALID_CODE)
    }
    repo.deleteLoginCode(email)
    const token = repo.createSession(user.id)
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

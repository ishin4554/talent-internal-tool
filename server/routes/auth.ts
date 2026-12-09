import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { roleFor } from '../../shared/permissions.ts'
import { body, fail, type Env, ok, router } from '../http.ts'
import {
  codeMatches, generateCode, hashCode, HOUR_MS, keyedHash, loginMail, newChallenge,
  OTP_MAX_ATTEMPTS, OTP_MAX_FAILURES_PER_HOUR, OTP_MAX_ISSUES_PER_HOUR, OTP_RESEND_MS, OTP_TTL_MS,
} from '../otp.ts'
import { SESSION_TTL_MS } from '../repo.ts'
import { requestCodeSchema, verifySchema } from '../schemas.ts'

export const SESSION_COOKIE = 'sid'
const CHALLENGE_COOKIE = 'otp_challenge'
const INVALID_CODE = '登入碼不正確或已過期，請重新取得'
const SENT_MESSAGE = '如果這個 Email 已開通，登入碼會在一分鐘內寄到。'
const secure = () => process.env.NODE_ENV === 'production'
const iso = (ms: number) => new Date(ms).toISOString()

/** Issue a code bound to this browser. Mail goes out in the background so timing does not reveal membership. */
function issueCode(c: Context<Env>, email: string) {
  const repo = c.get('repo')
  const challenge = newChallenge()
  setCookie(c, CHALLENGE_COOKIE, challenge, { httpOnly: true, sameSite: 'Lax', path: '/api/auth', secure: secure(), maxAge: OTP_TTL_MS / 1000 })
  if (!repo.findUserByEmail(email)) return
  try {
    sendCode(c, email, challenge)
  } catch (err) {
    // Never let a server-side failure make registered emails answer differently.
    console.error('Failed to issue login code:', err)
  }
}

function sendCode(c: Context<Env>, email: string, challenge: string) {
  const repo = c.get('repo')
  const code = generateCode()
  const challengeHash = keyedHash(challenge)
  const nowMs = Date.parse(repo.now())
  repo.insertLoginCode({ challengeHash, email, codeHash: hashCode(email, code), createdAt: iso(nowMs), expiresAt: iso(nowMs + OTP_TTL_MS), attempts: 0 })
  c.get('mailer')
    .send({ to: email, ...loginMail(code) })
    .catch((err) => {
      // Drop the dead code but keep the throttle entry: throttling must look the same as for unregistered emails.
      console.error('Failed to send login code:', err)
      repo.deleteLoginCode(challengeHash)
    })
}

export const authRoutes = router()
  // Identical behaviour (body, cookie, throttling) whether or not the email is registered.
  .post('/request-code', async (c) => {
    const email = (await body(c, requestCodeSchema)).email.toLowerCase()
    const repo = c.get('repo')
    const nowMs = Date.parse(repo.now())
    repo.purgeLoginData(iso(nowMs), iso(nowMs - 24 * HOUR_MS))
    const last = repo.lastLoginEventAt(email, 'issue')
    const throttled = last !== null && nowMs - Date.parse(last) < OTP_RESEND_MS
    const capped = repo.countLoginEvents(email, 'issue', iso(nowMs - HOUR_MS)) >= OTP_MAX_ISSUES_PER_HOUR
    if (!throttled && !capped) {
      repo.addLoginEvent(email, 'issue')
      issueCode(c, email)
    }
    return ok(c, { message: SENT_MESSAGE })
  })
  .post('/verify', async (c) => {
    const input = await body(c, verifySchema)
    const email = input.email.toLowerCase()
    const repo = c.get('repo')
    const nowMs = Date.parse(repo.now())
    const challenge = getCookie(c, CHALLENGE_COOKIE)
    const stored = challenge ? repo.findLoginCode(keyedHash(challenge)) : null
    const ownCode = stored !== null && stored.email === email
    const user = repo.findUserByEmail(email)
    const accountLocked = repo.countLoginEvents(email, 'fail', iso(nowMs - HOUR_MS)) >= OTP_MAX_FAILURES_PER_HOUR
    const usable = ownCode && user && !accountLocked && stored.attempts < OTP_MAX_ATTEMPTS && nowMs < Date.parse(stored.expiresAt)
    if (!usable || !codeMatches(stored.codeHash, email, input.code)) {
      // Only guesses that were actually evaluated against a live code for this browser count as failures.
      if (usable) {
        repo.bumpLoginAttempts(stored.challengeHash)
        repo.addLoginEvent(email, 'fail')
      }
      return fail(c, 401, INVALID_CODE)
    }
    repo.deleteLoginCodesFor(email)
    deleteCookie(c, CHALLENGE_COOKIE, { path: '/api/auth' })
    setCookie(c, SESSION_COOKIE, repo.createSession(user.id), {
      httpOnly: true, sameSite: 'Lax', path: '/', secure: secure(), maxAge: SESSION_TTL_MS / 1000,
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

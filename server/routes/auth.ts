import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { roleFor } from '../../shared/permissions.ts'
import { body, fail, type Env, ok, router } from '../http.ts'
import type { Mailer } from '../mailer.ts'
import {
  codeMatches, type FixedLogin, generateCode, hashCode, HOUR_MS, keyedHash, loginMail, newChallenge,
  OTP_MAX_ATTEMPTS, OTP_MAX_FAILURES_PER_HOUR, OTP_MAX_ISSUES_PER_HOUR, OTP_RESEND_MS, OTP_TTL_MS,
} from '../otp.ts'
import { type Repo, SESSION_TTL_MS } from '../repo.ts'
import { requestCodeSchema, verifySchema } from '../schemas.ts'

export const SESSION_COOKIE = 'sid'
const CHALLENGE_COOKIE = 'otp_challenge'
const INVALID_CODE = '登入碼不正確或已過期，請重新取得'
const SENT_MESSAGE = '如果這個 Email 已開通，登入碼會在一分鐘內寄到。'
const secure = () => process.env.NODE_ENV === 'production'
const iso = (ms: number) => new Date(ms).toISOString()

/**
 * Issue a code bound to this browser. The membership lookup, code row and mail all run after the response,
 * so neither DB latency nor SMTP timing reveals whether the email is registered.
 */
function issueCode(c: Context<Env>, email: string, nowMs: number) {
  const challenge = newChallenge()
  setCookie(c, CHALLENGE_COOKIE, challenge, { httpOnly: true, sameSite: 'Lax', path: '/api/auth', secure: secure(), maxAge: OTP_TTL_MS / 1000 })
  c.get('background')(storeCodeAndMail(c.get('repo'), c.get('mailer'), c.get('fixedLogin'), email, challenge, nowMs))
}

async function storeCodeAndMail(
  repo: Repo, mailer: Mailer, fixedLogin: FixedLogin | undefined, email: string, challenge: string, nowMs: number,
) {
  const registered = (await repo.findUserByEmail(email)) !== null
  const fixed = fixedLogin?.email === email
  const code = fixed ? fixedLogin.code : generateCode()
  const challengeHash = keyedHash(challenge)
  // Unregistered emails get a decoy row whose hash can never match, so /verify does the same work for both.
  const codeHash = registered ? hashCode(email, code) : keyedHash(newChallenge())
  await repo.insertLoginCode({ challengeHash, email, codeHash, createdAt: iso(nowMs), expiresAt: iso(nowMs + OTP_TTL_MS), attempts: 0 })
  if (!registered || fixed) return
  try {
    await mailer.send({ to: email, ...loginMail(code) })
  } catch (err) {
    // Drop the dead code but keep the throttle entry: throttling must look the same as for unregistered emails.
    console.error('Failed to send login code:', err)
    await repo.deleteLoginCode(challengeHash)
  }
}

export const authRoutes = router()
  // Identical behaviour (body, cookie, throttling) whether or not the email is registered.
  .post('/request-code', async (c) => {
    const email = (await body(c, requestCodeSchema)).email.toLowerCase()
    const repo = c.get('repo')
    const nowMs = Date.parse(repo.now())
    c.get('background')(repo.purgeLoginData(iso(nowMs), iso(nowMs - 24 * HOUR_MS)))
    // Check-and-record is one atomic step, so parallel requests cannot outrun the resend interval or hourly cap.
    if (await repo.acquireIssueSlot(email, iso(nowMs), OTP_RESEND_MS, OTP_MAX_ISSUES_PER_HOUR)) issueCode(c, email, nowMs)
    return ok(c, { message: SENT_MESSAGE })
  })
  .post('/verify', async (c) => {
    const input = await body(c, verifySchema)
    const email = input.email.toLowerCase()
    const repo = c.get('repo')
    const nowMs = Date.parse(repo.now())
    const challenge = getCookie(c, CHALLENGE_COOKIE)
    const [stored, user, failures] = await Promise.all([
      challenge ? repo.findLoginCode(keyedHash(challenge)) : null,
      repo.findUserByEmail(email),
      repo.countLoginEvents(email, 'fail', iso(nowMs - HOUR_MS)),
    ])
    const ownCode = stored !== null && stored.email === email
    const accountLocked = failures >= OTP_MAX_FAILURES_PER_HOUR
    const live = ownCode && !accountLocked && stored.attempts < OTP_MAX_ATTEMPTS && nowMs < Date.parse(stored.expiresAt)
    // Take the attempt atomically *before* comparing, so parallel guesses cannot outrun the per-code limit.
    if (!live || !(await repo.reserveLoginAttempt(stored.challengeHash, OTP_MAX_ATTEMPTS))) return fail(c, 401, INVALID_CODE)
    if (!user || !codeMatches(stored.codeHash, email, input.code)) {
      // Only guesses evaluated against a live code for this browser count as failures (decoys included, for parity).
      await repo.addLoginEvent(email, 'fail')
      return fail(c, 401, INVALID_CODE)
    }
    await repo.deleteLoginCodesFor(email)
    deleteCookie(c, CHALLENGE_COOKIE, { path: '/api/auth' })
    setCookie(c, SESSION_COOKIE, await repo.createSession(user.id), {
      httpOnly: true, sameSite: 'Lax', path: '/', secure: secure(), maxAge: SESSION_TTL_MS / 1000,
    })
    return ok(c, user)
  })
  .post('/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) await c.get('repo').deleteSession(token)
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return ok(c, null)
  })

export const meRoutes = router().get('/', async (c) => {
  const user = c.get('user')
  const repo = c.get('repo')
  const [perms, events] = await Promise.all([repo.permissionsForUser(user.id), repo.listEvents()])
  const roles = Object.fromEntries(
    events.map((e) => [e.id, roleFor(user, e.id, perms)]).filter(([, role]) => role !== null),
  )
  return ok(c, { user, roles })
})

import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

export const OTP_TTL_MS = 10 * 60 * 1000
/** OTP_RESEND_SECONDS exists for E2E runs that log the same account in repeatedly. */
export const OTP_RESEND_MS = Number(process.env.OTP_RESEND_SECONDS ?? 60) * 1000
export const OTP_MAX_ATTEMPTS = 5
export const HOUR_MS = 60 * 60 * 1000
/**
 * Per email per hour. Brute force bound: ≤25 guesses/hour against 10^6 codes (OTP_MAX_FAILURES_PER_HOUR, not this cap).
 * OTP_MAX_ISSUES_PER_HOUR exists for E2E, where the suite logs the same admin in more than 10 times.
 */
export const OTP_MAX_ISSUES_PER_HOUR = Number(process.env.OTP_MAX_ISSUES_PER_HOUR ?? 10)
export const OTP_MAX_FAILURES_PER_HOUR = 25

// Keyed hash so a leaked DB does not reveal live codes. Without OTP_SECRET, pending codes simply die on restart.
const SECRET = process.env.OTP_SECRET ?? randomBytes(32).toString('hex')

export const generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0')
export const newChallenge = () => randomBytes(32).toString('hex')
export const keyedHash = (value: string) => createHmac('sha256', SECRET).update(value).digest('hex')
export const hashCode = (email: string, code: string) => keyedHash(`${email.toLowerCase()}:${code}`)

export function codeMatches(storedHash: string, email: string, code: string): boolean {
  const a = Buffer.from(storedHash, 'hex')
  const b = Buffer.from(hashCode(email, code), 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export const loginMail = (code: string) => ({
  subject: '曼陀號招募台登入碼',
  text: `你的登入碼是 ${code}，10 分鐘內有效。\n\n如果不是你本人要求登入，請忽略這封信。`,
})

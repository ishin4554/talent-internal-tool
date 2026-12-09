import { createHash, randomInt, timingSafeEqual } from 'node:crypto'

export const OTP_TTL_MS = 10 * 60 * 1000
export const OTP_RESEND_MS = 60 * 1000
export const OTP_MAX_ATTEMPTS = 5

export const generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0')

export const hashCode = (email: string, code: string) =>
  createHash('sha256').update(`${email.toLowerCase()}:${code}`).digest('hex')

export function codeMatches(storedHash: string, email: string, code: string): boolean {
  const a = Buffer.from(storedHash, 'hex')
  const b = Buffer.from(hashCode(email, code), 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export const loginMail = (code: string) => ({
  subject: '曼陀號招募台登入碼',
  text: `你的登入碼是 ${code}，10 分鐘內有效。\n\n如果不是你本人要求登入，請忽略這封信。`,
})

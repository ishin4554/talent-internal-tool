import { describe, expect, it } from 'vitest'
import { mailerFromEnv } from '../server/mailer.ts'

describe('mailerFromEnv', () => {
  it('without SMTP nothing is delivered', () => {
    expect(mailerFromEnv({}).delivers).toBe(false)
    expect(mailerFromEnv({ MAIL_FILE: '/tmp/x.jsonl' }).delivers).toBe(false)
  })
  it('SMTP requires MAIL_FROM', () => {
    expect(() => mailerFromEnv({ SMTP_URL: 'smtps://u:p@smtp.example.com:465' })).toThrow(/MAIL_FROM/)
  })
  it('SMTP + MAIL_FROM delivers', () => {
    expect(mailerFromEnv({ SMTP_URL: 'smtps://u:p@smtp.example.com:465', MAIL_FROM: 'a@b.org' }).delivers).toBe(true)
  })
})

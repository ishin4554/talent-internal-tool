import { describe, expect, it } from 'vitest'
import { createDisabledMailer, mailerFromEnv } from '../server/mailer.ts'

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

describe('createDisabledMailer', () => {
  it('refuses to send (no console fallback that would print codes to production logs)', async () => {
    const mailer = createDisabledMailer()
    expect(mailer.delivers).toBe(false)
    await expect(mailer.send({ to: 'a@b.org', subject: 's', text: '123456' })).rejects.toThrow(/SMTP/)
  })
})

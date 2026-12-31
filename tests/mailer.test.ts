import { describe, expect, it } from 'vitest'
import { createSmtpMailer, mailerFromEnv } from '../server/mailer.ts'
import { startSmtpSink } from './smtpSink.ts'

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

describe('createSmtpMailer', () => {
  it('delivers over SMTP with the configured sender (the production path)', async () => {
    const sink = await startSmtpSink()
    try {
      const mailer = createSmtpMailer(`smtp://127.0.0.1:${sink.port}`, '曼陀號招募組 <recruit@example.org>')
      await mailer.send({ to: 'a@b.org', subject: '登入碼', text: '你的登入碼是 123456' })
      expect(sink.messages).toHaveLength(1)
      expect(sink.messages[0].from).toContain('recruit@example.org')
      expect(sink.messages[0].to).toEqual(['<a@b.org>'])
    } finally {
      await sink.close()
    }
  })

  it('rejects when the SMTP server is unreachable, so callers can record the failure', async () => {
    const sink = await startSmtpSink()
    const port = sink.port
    await sink.close()
    await expect(createSmtpMailer(`smtp://127.0.0.1:${port}`, 'a@b.org').send({ to: 'x@y.org', subject: 's', text: 't' })).rejects.toThrow()
  })
})

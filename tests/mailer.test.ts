import { describe, expect, it } from 'vitest'
import { createSmtpMailer, mailerFromEnv, smtpTransportOptions } from '../server/mailer.ts'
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

describe('smtpTransportOptions', () => {
  it('decodes credentials, picks default ports and never takes options from the URL', () => {
    expect(smtpTransportOptions('smtps://me%40x.org:p%40ss%2Fw@smtp.example.com/?ignoreTLS=true')).toMatchObject({
      host: 'smtp.example.com', port: 465, secure: true, requireTLS: true, auth: { user: 'me@x.org', pass: 'p@ss/w' },
    })
    const plain = smtpTransportOptions('smtp://u:p@smtp.example.com?ignoreTLS=true')
    expect(plain).toMatchObject({ port: 587, secure: false, requireTLS: true })
    expect(plain).not.toHaveProperty('ignoreTLS')
  })
})

describe('createSmtpMailer', () => {
  it('delivers over SMTP with the configured sender (the production path)', async () => {
    const sink = await startSmtpSink()
    try {
      const mailer = createSmtpMailer(`smtp://127.0.0.1:${sink.port}`, '曼陀號招募組 <recruit@example.org>', { requireTLS: false })
      await mailer.send({ to: 'a@b.org', subject: '登入碼', text: '你的登入碼是 123456' })
      expect(sink.messages).toHaveLength(1)
      expect(sink.messages[0].from).toContain('recruit@example.org')
      expect(sink.messages[0].to).toEqual(['<a@b.org>'])
    } finally {
      await sink.close()
    }
  })

  it('by default refuses to send (and so to log in with the password) when the server offers no STARTTLS', async () => {
    const sink = await startSmtpSink()
    try {
      const send = createSmtpMailer(`smtp://u:p@127.0.0.1:${sink.port}`, 'a@b.org').send({ to: 'x@y.org', subject: 's', text: 't' })
      await expect(send).rejects.toThrow()
      expect(sink.messages).toHaveLength(0)
    } finally {
      await sink.close()
    }
  })

  it('URL parameters cannot switch the TLS requirement off', async () => {
    const sink = await startSmtpSink()
    try {
      for (const query of ['ignoreTLS=true', 'requireTLS=false']) {
        const send = createSmtpMailer(`smtp://u:p@127.0.0.1:${sink.port}/?${query}`, 'a@b.org').send({ to: 'x@y.org', subject: 's', text: 't' })
        await expect(send).rejects.toThrow()
      }
      expect(sink.messages).toHaveLength(0)
    } finally {
      await sink.close()
    }
  })

  it('rejects when the SMTP server is unreachable, so callers can record the failure', async () => {
    const sink = await startSmtpSink()
    const port = sink.port
    await sink.close()
    await expect(createSmtpMailer(`smtp://127.0.0.1:${port}`, 'a@b.org', { requireTLS: false }).send({ to: 'x@y.org', subject: 's', text: 't' })).rejects.toThrow()
  })
})

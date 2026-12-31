import { describe, expect, it } from 'vitest'
import { ensureAdmin } from '../server/bootstrap.ts'
import { createMemoryMailer } from '../server/mailer.ts'
import { createVercelApp, originalRequest, parseServiceAccount, productionEnv } from '../server/vercel.ts'
import { makeRepo } from './store.ts'

const SA = { project_id: 'talent-prod', client_email: 'api@talent-prod.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n' }
const FULL_ENV = {
  ADMIN_EMAIL: 'Minw.Contacts@gmail.com',
  SMTP_URL: 'smtps://u:p@smtp.example.com:465',
  MAIL_FROM: '曼陀號招募組 <recruit@example.org>',
  OTP_SECRET: 'x'.repeat(64),
  GCP_SERVICE_ACCOUNT_JSON: JSON.stringify(SA),
}

describe('productionEnv', () => {
  it('accepts a complete env and normalises the admin email', () => {
    const env = productionEnv(FULL_ENV)
    expect(env.adminEmail).toBe('minw.contacts@gmail.com')
    expect(env.serviceAccount.projectId).toBe('talent-prod')
    expect(env.databaseId).toBe('(default)')
  })

  it('names every missing variable instead of silently falling back to console mail / random OTP secret', () => {
    expect(() => productionEnv({ ADMIN_EMAIL: 'a@b.org' })).toThrow(/SMTP_URL.*MAIL_FROM.*OTP_SECRET.*GCP_SERVICE_ACCOUNT_JSON/)
  })

  it('rejects a short OTP secret', () => {
    expect(() => productionEnv({ ...FULL_ENV, OTP_SECRET: 'short' })).toThrow(/OTP_SECRET/)
  })

  describe('mail is mandatory (no fixed test login)', () => {
    const { SMTP_URL: _s, MAIL_FROM: _m, ...NO_SMTP } = FULL_ENV
    const LEFTOVER_FIXED = { FIXED_LOGIN_EMAIL: 'minw.contacts@gmail.com', FIXED_LOGIN_CODE: '246810' }

    it('requires SMTP_URL and MAIL_FROM even when old FIXED_LOGIN_* variables are still set', () => {
      expect(() => productionEnv({ ...NO_SMTP, ...LEFTOVER_FIXED })).toThrow(/SMTP_URL.*MAIL_FROM/)
    })

    it('returns the SMTP settings and nothing about a fixed login', () => {
      const env = productionEnv({ ...FULL_ENV, ...LEFTOVER_FIXED })
      expect(env.smtpUrl).toBe(FULL_ENV.SMTP_URL)
      expect(env.mailFrom).toBe(FULL_ENV.MAIL_FROM)
      expect(Object.keys(env)).not.toContain('fixedLogin')
    })

    it('rejects a non-SMTP SMTP_URL without echoing it (it carries the password)', () => {
      for (const SMTP_URL of ['https://u:hunter2@smtp.example.com', 'u:hunter2@smtp.example.com']) {
        expect(() => productionEnv({ ...FULL_ENV, SMTP_URL })).toThrow(/SMTP_URL/)
        expect(() => productionEnv({ ...FULL_ENV, SMTP_URL })).not.toThrow(/hunter2/)
      }
    })

    it('rejects SMTP_URL options (they could switch TLS checks off) without echoing the URL', () => {
      for (const SMTP_URL of ['smtp://u:hunter2@smtp.example.com:587?ignoreTLS=true', 'smtps://u:hunter2@smtp.example.com:465/?tls.rejectUnauthorized=false']) {
        expect(() => productionEnv({ ...FULL_ENV, SMTP_URL })).toThrow(/SMTP_URL/)
        expect(() => productionEnv({ ...FULL_ENV, SMTP_URL })).not.toThrow(/hunter2/)
      }
    })

    it('accepts smtp:// (STARTTLS) as well as smtps://', () => {
      expect(productionEnv({ ...FULL_ENV, SMTP_URL: 'smtp://u:p@smtp.example.com:587' }).smtpUrl).toMatch(/^smtp:/)
    })
  })
})

describe('parseServiceAccount', () => {
  it('reads raw JSON or base64 JSON', () => {
    const want = { projectId: 'talent-prod', clientEmail: SA.client_email, privateKey: SA.private_key }
    expect(parseServiceAccount(JSON.stringify(SA))).toEqual(want)
    expect(parseServiceAccount(Buffer.from(JSON.stringify(SA)).toString('base64'))).toEqual(want)
  })

  it('fails clearly on garbage without echoing the value', () => {
    expect(() => parseServiceAccount('not-json-secret')).toThrow(/GCP_SERVICE_ACCOUNT_JSON/)
    expect(() => parseServiceAccount('not-json-secret')).not.toThrow(/not-json-secret/)
  })
})

describe('ensureAdmin', () => {
  it('creates the bootstrap admin once, even when cold starts race', async () => {
    const repo = makeRepo()
    await Promise.all([ensureAdmin(repo, 'minw.contacts@gmail.com'), ensureAdmin(repo, 'minw.contacts@gmail.com')])
    await ensureAdmin(repo, 'minw.contacts@gmail.com')
    const users = await repo.listUsers()
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({ email: 'minw.contacts@gmail.com', isAdmin: true })
  })

  it('does not resurrect the admin after it was deleted (cold starts keep happening)', async () => {
    const repo = makeRepo()
    await ensureAdmin(repo, 'minw.contacts@gmail.com')
    await repo.deleteUser((await repo.findUserByEmail('minw.contacts@gmail.com'))!.id)
    await ensureAdmin(repo, 'minw.contacts@gmail.com')
    expect(await repo.findUserByEmail('minw.contacts@gmail.com')).toBeNull()
  })

  it('does not re-promote an existing user that was demoted', async () => {
    const repo = makeRepo()
    const u = await repo.createUser({ email: 'minw.contacts@gmail.com', name: 'Min' })
    await ensureAdmin(repo, 'minw.contacts@gmail.com')
    expect((await repo.findUser(u.id))?.isAdmin).toBe(false)
  })
})

describe('createVercelApp', () => {
  function build() {
    const repo = makeRepo()
    const mailer = createMemoryMailer()
    const pending: Promise<unknown>[] = []
    const app = createVercelApp({ repo, mailer, adminEmail: 'minw.contacts@gmail.com', waitUntil: (p) => void pending.push(p) })
    const flush = () => Promise.all(pending.splice(0))
    const requestCode = (email: string, ip: string) =>
      app.request('/api/auth/request-code', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify({ email }),
      })
    // request-code then verify from the same browser (challenge cookie); a function picks codes after the mail arrives
    const login = async (email: string, codesFor: (mailed: string) => string[]) => {
      const res = await requestCode(email, '3.3.3.3')
      await flush()
      const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
      const statuses: number[] = []
      for (const code of codesFor(mailer.lastCodeFor(email))) {
        const r = await app.request('/api/auth/verify', {
          method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ email, code }),
        })
        statuses.push(r.status)
      }
      return statuses
    }
    return { repo, mailer, app, flush, requestCode, login }
  }

  it('logs in only with the mailed code; the old fixed code is just a wrong guess', async () => {
    const { login, mailer } = build()
    const OLD_FIXED = '246810'
    const statuses = await login('minw.contacts@gmail.com', (mailed) => [mailed === OLD_FIXED ? '135790' : OLD_FIXED, mailed])
    expect(statuses).toEqual([401, 200])
    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]).toMatchObject({ to: 'minw.contacts@gmail.com' })
  })

  it('bootstraps the admin and hands the login mail to waitUntil so it survives the response', async () => {
    const { mailer, flush, requestCode, repo } = build()
    expect((await requestCode('minw.contacts@gmail.com', '1.1.1.1')).status).toBe(200)
    await flush()
    expect(mailer.lastCodeFor('minw.contacts@gmail.com')).toMatch(/^\d{6}$/)
    expect((await repo.findUserByEmail('minw.contacts@gmail.com'))?.isAdmin).toBe(true)
  })

  it('rate limits per client IP from the Vercel proxy headers, not one global bucket', async () => {
    const { requestCode } = build()
    for (let i = 0; i < 10; i += 1) expect((await requestCode(`u${i}@x.org`, '1.1.1.1')).status).toBe(200)
    expect((await requestCode('u@x.org', '1.1.1.1')).status).toBe(429)
    expect((await requestCode('u@x.org', '2.2.2.2')).status).toBe(200)
  })
})

describe('originalRequest', () => {
  it('restores the original path when Vercel hands over the rewritten /api?path=… form', () => {
    const req = originalRequest(new Request('https://x.app/api?path=events%2Fe1%2Fcandidates&q=1', { method: 'POST', body: '{}' }))
    expect(new URL(req.url).pathname).toBe('/api/events/e1/candidates')
    expect(new URL(req.url).search).toBe('?q=1')
    expect(req.method).toBe('POST')
  })

  it('leaves original-path requests alone', () => {
    const req = new Request('https://x.app/api/me?path=me')
    expect(originalRequest(req)).toBe(req)
  })
})

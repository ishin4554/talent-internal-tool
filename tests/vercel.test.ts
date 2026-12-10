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
    return { repo, mailer, app, flush, requestCode }
  }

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

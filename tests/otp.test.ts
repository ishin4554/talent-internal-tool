import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type Mailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import { createBackground, makeRepo } from './store.ts'

let t = 0
let app: ReturnType<typeof createApp>
let mailer: MemoryMailer
let repo: Repo
let bg: ReturnType<typeof createBackground>

const MIN = 60 * 1000
/** First non-empty cookie the response sets (challenge for request-code, session for verify). */
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').match(/(?:sid|otp_challenge)=[^;]+/g)?.find((c) => !c.endsWith('=')) ?? ''

async function post(path: string, body: unknown, cookie = '') {
  const res = await app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })
  return { status: res.status, cookie: cookieOf(res), json: (await res.json()) as { success: boolean; error?: string } }
}
/** Waits for the background issuance (lookup, code row, mail) the response deliberately does not wait for. */
async function requestCode(email: string, cookie = '') {
  const res = await post('/api/auth/request-code', { email }, cookie)
  await bg.flush()
  return res
}
const verify = (email: string, code: string, challenge: string) => post('/api/auth/verify', { email, code }, challenge)

async function build(m: Mailer = createMemoryMailer()) {
  repo = makeRepo(() => new Date(t).toISOString())
  await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  bg = createBackground()
  app = createApp(repo, { mailer: m, background: bg.run })
}

beforeEach(async () => {
  t = Date.parse('2026-12-10T00:00:00Z')
  mailer = createMemoryMailer()
  await build(mailer)
})

describe('email OTP login', () => {
  it('answers the same for unknown emails (body and challenge cookie) and sends nothing', async () => {
    const known = await requestCode('admin@m.org')
    const unknown = await requestCode('nobody@example.com')
    expect(unknown.status).toBe(known.status)
    expect(unknown.json).toEqual(known.json)
    expect(known.cookie).toMatch(/^otp_challenge=/)
    expect(unknown.cookie).toMatch(/^otp_challenge=/)
    expect(mailer.sent.map((m) => m.to)).toEqual(['admin@m.org'])
  })

  it('does not wait for mail delivery (no timing difference)', async () => {
    await build({ delivers: true, send: () => new Promise(() => {}) })
    const r = await Promise.race([post('/api/auth/request-code', { email: 'admin@m.org' }), new Promise((res) => setTimeout(() => res('timeout'), 200))])
    expect(r).not.toBe('timeout')
  })

  it('sends a 6-digit code that logs the user in once, only from the requesting browser', async () => {
    const { cookie } = await requestCode('Admin@M.org')
    const code = mailer.lastCodeFor('admin@m.org')
    expect(code).toMatch(/^\d{6}$/)
    expect((await verify('admin@m.org', code, '')).status).toBe(401)
    const ok = await verify('admin@m.org', code, cookie)
    expect(ok.status).toBe(200)
    expect(ok.cookie).toContain('sid=')
    expect((await verify('admin@m.org', code, cookie)).status).toBe(401)
  })

  it('locks a code after 5 wrong guesses from its own browser', async () => {
    const { cookie } = await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i += 1) expect((await verify('admin@m.org', wrong, cookie)).status).toBe(401)
    expect((await verify('admin@m.org', code, cookie)).status).toBe(401)
  })

  it("an attacker's guesses (other browser) do not lock the victim's code", async () => {
    const victim = await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 10; i += 1) await verify('admin@m.org', wrong, 'otp_challenge=forged')
    expect((await verify('admin@m.org', code, victim.cookie)).status).toBe(200)
  })

  it('expires codes after 10 minutes', async () => {
    const { cookie } = await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    t += 11 * MIN
    expect((await verify('admin@m.org', code, cookie)).status).toBe(401)
  })

  it('throttles resend to once per minute per email, identically for unknown emails', async () => {
    const first = await requestCode('admin@m.org')
    const again = await requestCode('admin@m.org', first.cookie)
    const u1 = await requestCode('nobody@example.com')
    const u2 = await requestCode('nobody@example.com', u1.cookie)
    expect(mailer.sent).toHaveLength(1)
    expect(again.cookie).toBe('')
    expect(u2.cookie).toBe('')
    // the first code still works from the first browser
    expect((await verify('admin@m.org', mailer.lastCodeFor('admin@m.org'), first.cookie)).status).toBe(200)
  })

  it('caps codes issued per email per hour', async () => {
    for (let i = 0; i < 12; i += 1) {
      await requestCode('admin@m.org')
      t += 61 * 1000
    }
    expect(mailer.sent).toHaveLength(10)
  })

  it('caps failed verifications per email per hour across reissued codes', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { cookie } = await requestCode('admin@m.org')
      const code = mailer.lastCodeFor('admin@m.org')
      const wrong = code === '000000' ? '111111' : '000000'
      for (let i = 0; i < 5; i += 1) await verify('admin@m.org', wrong, cookie)
      t += 61 * 1000
    }
    const { cookie } = await requestCode('admin@m.org')
    expect((await verify('admin@m.org', mailer.lastCodeFor('admin@m.org'), cookie)).status).toBe(401)
  })

  it('does not count guesses against an already-dead code as account failures', async () => {
    const { cookie } = await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 12; i += 1) await verify('admin@m.org', wrong, cookie)
    t += 61 * 1000
    expect(await repo.countLoginEvents('admin@m.org', 'fail', new Date(0).toISOString())).toBe(5)
  })

  it('keeps throttling after a failed delivery (same as unregistered emails)', async () => {
    const sent: string[] = []
    let fail = true
    await build({ delivers: true, send: async (m) => { if (fail) throw new Error('down'); sent.push(m.to) } })
    await requestCode('admin@m.org')
    fail = false
    const again = await requestCode('admin@m.org')
    expect(again.cookie).toBe('')
    expect(sent).toEqual([])
  })

  it('parallel guesses from one browser are bounded by the per-code attempt limit', async () => {
    const { cookie } = await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    const wrong = code === '000000' ? '111111' : '000000'
    await Promise.all(Array.from({ length: 15 }, () => verify('admin@m.org', wrong, cookie)))
    expect(await repo.countLoginEvents('admin@m.org', 'fail', new Date(0).toISOString())).toBe(5)
    expect((await verify('admin@m.org', code, cookie)).status).toBe(401)
  })

  it('parallel code requests issue a single code', async () => {
    await Promise.all(Array.from({ length: 8 }, () => post('/api/auth/request-code', { email: 'admin@m.org' })))
    await bg.flush()
    expect(mailer.sent).toHaveLength(1)
  })

  it('a wrong guess costs the same work for unregistered emails (no timing oracle), and never logs them in', async () => {
    const { cookie } = await requestCode('nobody@example.com')
    expect(cookie).toMatch(/^otp_challenge=/)
    for (const guess of ['000000', '123456']) expect((await verify('nobody@example.com', guess, cookie)).status).toBe(401)
    expect(await repo.countLoginEvents('nobody@example.com', 'fail', new Date(0).toISOString())).toBe(2)
    expect(mailer.sent).toEqual([])
  })
})

import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { openDb } from '../server/db.ts'
import { createMemoryMailer, type MemoryMailer } from '../server/mailer.ts'
import { createRepo } from '../server/repo.ts'

let t = Date.parse('2026-12-10T00:00:00Z')
let app: ReturnType<typeof createApp>
let mailer: MemoryMailer

async function post(path: string, body: unknown) {
  const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, cookie: res.headers.get('set-cookie'), json: (await res.json()) as { success: boolean; error?: string } }
}
const requestCode = (email: string) => post('/api/auth/request-code', { email })
const verify = (email: string, code: string) => post('/api/auth/verify', { email, code })

beforeEach(() => {
  t = Date.parse('2026-12-10T00:00:00Z')
  const repo = createRepo(openDb(':memory:'), () => new Date(t).toISOString())
  repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  mailer = createMemoryMailer()
  app = createApp(repo, { mailer })
})

describe('email OTP login', () => {
  it('answers the same for unknown emails and sends nothing', async () => {
    const known = await requestCode('admin@m.org')
    const unknown = await requestCode('nobody@example.com')
    expect(unknown.status).toBe(known.status)
    expect(unknown.json).toEqual(known.json)
    expect(mailer.sent.map((m) => m.to)).toEqual(['admin@m.org'])
  })

  it('sends a 6-digit code that logs the user in once', async () => {
    await requestCode('Admin@M.org')
    const code = mailer.lastCodeFor('admin@m.org')
    expect(code).toMatch(/^\d{6}$/)
    const ok = await verify('admin@m.org', code)
    expect(ok.status).toBe(200)
    expect(ok.cookie).toContain('sid=')
    expect((await verify('admin@m.org', code)).status).toBe(401)
  })

  it('rejects wrong codes and locks after 5 failures', async () => {
    await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i += 1) expect((await verify('admin@m.org', wrong)).status).toBe(401)
    expect((await verify('admin@m.org', code)).status).toBe(401)
  })

  it('expires codes after 10 minutes', async () => {
    await requestCode('admin@m.org')
    const code = mailer.lastCodeFor('admin@m.org')
    t += 11 * 60 * 1000
    expect((await verify('admin@m.org', code)).status).toBe(401)
  })

  it('a newer code invalidates the older one', async () => {
    await requestCode('admin@m.org')
    const first = mailer.lastCodeFor('admin@m.org')
    t += 61 * 1000
    await requestCode('admin@m.org')
    const second = mailer.lastCodeFor('admin@m.org')
    if (first !== second) expect((await verify('admin@m.org', first)).status).toBe(401)
    expect((await verify('admin@m.org', second)).status).toBe(200)
  })

  it('throttles resend to once per minute per email', async () => {
    await requestCode('admin@m.org')
    await requestCode('admin@m.org')
    expect(mailer.sent).toHaveLength(1)
  })
})

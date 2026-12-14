import { describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type Mailer } from '../server/mailer.ts'
import { makeEvent } from './fixtures.ts'
import { makeRepo } from './store.ts'

async function scenario(mailer: Mailer) {
  const repo = makeRepo()
  const admin = await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  const { id: _i, createdAt: _c, ...input } = makeEvent()
  const event = await repo.createEvent(input)
  const app = createApp(repo, { mailer })
  await app.request(`/api/public/events/${event.id}/apply`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answers: { name: '王小明', email: 'ming@x.com', track: 'PM', agree: true } }),
  })
  const token = await repo.createSession(admin.id)
  const [cand] = await repo.listCandidates(event.id)
  const res = await app.request(`/api/candidates/${cand.id}/move`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: `sid=${token}` },
    body: JSON.stringify({ toStageId: 's-interview' }),
  })
  return { res, outbox: await repo.outboxForEvent(event.id) }
}

describe('transition email delivery', () => {
  it('sends through the mailer and records status sent', async () => {
    const mailer = createMemoryMailer()
    const { res, outbox } = await scenario(mailer)
    expect(res.status).toBe(200)
    expect(mailer.sent.map((m) => m.to).sort()).toEqual(['hr@m.org', 'lead@m.org', 'ming@x.com'])
    expect(outbox.every((m) => m.status === 'sent')).toBe(true)
  })

  it('a failing mailer does not undo the move; emails are marked failed', async () => {
    const broken: Mailer = { delivers: true, send: async () => { throw new Error('SMTP down') } }
    const { res, outbox } = await scenario(broken)
    expect(res.status).toBe(200)
    expect(outbox.every((m) => m.status === 'failed' && m.error === 'SMTP down')).toBe(true)
  })

  it('a non-delivering mailer (no SMTP configured) marks emails as logged', async () => {
    const { outbox } = await scenario({ delivers: false, send: async () => {} })
    expect(outbox.every((m) => m.status === 'logged')).toBe(true)
  })
})

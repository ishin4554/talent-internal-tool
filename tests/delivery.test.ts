import { describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { deliver } from '../server/delivery.ts'
import { createMemoryMailer, type Mailer } from '../server/mailer.ts'
import type { OutboxEmail } from '../shared/types.ts'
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

const mail: OutboxEmail = { id: 'm1', eventId: 'e', candidateId: 'c', to: 'a@b.c', subject: 's', body: 'b', createdAt: '', status: 'sending', error: 'old' }
const save = async (m: OutboxEmail) => m
const NOW = '2026-12-31T00:00:00.000Z'

describe('moving a candidate queues emails for review', () => {
  it('does not send anything; emails wait as pending', async () => {
    const mailer = createMemoryMailer()
    const { res, outbox } = await scenario(mailer)
    expect(res.status).toBe(200)
    const json = (await res.json()) as { data: { emails: OutboxEmail[] } }
    expect(json.data.emails.map((m) => m.status)).toEqual(['pending', 'pending', 'pending'])
    expect(mailer.sent).toEqual([])
    expect(outbox.map((m) => m.to).sort()).toEqual(['hr@m.org', 'lead@m.org', 'ming@x.com'])
    expect(outbox.every((m) => m.status === 'pending')).toBe(true)
  })
})

describe('deliver', () => {
  it('records sent + time and clears a previous error', async () => {
    const mailer = createMemoryMailer()
    const [out] = await deliver(mailer, [mail], save, () => NOW)
    expect(mailer.sent).toEqual([{ to: 'a@b.c', subject: 's', text: 'b' }])
    expect(out).toMatchObject({ status: 'sent', sentAt: NOW, attemptedAt: NOW })
    expect(out.error).toBeUndefined()
  })

  it('a failing mailer marks the email failed with the error and attempt time, no sentAt', async () => {
    const broken: Mailer = { delivers: true, send: async () => { throw new Error('SMTP down') } }
    const [out] = await deliver(broken, [mail], save, () => NOW)
    expect(out).toMatchObject({ status: 'failed', error: 'SMTP down', attemptedAt: NOW })
    expect(out.sentAt).toBeUndefined()
  })

  it('a non-delivering mailer (no SMTP configured) marks emails as logged', async () => {
    const [out] = await deliver({ delivers: false, send: async () => {} }, [mail], save, () => NOW)
    expect(out).toMatchObject({ status: 'logged', sentAt: NOW })
  })

  it('a sent email whose outcome cannot be saved is never marked failed (no resend → no duplicate)', async () => {
    const mailer = createMemoryMailer()
    const saved: OutboxEmail[] = []
    let calls = 0
    const flaky = async (m: OutboxEmail) => {
      calls++
      if (calls === 1) throw new Error('db down')
      saved.push(m)
      return m
    }
    const [out] = await deliver(mailer, [mail], flaky, () => NOW)
    expect(mailer.sent).toHaveLength(1)
    expect(out.status).toBe('sent')
    expect(saved.every((m) => m.status !== 'failed')).toBe(true)
  })
})

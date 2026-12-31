import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type Mailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import type { OutboxEmail } from '../shared/types.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'
import { makeRepo } from './store.ts'

const { id: _id, createdAt: _c, ...eventInput } = makeEvent()

let repo: Repo
let mailer: MemoryMailer
let app: ReturnType<typeof createApp>
let eventId: string
let opCk: string
let scCk: string
let outCk: string

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const res = await app.request(path, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.cookie ? { cookie: init.cookie } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = (await res.json()) as { success: boolean; data?: any; error?: string }
  return { status: res.status, ...json }
}

async function session(email: string, role: 'operator' | 'scorer' | null) {
  const user = await repo.createUser({ email, name: email })
  if (role) await repo.setPermission(user.id, eventId, role)
  return `sid=${await repo.createSession(user.id)}`
}

/** Move the candidate so the transition queues its 3 emails, and return them. */
async function queue(): Promise<OutboxEmail[]> {
  const cand = await repo.insertCandidate(makeCandidate({ id: crypto.randomUUID(), eventId }))
  const moved = await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-interview' }, cookie: opCk })
  expect(moved.status).toBe(200)
  return moved.data.emails
}

function useMailer(next: Mailer) {
  app = createApp(repo, { mailer: next })
}

beforeEach(async () => {
  repo = makeRepo()
  mailer = createMemoryMailer()
  app = createApp(repo, { mailer })
  eventId = (await repo.createEvent(eventInput)).id
  opCk = await session('op@m.org', 'operator')
  scCk = await session('sc@m.org', 'scorer')
  outCk = await session('out@m.org', null)
})

describe('pending mail review', () => {
  it('only operators can send, edit, cancel or delete', async () => {
    const [m] = await queue()
    for (const cookie of [scCk, outCk]) {
      expect((await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie })).status).toBeGreaterThanOrEqual(403)
      expect((await call(`/api/outbox/${m.id}`, { method: 'PATCH', body: { to: 'x@y.co', subject: 's', body: 'b' }, cookie })).status).toBeGreaterThanOrEqual(403)
      expect((await call(`/api/outbox/${m.id}/cancel`, { method: 'POST', cookie })).status).toBeGreaterThanOrEqual(403)
      expect((await call(`/api/outbox/${m.id}`, { method: 'DELETE', cookie })).status).toBeGreaterThanOrEqual(403)
    }
    expect((await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] } })).status).toBe(401)
    expect(mailer.sent).toEqual([])
    expect((await repo.findEmail(m.id))?.status).toBe('pending')
  })

  it('sends one email on confirm and records sent time', async () => {
    const [m] = await queue()
    const res = await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie: opCk })
    expect(res.status).toBe(200)
    expect(res.data.emails).toHaveLength(1)
    expect(res.data.emails[0]).toMatchObject({ id: m.id, status: 'sent' })
    expect(res.data.emails[0].sentAt).toBeTruthy()
    expect(mailer.sent.map((s) => s.to)).toEqual([m.to])
    expect(res.data.skipped).toEqual([])
  })

  it('batch sends selected emails; already sent ones are skipped, never sent twice', async () => {
    const mails = await queue()
    const ids = mails.map((m) => m.id)
    await call('/api/outbox/send', { method: 'POST', body: { ids: [ids[0]] }, cookie: opCk })
    const res = await call('/api/outbox/send', { method: 'POST', body: { ids }, cookie: opCk })
    expect(res.status).toBe(200)
    expect(res.data.emails.map((m: OutboxEmail) => m.id).sort()).toEqual([ids[1], ids[2]].sort())
    expect(res.data.skipped).toEqual([ids[0]])
    expect(mailer.sent).toHaveLength(3)
  })

  it('failed emails show the error and can be resent', async () => {
    const [m] = await queue()
    useMailer({ delivers: true, send: async () => { throw new Error('SMTP down') } })
    const failed = await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie: opCk })
    expect(failed.data.emails[0]).toMatchObject({ status: 'failed', error: 'SMTP down' })
    useMailer(mailer)
    const retried = await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie: opCk })
    expect(retried.data.emails[0].status).toBe('sent')
    expect(retried.data.emails[0].error).toBeUndefined()
    expect(mailer.sent).toHaveLength(1)
  })

  it('edits recipient, subject and body before sending; the edited version is sent', async () => {
    const [m] = await queue()
    const edit = { to: 'new@x.com, cc@x.com', subject: '改過的主旨', body: '改過的內文' }
    const res = await call(`/api/outbox/${m.id}`, { method: 'PATCH', body: edit, cookie: opCk })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ ...edit, status: 'pending' })
    await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie: opCk })
    expect(mailer.sent).toEqual([{ to: edit.to, subject: edit.subject, text: edit.body }])
  })

  it('rejects invalid edits and edits of emails that are no longer pending', async () => {
    const [m] = await queue()
    expect((await call(`/api/outbox/${m.id}`, { method: 'PATCH', body: { to: 'not-an-email', subject: 's', body: 'b' }, cookie: opCk })).status).toBe(400)
    expect((await call(`/api/outbox/${m.id}`, { method: 'PATCH', body: { to: 'a@b.co', subject: '', body: 'b' }, cookie: opCk })).status).toBe(400)
    await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie: opCk })
    expect((await call(`/api/outbox/${m.id}`, { method: 'PATCH', body: { to: 'a@b.co', subject: 's', body: 'b' }, cookie: opCk })).status).toBe(409)
    expect((await call('/api/outbox/missing', { method: 'PATCH', body: { to: 'a@b.co', subject: 's', body: 'b' }, cookie: opCk })).status).toBe(404)
  })

  it('cancel keeps the record but it can no longer be sent', async () => {
    const [m] = await queue()
    const res = await call(`/api/outbox/${m.id}/cancel`, { method: 'POST', cookie: opCk })
    expect(res.status).toBe(200)
    expect(res.data.status).toBe('cancelled')
    const send = await call('/api/outbox/send', { method: 'POST', body: { ids: [m.id] }, cookie: opCk })
    expect(send.data.skipped).toEqual([m.id])
    expect(mailer.sent).toEqual([])
    expect((await call(`/api/events/${eventId}/outbox`, { cookie: opCk })).data.find((x: OutboxEmail) => x.id === m.id).status).toBe('cancelled')
  })

  it('delete removes pending/cancelled emails but never a sent record', async () => {
    const [a, b] = await queue()
    expect((await call(`/api/outbox/${a.id}`, { method: 'DELETE', cookie: opCk })).status).toBe(200)
    expect(await repo.findEmail(a.id)).toBeNull()
    await call('/api/outbox/send', { method: 'POST', body: { ids: [b.id] }, cookie: opCk })
    expect((await call(`/api/outbox/${b.id}`, { method: 'DELETE', cookie: opCk })).status).toBe(409)
    expect((await call(`/api/outbox/${b.id}/cancel`, { method: 'POST', cookie: opCk })).status).toBe(409)
    expect(await repo.findEmail(b.id)).not.toBeNull()
  })

  it('send validates its body', async () => {
    expect((await call('/api/outbox/send', { method: 'POST', body: { ids: [] }, cookie: opCk })).status).toBe(400)
    expect((await call('/api/outbox/send', { method: 'POST', body: {}, cookie: opCk })).status).toBe(400)
  })
})

describe('pending mail review across events', () => {
  it('a batch with an email from an event the operator cannot operate is rejected and sends nothing', async () => {
    const [mine] = await queue()
    const other = await repo.createEvent(eventInput)
    const foreign = await repo.insertEmail({ eventId: other.id, candidateId: 'x', to: 'f@x.com', subject: 's', body: 'b' })
    const res = await call('/api/outbox/send', { method: 'POST', body: { ids: [mine.id, foreign.id] }, cookie: opCk })
    expect(res.status).toBe(404)
    expect(mailer.sent).toEqual([])
    expect((await repo.findEmail(mine.id))?.status).toBe('pending')
  })

  it('ids that no longer exist are skipped', async () => {
    const [m] = await queue()
    const res = await call('/api/outbox/send', { method: 'POST', body: { ids: ['gone', m.id] }, cookie: opCk })
    expect(res.status).toBe(200)
    expect(res.data.skipped).toEqual(['gone'])
    expect(mailer.sent).toHaveLength(1)
  })
})

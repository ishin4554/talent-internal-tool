import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import type { EventInput } from '../shared/eventConfig.ts'
import type { AvailabilityConfig, FormField } from '../shared/types.ts'
import { makeEvent } from './fixtures.ts'
import { createBackground, makeRepo } from './store.ts'

type App = ReturnType<typeof createApp>
let app: App
let repo: Repo
let mailer: MemoryMailer
let bg: ReturnType<typeof createBackground>
const now = () => '2027-01-05T00:00:00.000Z'

const survey: AvailabilityConfig = { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30 }
const slotsQ: FormField = { key: 'slots', label: '可面試時段', type: 'availability', required: true, availability: survey }
const extraQ: FormField = { key: 'second', label: '第二輪時段', type: 'availability', required: false, availability: { ...survey, dayStart: '10:00', dayEnd: '12:00', slotMinutes: 60 } }
const base = makeEvent()
const { id: _id, createdAt: _c, ...eventInput } = makeEvent({
  formFields: [...base.formFields, slotsQ, extraQ],
  applyEmails: {
    enabled: true,
    actions: [
      { type: 'email', recipient: 'candidate', subject: '收到報名', body: '{{name}} 你好，時段：{{slots}}' },
      { type: 'email', recipient: 'custom', customTo: 'hr@m.org', subject: '新報名 {{name}}', body: '時段：{{slots}}' },
    ],
  },
})

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const res = await app.request(path, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.cookie ? { cookie: init.cookie } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = (await res.json()) as { success: boolean; data?: any; error?: string; details?: any }
  return { status: res.status, ...json }
}

async function login(email: string) {
  const req = await app.request('/api/auth/request-code', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
  })
  await bg.flush()
  const challenge = (req.headers.get('set-cookie') ?? '').split(';')[0]
  const res = await app.request('/api/auth/verify', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: challenge },
    body: JSON.stringify({ email, code: mailer.lastCodeFor(email) }),
  })
  return (res.headers.get('set-cookie') ?? '').match(/sid=[^;]+/)?.[0] ?? ''
}

const answers = (name: string, email: string, extra: Record<string, unknown> = {}) => ({ name, email, track: 'PM', agree: true, ...extra })
const apply = (eventId: string, a: Record<string, unknown>) => call(`/api/public/events/${eventId}/apply`, { method: 'POST', body: { answers: a } })

beforeEach(async () => {
  repo = makeRepo(now)
  await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  mailer = createMemoryMailer()
  bg = createBackground()
  app = createApp(repo, { mailer, background: bg.run })
})

async function setup(input: EventInput = eventInput) {
  const adminCk = await login('admin@m.org')
  const ev = await call('/api/events', { method: 'POST', body: input, cookie: adminCk })
  expect(ev.status).toBe(201)
  const eventId = ev.data.id as string
  const scUser = await call('/api/admin/users', { method: 'POST', body: { email: 'sc@m.org', name: 'Sc' }, cookie: adminCk })
  await call(`/api/admin/users/${scUser.data.id}/permissions`, { method: 'PUT', body: { eventId, role: 'scorer' }, cookie: adminCk })
  const scCk = await login('sc@m.org')
  return { eventId, adminCk, scCk }
}

const idOf = async (eventId: string, email: string) => (await repo.listCandidates(eventId)).find((c) => c.email === email)!.id

describe('applying with a time question', () => {
  it('stores the picked slots (deduped, sorted)', async () => {
    const { eventId } = await setup()
    const res = await apply(eventId, answers('王小明', 'ming@x.com', { slots: ['2027-01-19T19:00', '2027-01-18T19:00', '2027-01-18T19:00'] }))
    expect(res.status).toBe(201)
    const [cand] = await repo.listCandidates(eventId)
    expect(cand.answers.slots).toEqual(['2027-01-18T19:00', '2027-01-19T19:00'])
    expect(cand.answers).not.toHaveProperty('second')
  })

  it('rejects slots outside the range and a missing required answer', async () => {
    const { eventId } = await setup()
    const outside = await apply(eventId, answers('王小明', 'ming@x.com', { slots: ['2027-01-18T18:30'] }))
    expect(outside.status).toBe(400)
    expect(outside.details.slots).toContain('範圍')
    const missing = await apply(eventId, answers('王小明', 'ming@x.com', { slots: [] }))
    expect(missing.status).toBe(400)
    expect(missing.details.slots).toBe('至少選一個時段')
    expect(await repo.listCandidates(eventId)).toHaveLength(0)
  })

  it('caps an oversized answer', async () => {
    const { eventId } = await setup()
    const res = await apply(eventId, answers('王小明', 'ming@x.com', { slots: Array.from({ length: 5000 }, () => '2027-01-18T19:00') }))
    expect(res.status).toBe(400)
  })

  it('puts the merged ranges in the HR email but not in the applicant confirmation', async () => {
    const { eventId } = await setup()
    await apply(eventId, answers('王小明', 'ming@x.com', { slots: ['2027-01-18T19:00', '2027-01-18T19:30'] }))
    await bg.flush()
    const mails = await repo.outboxForCandidate(await idOf(eventId, 'ming@x.com'))
    expect(mails.find((m) => m.to === 'hr@m.org')?.body).toBe('時段：1/18（一）19:00–20:00')
    expect(mails.find((m) => m.to === 'ming@x.com')?.body).toBe('王小明 你好，時段：')
  })
})

describe('statistics tab', () => {
  it('counts per slot for each time question and lists who has not answered', async () => {
    const { eventId, adminCk } = await setup()
    await apply(eventId, answers('王小明', 'ming@x.com', { slots: ['2027-01-18T19:00', '2027-01-18T19:30'], second: ['2027-01-20T10:00'] }))
    await apply(eventId, answers('李小華', 'hua@x.com', { slots: ['2027-01-18T19:00'] }))
    const ming = await idOf(eventId, 'ming@x.com')
    const hua = await idOf(eventId, 'hua@x.com')
    const res = await call(`/api/events/${eventId}/availability`, { cookie: adminCk })
    expect(res.status).toBe(200)
    expect(res.data.map((q: { key: string; label: string }) => [q.key, q.label])).toEqual([['slots', '可面試時段'], ['second', '第二輪時段']])
    const [first, second] = res.data
    expect(first.survey).toEqual(survey)
    // Candidates applying in the same millisecond have no defined order (Firestore); compare as a set.
    expect([...first.summary.slots.find((s: { id: string }) => s.id === '2027-01-18T19:00').candidateIds].sort()).toEqual([ming, hua].sort())
    expect(first.summary.maxCount).toBe(2)
    expect(first.summary.notSubmitted).toEqual([])
    expect(second.summary.respondents).toEqual([{ candidateId: ming, name: '王小明', slots: ['2027-01-20T10:00'] }])
    expect(second.summary.notSubmitted).toEqual([{ candidateId: hua, name: '李小華' }])
  })

  it('is empty without a time question and hidden from scorers', async () => {
    const plain = await setup({ ...eventInput, formFields: base.formFields, applyEmails: undefined })
    expect((await call(`/api/events/${plain.eventId}/availability`, { cookie: plain.adminCk })).data).toEqual([])
    expect((await call(`/api/events/${plain.eventId}/availability`, { cookie: plain.scCk })).status).toBe(403)
  })

  it('copies the question settings when the event is duplicated', async () => {
    const { eventId, adminCk } = await setup()
    const copy = await call(`/api/events/${eventId}/duplicate`, { method: 'POST', body: { copyMembers: false }, cookie: adminCk })
    expect(copy.status).toBe(201)
    expect(copy.data.formFields.find((f: FormField) => f.key === 'slots')).toEqual(slotsQ)
  })
})

describe('links from the old time survey stage are gone', () => {
  it('has no public link or resend endpoints', async () => {
    const { adminCk } = await setup()
    // Falls through to the signed-in API, so an anonymous visitor just gets 401.
    expect([401, 404]).toContain((await call('/api/public/availability/abcdefghijklmnopqrstuvwxyz')).status)
    expect((await call('/api/candidates/x/availability/resend', { method: 'POST', cookie: adminCk })).status).toBe(404)
  })
})

describe('an event saved with an old time survey stage (MIN-62)', () => {
  async function legacySetup() {
    const adminCk = await login('admin@m.org')
    const legacy = {
      ...eventInput,
      stages: [...eventInput.stages, { id: 's-time', name: '時間調查', criteria: [], availability: { ...survey, linkTtlDays: 7 } }],
      transitions: [
        ...eventInput.transitions,
        { id: 't-time', from: 's-applied', to: 's-time', actions: [{ type: 'email', recipient: 'candidate', subject: '調查', body: '{{availabilityLink}}' }] },
      ],
    } as unknown as EventInput
    const event = await repo.createEvent(legacy)
    return { adminCk, eventId: event.id }
  }

  it('loads, saves back, moves candidates into the old stage and shows stats from the question', async () => {
    const { adminCk, eventId } = await legacySetup()
    const got = await call(`/api/events/${eventId}`, { cookie: adminCk })
    expect(got.status).toBe(200)
    expect(got.data.stages.at(-1)).toEqual({ id: 's-time', name: '時間調查', criteria: [] })
    expect((await call('/api/events', { cookie: adminCk })).data[0].stages.at(-1)).not.toHaveProperty('availability')

    // An old page may still send the stage survey back: accepted, and dropped.
    const { id: _i, createdAt: _cr, role: _r, ...rest } = got.data
    const sent = { ...rest, stages: rest.stages.map((s: { id: string }) => (s.id === 's-time' ? { ...s, availability: { ...survey, linkTtlDays: 7 } } : s)) }
    // The old link variable would render empty, so saving asks to remove it first.
    const blocked = await call(`/api/events/${eventId}`, { method: 'PUT', body: sent, cookie: adminCk })
    expect(blocked.status).toBe(400)
    expect(blocked.error).toContain('{{availabilityLink}}')
    const cleaned = {
      ...sent,
      transitions: sent.transitions.map((t: { id: string; actions: { body: string }[] }) =>
        t.id === 't-time' ? { ...t, actions: t.actions.map((a) => ({ ...a, body: '請等候通知' })) } : t),
    }
    const saved = await call(`/api/events/${eventId}`, { method: 'PUT', body: cleaned, cookie: adminCk })
    expect(saved.status).toBe(200)
    expect(saved.data.stages.at(-1)).not.toHaveProperty('availability')

    await apply(eventId, answers('王小明', 'ming@x.com', { slots: ['2027-01-18T19:00'] }))
    const ming = await idOf(eventId, 'ming@x.com')
    const moved = await call(`/api/candidates/${ming}/move`, { method: 'POST', body: { toStageId: 's-time' }, cookie: adminCk })
    expect(moved.status).toBe(200)
    expect(moved.data.emails[0].body).toBe('請等候通知')
    expect((await call(`/api/candidates/${ming}`, { cookie: adminCk })).status).toBe(200)
    const stats = await call(`/api/events/${eventId}/availability`, { cookie: adminCk })
    expect(stats.data.map((q: { key: string }) => q.key)).toEqual(['slots', 'second'])
  })

  it('duplicates without the old stage survey', async () => {
    const { adminCk, eventId } = await legacySetup()
    const copy = await call(`/api/events/${eventId}/duplicate`, { method: 'POST', body: { copyMembers: false }, cookie: adminCk })
    expect(copy.status).toBe(201)
    expect(copy.data.stages.at(-1)).toEqual({ id: 's-time', name: '時間調查', criteria: [] })
  })
})

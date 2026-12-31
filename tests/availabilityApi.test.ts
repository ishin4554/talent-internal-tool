import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import type { AvailabilityConfig, RecruitEvent } from '../shared/types.ts'
import { makeEvent } from './fixtures.ts'
import { createBackground, makeRepo } from './store.ts'

type App = ReturnType<typeof createApp>
let app: App
let repo: Repo
let mailer: MemoryMailer
let bg: ReturnType<typeof createBackground>
let clock = Date.parse('2027-01-10T00:00:00.000Z')
const now = () => new Date(clock).toISOString()

const survey: AvailabilityConfig = { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30, linkTtlDays: 7 }
const base = makeEvent()
const { id: _id, createdAt: _c, ...eventInput } = makeEvent({
  stages: [...base.stages, { id: 's-time', name: '時間調查', criteria: [], availability: survey }],
  transitions: [
    ...base.transitions,
    {
      id: 't-time', from: 's-applied', to: 's-time',
      actions: [{ type: 'email', recipient: 'candidate', subject: '{{event}}｜面試時間調查', body: '請在 {{availabilityDeadline}} 前填寫：{{availabilityLink}}' }],
    },
    { id: 't-time-iv', from: 's-time', to: 's-interview', actions: [] },
  ],
} satisfies Partial<RecruitEvent>)

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) {
  const res = await app.request(path, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = (await res.json()) as { success: boolean; data?: any; error?: string }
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

async function apply(eventId: string, name: string, email: string) {
  await call(`/api/public/events/${eventId}/apply`, { method: 'POST', body: { answers: { name, email, track: 'PM', agree: true } } })
  return (await repo.listCandidates(eventId)).find((c) => c.email === email)!.id
}

const tokenOf = (text: string) => text.match(/\/availability\/([\w-]+)/)?.[1] ?? ''

beforeEach(async () => {
  clock = Date.parse('2027-01-10T00:00:00.000Z')
  repo = makeRepo(now)
  await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  mailer = createMemoryMailer()
  bg = createBackground()
  app = createApp(repo, { mailer, background: bg.run })
})

async function setup() {
  const adminCk = await login('admin@m.org')
  const ev = await call('/api/events', { method: 'POST', body: eventInput, cookie: adminCk })
  expect(ev.status).toBe(201)
  const eventId = ev.data.id as string
  const opUser = await call('/api/admin/users', { method: 'POST', body: { email: 'op@m.org', name: 'Op' }, cookie: adminCk })
  const scUser = await call('/api/admin/users', { method: 'POST', body: { email: 'sc@m.org', name: 'Sc' }, cookie: adminCk })
  await call(`/api/admin/users/${opUser.data.id}/permissions`, { method: 'PUT', body: { eventId, role: 'operator' }, cookie: adminCk })
  await call(`/api/admin/users/${scUser.data.id}/permissions`, { method: 'PUT', body: { eventId, role: 'scorer' }, cookie: adminCk })
  const ming = await apply(eventId, '王小明', 'ming@x.com')
  const hua = await apply(eventId, '李小華', 'hua@x.com')
  const opCk = await login('op@m.org')
  const scCk = await login('sc@m.org')
  const invite = async (candidateId: string) => {
    const moved = await call(`/api/candidates/${candidateId}/move`, { method: 'POST', body: { toStageId: 's-time' }, cookie: opCk })
    expect(moved.status).toBe(200)
    return { mail: moved.data.emails[0], token: tokenOf(moved.data.emails[0].body) }
  }
  return { eventId, ming, hua, adminCk, opCk, scCk, invite }
}

describe('moving into a time survey stage', () => {
  it('queues the email with a private link and the deadline', async () => {
    const { invite } = await setup()
    const { mail, token } = await invite((await repo.listCandidates((await repo.listEvents())[0].id))[0].id)
    expect(token).toMatch(/^[\w-]{40,}$/)
    expect(mail.body).toContain(`http://localhost/availability/${token}`)
    expect(mail.body).toContain('1/17（日）23:59')
    expect(mail.status).toBe('pending')
  })

  it('links to the host the operator is using behind a proxy (dev server, Vercel)', async () => {
    const { ming, opCk } = await setup()
    const moved = await call(`/api/candidates/${ming}/move`, {
      method: 'POST', body: { toStageId: 's-time' }, cookie: opCk,
      headers: { 'x-forwarded-host': 'localhost:5173', 'x-forwarded-proto': 'http' },
    })
    expect(moved.data.emails[0].body).toMatch(/http:\/\/localhost:5173\/availability\/[\w-]+/)
  })

  it('uses APP_URL for the link when set', async () => {
    process.env.APP_URL = 'https://recruit.example.org/'
    try {
      const { ming, invite } = await setup()
      const { mail } = await invite(ming)
      expect(mail.body).toMatch(/https:\/\/recruit\.example\.org\/availability\/[\w-]+/)
    } finally {
      delete process.env.APP_URL
    }
  })
})

describe('public availability link', () => {
  it('shows the survey and saves only the link owner’s picks', async () => {
    const { ming, hua, invite } = await setup()
    const a = await invite(ming)
    const b = await invite(hua)
    const view = await call(`/api/public/availability/${a.token}`)
    expect(view.status).toBe(200)
    expect(view.data).toMatchObject({ name: '王小明', stage: '時間調查', survey, slots: [], expiresAt: '2027-01-17T16:00:00.000Z' })
    expect(view.data).not.toHaveProperty('email')

    const saved = await call(`/api/public/availability/${a.token}`, { method: 'PUT', body: { slots: ['2027-01-18T19:30', '2027-01-18T19:00'] } })
    expect(saved.status).toBe(200)
    expect(saved.data.slots).toEqual(['2027-01-18T19:00', '2027-01-18T19:30'])
    expect((await call(`/api/public/availability/${b.token}`)).data.slots).toEqual([])

    // Can change before it expires
    await call(`/api/public/availability/${a.token}`, { method: 'PUT', body: { slots: ['2027-01-19T20:00'] } })
    expect((await call(`/api/public/availability/${a.token}`)).data.slots).toEqual(['2027-01-19T20:00'])
  })

  it('rejects slots outside the survey', async () => {
    const { ming, invite } = await setup()
    const { token } = await invite(ming)
    const res = await call(`/api/public/availability/${token}`, { method: 'PUT', body: { slots: ['2027-01-18T08:00'] } })
    expect(res.status).toBe(400)
  })

  it('404s unknown links', async () => {
    await setup()
    expect((await call('/api/public/availability/not-a-real-token')).status).toBe(404)
    expect((await call('/api/public/availability/not-a-real-token', { method: 'PUT', body: { slots: [] } })).status).toBe(404)
  })

  it('stops working after it expires', async () => {
    const { ming, invite } = await setup()
    const { token } = await invite(ming)
    clock = Date.parse('2027-01-17T16:00:00.000Z')
    const view = await call(`/api/public/availability/${token}`)
    expect(view.status).toBe(410)
    expect(view.error).toContain('過期')
    expect((await call(`/api/public/availability/${token}`, { method: 'PUT', body: { slots: [] } })).status).toBe(410)
  })

  it('closes once the candidate leaves the stage', async () => {
    const { ming, opCk, invite } = await setup()
    const { token } = await invite(ming)
    await call(`/api/candidates/${ming}/move`, { method: 'POST', body: { toStageId: 's-interview' }, cookie: opCk })
    const res = await call(`/api/public/availability/${token}`, { method: 'PUT', body: { slots: [] } })
    expect(res.status).toBe(410)
    expect(res.error).toContain('結束')
  })
})

describe('resending a link', () => {
  it('issues a new link (old one dies), keeps picks and queues an email for review', async () => {
    const { ming, opCk, invite } = await setup()
    const first = await invite(ming)
    await call(`/api/public/availability/${first.token}`, { method: 'PUT', body: { slots: ['2027-01-18T19:00'] } })
    clock = Date.parse('2027-01-16T00:00:00.000Z')
    const res = await call(`/api/candidates/${ming}/availability/resend`, { method: 'POST', cookie: opCk })
    expect(res.status).toBe(200)
    expect(res.data.email.status).toBe('pending')
    expect(res.data.email.to).toBe('ming@x.com')
    const token = tokenOf(res.data.email.body)
    expect(token).not.toBe(first.token)
    expect((await call(`/api/public/availability/${first.token}`)).status).toBe(404)
    const view = await call(`/api/public/availability/${token}`)
    expect(view.data.slots).toEqual(['2027-01-18T19:00'])
    // 7 days from 1/16 would be 1/23, but the survey ends 1/22
    expect(view.data.expiresAt).toBe('2027-01-22T16:00:00.000Z')
  })

  it('creates the first link for someone already in the stage, and refuses outside a survey stage', async () => {
    const { ming, hua, opCk } = await setup()
    // Put the candidate in the stage without the transition (e.g. the stage became a survey later).
    const cand = (await repo.findCandidate(ming))!
    await repo.saveCandidate({ ...cand, stageId: 's-time' })
    expect((await call(`/api/candidates/${ming}/availability/resend`, { method: 'POST', cookie: opCk })).status).toBe(200)
    expect((await call(`/api/candidates/${hua}/availability/resend`, { method: 'POST', cookie: opCk })).status).toBe(400)
  })

  it('is operator only', async () => {
    const { ming, scCk, invite } = await setup()
    await invite(ming)
    expect((await call(`/api/candidates/${ming}/availability/resend`, { method: 'POST', cookie: scCk })).status).toBe(403)
  })
})

describe('operator statistics', () => {
  it('counts per slot, lists answers and who has not answered', async () => {
    const { eventId, ming, hua, opCk, invite } = await setup()
    const a = await invite(ming)
    await invite(hua)
    await call(`/api/public/availability/${a.token}`, { method: 'PUT', body: { slots: ['2027-01-18T19:00', '2027-01-18T19:30'] } })
    const res = await call(`/api/events/${eventId}/availability`, { cookie: opCk })
    expect(res.status).toBe(200)
    const [stage] = res.data
    expect(stage).toMatchObject({ stageId: 's-time', name: '時間調查', survey })
    expect(stage.summary.slots.find((s: { id: string }) => s.id === '2027-01-18T19:00').candidateIds).toEqual([ming])
    expect(stage.summary.respondents.map((r: { name: string }) => r.name)).toEqual(['王小明'])
    expect(stage.summary.notSubmitted).toEqual([{ candidateId: hua, name: '李小華', reason: 'pending', expiresAt: '2027-01-17T16:00:00.000Z' }])
  })

  it('is hidden from scorers', async () => {
    const { eventId, scCk } = await setup()
    expect((await call(`/api/events/${eventId}/availability`, { cookie: scCk })).status).toBe(403)
  })
})

describe('candidate detail', () => {
  it('shows the answer to everyone who can view, and the link only to operators', async () => {
    const { ming, opCk, scCk, invite } = await setup()
    const { token } = await invite(ming)
    await call(`/api/public/availability/${token}`, { method: 'PUT', body: { slots: ['2027-01-20T21:30'] } })
    const asOp = await call(`/api/candidates/${ming}`, { cookie: opCk })
    expect(asOp.data.availability).toEqual([
      expect.objectContaining({ stageId: 's-time', slots: ['2027-01-20T21:30'], state: 'open', link: `http://localhost/availability/${token}` }),
    ])
    const asScorer = await call(`/api/candidates/${ming}`, { cookie: scCk })
    expect(asScorer.data.availability[0].slots).toEqual(['2027-01-20T21:30'])
    expect(asScorer.data.availability[0]).not.toHaveProperty('link')
    expect(JSON.stringify(asScorer.data)).not.toContain(token)
  })
})

describe('review fixes', () => {
  async function changeSurvey(eventId: string, patch: Partial<AvailabilityConfig>) {
    const ev = (await repo.findEvent(eventId))!
    await repo.saveEvent({ ...ev, stages: ev.stages.map((s) => (s.availability ? { ...s, availability: { ...s.availability, ...patch } } : s)) })
  }

  it('hides picks that are no longer in the survey, so the applicant can still save', async () => {
    const { eventId, ming, opCk, invite } = await setup()
    const { token } = await invite(ming)
    await call(`/api/public/availability/${token}`, { method: 'PUT', body: { slots: ['2027-01-18T19:00', '2027-01-22T21:30'] } })
    await changeSurvey(eventId, { endDate: '2027-01-21' })
    expect((await call(`/api/public/availability/${token}`)).data.slots).toEqual(['2027-01-18T19:00'])
    // After a resend the dropped pick means the answer is incomplete: ask again
    const res = await call(`/api/candidates/${ming}/availability/resend`, { method: 'POST', cookie: opCk })
    const view = await call(`/api/public/availability/${tokenOf(res.data.email.body)}`)
    expect(view.data).toMatchObject({ slots: ['2027-01-18T19:00'], submittedAt: null })
  })

  it('cancels pending emails that still carry the replaced link', async () => {
    const { ming, opCk, invite } = await setup()
    const first = await invite(ming)
    const res = await call(`/api/candidates/${ming}/availability/resend`, { method: 'POST', cookie: opCk })
    expect((await repo.findEmail(first.mail.id))?.status).toBe('cancelled')
    expect((await repo.findEmail(res.data.email.id))?.status).toBe('pending')
  })

  it('never puts the private link in emails to custom recipients', async () => {
    const withCc = {
      ...eventInput,
      transitions: eventInput.transitions.map((t) =>
        t.id === 't-time'
          ? { ...t, actions: [...t.actions, { type: 'email' as const, recipient: 'custom' as const, customTo: 'hr@m.org', subject: 'x', body: 'link={{availabilityLink}}' }] }
          : t,
      ),
    }
    const { eventId, ming, adminCk, opCk } = await setup()
    expect((await call(`/api/events/${eventId}`, { method: 'PUT', body: withCc, cookie: adminCk })).status).toBe(200)
    const moved = await call(`/api/candidates/${ming}/move`, { method: 'POST', body: { toStageId: 's-time' }, cookie: opCk })
    const hr = moved.data.emails.find((m: { to: string }) => m.to === 'hr@m.org')
    expect(hr.body).toBe('link=')
  })

  it('caps the link at the end of the survey’s last day', async () => {
    const { eventId, ming, invite } = await setup()
    await changeSurvey(eventId, { linkTtlDays: 60 })
    const { token } = await invite(ming)
    expect((await call(`/api/public/availability/${token}`)).data.expiresAt).toBe('2027-01-22T16:00:00.000Z')
  })
})

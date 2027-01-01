import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import { ROLE_FIELD_KEY } from '../shared/roles.ts'
import type { FormField } from '../shared/types.ts'
import { makeEvent } from './fixtures.ts'
import { createBackground, makeRepo } from './store.ts'

let app: ReturnType<typeof createApp>
let repo: Repo
let mailer: MemoryMailer
let bg: ReturnType<typeof createBackground>

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const res = await app.request(path, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.cookie ? { cookie: init.cookie } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = (await res.json()) as { success: boolean; data?: any; error?: string }
  return { status: res.status, ...json }
}

async function login(email: string) {
  const req = await app.request('/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) })
  await bg.flush()
  const challenge = (req.headers.get('set-cookie') ?? '').split(';')[0]
  const res = await app.request('/api/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: challenge },
    body: JSON.stringify({ email, code: mailer.lastCodeFor(email) }),
  })
  return (res.headers.get('set-cookie') ?? '').match(/sid=[^;]+/)?.[0] ?? ''
}

const when: FormField = {
  key: 'when', label: '可面試時段', type: 'availability', required: true,
  availability: { startDate: '2027-01-18', endDate: '2027-01-19', dayStart: '19:00', dayEnd: '20:30', slotMinutes: 30 },
}
const { id: _id, createdAt: _c, ...plainInput } = makeEvent()

beforeEach(async () => {
  repo = makeRepo()
  await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  mailer = createMemoryMailer()
  bg = createBackground()
  app = createApp(repo, { mailer, background: bg.run })
})

async function setup() {
  const adminCk = await login('admin@m.org')
  const mk = async (email: string, name: string) => (await call('/api/admin/users', { method: 'POST', body: { email, name }, cookie: adminCk })).data.id as string
  const pmId = await mk('pm@m.org', '小 P')
  const pm2Id = await mk('pm2@m.org', '小 Q')
  const engId = await mk('eng@m.org', '小 E')
  await mk('out@m.org', 'Out')
  const roles = [
    { id: 'r-pm', name: 'PM 引水人', interviewerIds: [pmId, pm2Id] },
    { id: 'r-eng', name: '工程引水人', interviewerIds: [engId] },
  ]
  const created = await call('/api/events', { method: 'POST', cookie: adminCk, body: { ...plainInput, formFields: [...plainInput.formFields, when], roles } })
  expect(created.error).toBeUndefined()
  const eventId = created.data.id as string
  const apply = async (name: string, role: string, mail: string) => {
    const res = await call(`/api/public/events/${eventId}/apply`, {
      method: 'POST',
      body: { answers: { name, email: `${mail}@x.com`, track: 'PM', agree: true, [ROLE_FIELD_KEY]: role, when: ['2027-01-18T19:00'] } },
    })
    expect(res.error ?? res.status).toBe(201)
  }
  await apply("甲", "PM 引水人", "a")
  await apply("乙", "PM 引水人", "b")
  await apply("丙", "工程引水人", "c")
  const list = (await call(`/api/events/${eventId}/candidates`, { cookie: adminCk })).data as { id: string; name: string }[]
  const idOf = (n: string) => list.find((c) => c.name === n)!.id
  return { eventId, adminCk, idOf, ids: { pmId, pm2Id, engId }, pmCk: await login('pm@m.org'), engCk: await login('eng@m.org'), outCk: await login('out@m.org') }
}

describe('GET /api/events/:id/review', () => {
  it('gives an interviewer only their own role, with who has not scored yet', async () => {
    const { eventId, adminCk, pmCk, idOf, ids } = await setup()
    await call(`/api/candidates/${idOf('甲')}/move`, { method: 'POST', cookie: adminCk, body: { toStageId: 's-interview' } })
    await call(`/api/candidates/${idOf('甲')}/scores`, { method: 'PUT', cookie: pmCk, body: { stageId: 's-interview', values: { 'c-comm': 5, 'c-exp': 3 }, comment: '很清楚' } })
    const res = await call(`/api/events/${eventId}/review`, { cookie: pmCk })
    expect(res.status).toBe(200)
    expect(res.data.groups.map((g: any) => g.role.name)).toEqual(['PM 引水人'])
    const rows = res.data.groups[0].rows
    expect(rows.map((r: any) => r.name).sort()).toEqual(['乙', '甲'])
    const jia = rows.find((r: any) => r.name === '甲')
    expect(jia).toMatchObject({ percent: 80, count: 1, scoredByMe: true })
    expect(jia.missing).toEqual([{ id: ids.pm2Id, name: '小 Q' }])
  })

  it('never hands a scorer applicants of another role', async () => {
    const { eventId, engCk, idOf } = await setup()
    const res = await call(`/api/events/${eventId}/review`, { cookie: engCk })
    expect(res.data.groups.flatMap((g: any) => g.rows.map((r: any) => r.name))).toEqual(['丙'])
    expect((await call(`/api/candidates/${idOf('甲')}`, { cookie: engCk })).status).toBe(404)
    const list = (await call(`/api/events/${eventId}/candidates`, { cookie: engCk })).data
    expect(list.map((c: any) => c.name)).toEqual(['丙'])
  })

  it('is 404 for someone without access to the event', async () => {
    const { eventId, outCk } = await setup()
    expect((await call(`/api/events/${eventId}/review`, { cookie: outCk })).status).toBe(404)
  })

  it('an operator who interviews no role gets an empty page', async () => {
    const { eventId, adminCk } = await setup()
    expect((await call(`/api/events/${eventId}/review`, { cookie: adminCk })).data.groups).toEqual([])
  })

  it('scorers still cannot move applicants', async () => {
    const { pmCk, idOf } = await setup()
    expect((await call(`/api/candidates/${idOf('甲')}/move`, { method: 'POST', cookie: pmCk, body: { toStageId: 's-reject' } })).status).toBe(403)
  })

  it('times an interviewer saves show up on the operator interview plan', async () => {
    const { eventId, adminCk, pmCk, ids } = await setup()
    const saved = await call(`/api/events/${eventId}/roles/r-pm/my-slots`, { method: 'PUT', cookie: pmCk, body: { slots: ['2027-01-18T19:00', '2027-01-18T19:30'] } })
    expect(saved.status).toBe(200)
    const plan = (await call(`/api/events/${eventId}/interviews`, { cookie: adminCk })).data
    const pm = plan.roles.find((r: any) => r.role.id === 'r-pm')
    expect(pm.interviewers.find((i: any) => i.id === ids.pmId).filled).toBe(true)
    expect(pm.tally.find((s: any) => s.id === '2027-01-18T19:00').interviewerIds).toEqual([ids.pmId])
    expect(pm.suggestion).toBe('2027-01-18T19:00')
  })

  it('events without roles: a scorer sees every applicant in one group', async () => {
    const adminCk = await login('admin@m.org')
    const sc = (await call('/api/admin/users', { method: 'POST', body: { email: 'sc@m.org', name: 'Sc' }, cookie: adminCk })).data.id
    const eventId = (await call('/api/events', { method: 'POST', cookie: adminCk, body: plainInput })).data.id
    await call(`/api/admin/users/${sc}/permissions`, { method: 'PUT', body: { eventId, role: 'scorer' }, cookie: adminCk })
    await call(`/api/public/events/${eventId}/apply`, { method: 'POST', body: { answers: { name: '戊', email: 'w@x.com', track: 'PM', agree: true } } })
    const res = await call(`/api/events/${eventId}/review`, { cookie: await login('sc@m.org') })
    expect(res.data.groups).toHaveLength(1)
    expect(res.data.groups[0]).toMatchObject({ role: null, interviewers: [{ id: sc, name: 'Sc' }] })
    expect(res.data.groups[0].rows.map((r: any) => r.name)).toEqual(['戊'])
  })
})

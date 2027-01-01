import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import { ROLE_FIELD_KEY } from '../shared/roles.ts'
import type { EmailAction, FormField } from '../shared/types.ts'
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
const toCandidate: EmailAction = { type: 'email', recipient: 'candidate', subject: '{{role}} 面試通知', body: '{{name}}，面試時間：{{interviewTime}}' }
const toInterviewers: EmailAction = { type: 'email', recipient: 'interviewers', subject: '{{role}} 面試 {{interviewTime}}', body: '候選人：{{candidates}}' }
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
  const opId = await mk('op@m.org', 'Op')
  const pmId = await mk('pm@m.org', '小 P')
  const engId = await mk('eng@m.org', '小 E')
  const outId = await mk('out@m.org', 'Out')
  const created = await call('/api/events', {
    method: 'POST',
    cookie: adminCk,
    body: {
      ...plainInput,
      formFields: [...plainInput.formFields, when],
    },
  })
  expect(created.error).toBeUndefined()
  const eventId = created.data.id as string
  await call(`/api/admin/users/${opId}/permissions`, { method: 'PUT', body: { eventId, role: 'operator' }, cookie: adminCk })
  await call(`/api/admin/users/${pmId}/permissions`, { method: 'PUT', body: { eventId, role: 'scorer' }, cookie: adminCk })
  const opCk = await login('op@m.org')
  const current = (await call(`/api/events/${eventId}`, { cookie: opCk })).data
  const { id: _i, createdAt: _cr, role: _r, candidateCount: _n, ...loaded } = current
  const input = { ...loaded, transitions: plainInput.transitions.map((t) => (t.id === 't1' ? { ...t, actions: [toCandidate, toInterviewers] } : t)) }
  const roles = [
    { id: 'r-pm', name: 'PM 引水人', interviewerIds: [pmId] },
    { id: 'r-eng', name: '工程引水人', interviewerIds: [engId] },
  ]
  const saved = await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: { ...input, roles } })
  expect(saved.status).toBe(200)
  const apply = (name: string, role: string, slots: string[]) =>
    call(`/api/public/events/${eventId}/apply`, {
      method: 'POST',
      body: { answers: { name, email: `${name}@x.com`, track: 'PM', agree: true, [ROLE_FIELD_KEY]: role, when: slots } },
    })
  return { eventId, adminCk, opCk, ids: { opId, pmId, engId, outId }, apply, saved: saved.data, input: { ...input, roles }, pmCk: await login('pm@m.org'), engCk: await login('eng@m.org'), outCk: await login('out@m.org') }
}

describe('roles in event config', () => {
  it('adds the required role question to the form and exposes it on the public form', async () => {
    const { eventId, saved } = await setup()
    expect(saved.formFields.find((f: FormField) => f.key === ROLE_FIELD_KEY)).toMatchObject({ type: 'radio', required: true, system: true, options: ['PM 引水人', '工程引水人'] })
    const pub = await call(`/api/public/events/${eventId}`)
    expect(pub.data.formFields.some((f: FormField) => f.key === ROLE_FIELD_KEY)).toBe(true)
  })

  it('gives an interviewer without any permission the scorer role, and never changes an existing one', async () => {
    const { eventId, adminCk, ids } = await setup()
    const users = (await call('/api/admin/users', { cookie: adminCk })).data
    const perm = (id: string) => users.find((u: any) => u.id === id).permissions.find((p: any) => p.eventId === eventId)?.role
    expect(perm(ids.engId)).toBe('scorer')
    expect(perm(ids.opId)).toBe('operator')
    expect(perm(ids.outId)).toBeUndefined()
  })

  it('keeps an operator appointed as interviewer an operator', async () => {
    const { eventId, opCk, adminCk, ids, input } = await setup()
    const roles = [{ ...input.roles[0], interviewerIds: [ids.pmId, ids.opId] }, input.roles[1]]
    expect((await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: { ...input, roles } })).status).toBe(200)
    const users = (await call('/api/admin/users', { cookie: adminCk })).data
    expect(users.find((u: any) => u.id === ids.opId).permissions[0].role).toBe('operator')
  })

  it('auto-granted interviewers still cannot change the event config', async () => {
    const { eventId, engCk, input } = await setup()
    expect((await call(`/api/events/${eventId}`, { method: 'PUT', cookie: engCk, body: input })).status).toBe(403)
    expect((await call(`/api/events/${eventId}/staff`, { cookie: engCk })).status).toBe(403)
  })

  it('rejects unknown interviewers', async () => {
    const { eventId, opCk, input } = await setup()
    const roles = [{ ...input.roles[0], interviewerIds: ['ghost'] }]
    const res = await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: { ...input, roles } })
    expect(res.status).toBe(400)
  })

  it('lists staff to pick interviewers from (operators only)', async () => {
    const { eventId, opCk } = await setup()
    const staff = await call(`/api/events/${eventId}/staff`, { cookie: opCk })
    expect(staff.data.map((u: any) => u.email)).toContain('out@m.org')
    expect(Object.keys(staff.data[0]).sort()).toEqual(['email', 'id', 'name', 'revoked', 'role'])
  })

  it('cannot delete a role someone applied for', async () => {
    const { eventId, opCk, input, apply } = await setup()
    await apply('a', '工程引水人', ['2027-01-18T19:00'])
    const res = await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: { ...input, roles: [input.roles[0]] } })
    expect(res.status).toBe(400)
    expect(res.error).toContain('工程引水人')
  })

  it('cannot remove every role once people applied by role', async () => {
    const { eventId, opCk, input, apply } = await setup()
    await apply('a', 'PM 引水人', ['2027-01-18T19:00'])
    const transitions = input.transitions.map((t: any) => ({ ...t, actions: t.actions.filter((a: any) => a.recipient !== 'interviewers') }))
    const res = await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: { ...input, transitions, roles: [] } })
    expect(res.status).toBe(400)
    expect(res.error).toContain('不能把角色全部刪除')
  })

  it('only an admin can remove every role while the event has scorers', async () => {
    const { eventId, opCk, adminCk, input } = await setup()
    const transitions = input.transitions.map((t: any) => ({ ...t, actions: t.actions.filter((a: any) => a.recipient !== 'interviewers') }))
    const body = { ...input, transitions, roles: [] }
    expect((await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body })).status).toBe(403)
    expect((await call(`/api/events/${eventId}`, { method: 'PUT', cookie: adminCk, body })).status).toBe(200)
  })

  it('stores the picked role on the application and requires one', async () => {
    const { eventId, opCk, apply } = await setup()
    expect((await apply('a', '', ['2027-01-18T19:00'])).status).toBe(400)
    expect((await apply('b', '不存在', ['2027-01-18T19:00'])).status).toBe(400)
    expect((await apply('c', 'PM 引水人', ['2027-01-18T19:00'])).status).toBe(201)
    const list = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    expect(list.map((c: any) => c.roleId)).toEqual(['r-pm'])
  })
})

describe('scorer visibility', () => {
  it('scorers only see, open and score applicants of their own roles', async () => {
    const { eventId, pmCk, engCk, apply, opCk } = await setup()
    await apply('pm1', 'PM 引水人', ['2027-01-18T19:00'])
    await apply('eng1', '工程引水人', ['2027-01-18T19:00'])
    const all = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    expect(all).toHaveLength(2)
    const pmList = (await call(`/api/events/${eventId}/candidates`, { cookie: pmCk })).data
    expect(pmList.map((c: any) => c.name)).toEqual(['pm1'])
    const eng1 = all.find((c: any) => c.name === 'eng1')
    expect((await call(`/api/candidates/${eng1.id}`, { cookie: pmCk })).status).toBe(404)
    expect((await call(`/api/candidates/${eng1.id}`, { cookie: engCk })).status).toBe(200)
    await call(`/api/candidates/${eng1.id}/move`, { method: 'POST', cookie: opCk, body: { toStageId: 's-interview' } })
    const score = { stageId: 's-interview', values: { 'c-comm': 3, 'c-exp': 4 }, comment: '' }
    expect((await call(`/api/candidates/${eng1.id}/scores`, { method: 'PUT', cookie: pmCk, body: score })).status).toBe(404)
    expect((await call(`/api/candidates/${eng1.id}/scores`, { method: 'PUT', cookie: engCk, body: score })).status).toBe(200)
  })
})

describe('interview scheduling', () => {
  it('summarises each role from its applicants and lets interviewers fill their slots once per role', async () => {
    const { eventId, pmCk, engCk, opCk, apply } = await setup()
    await apply('a', 'PM 引水人', ['2027-01-18T19:00', '2027-01-18T19:30'])
    await apply('b', 'PM 引水人', ['2027-01-18T19:30'])
    await apply('c', '工程引水人', ['2027-01-19T20:00'])
    const mine = await call(`/api/events/${eventId}/interviews`, { cookie: pmCk })
    expect(mine.data.roles.map((r: any) => r.role.id)).toEqual(['r-pm'])
    const pm = mine.data.roles[0]
    expect(pm.tally.filter((s: any) => s.candidateIds.length > 0).map((s: any) => [s.id, s.candidateIds.length])).toEqual([
      ['2027-01-18T19:00', 1], ['2027-01-18T19:30', 2],
    ])
    expect(pm.mySlots).toEqual([])
    expect(pm.suggestion).toBeNull()

    const put = await call(`/api/events/${eventId}/roles/r-pm/my-slots`, { method: 'PUT', cookie: pmCk, body: { slots: ['2027-01-18T19:00', '2027-01-18T19:30'] } })
    expect(put.status).toBe(200)
    expect((await call(`/api/events/${eventId}/roles/r-pm/my-slots`, { method: 'PUT', cookie: engCk, body: { slots: [] } })).status).toBe(403)
    expect((await call(`/api/events/${eventId}/roles/r-pm/my-slots`, { method: 'PUT', cookie: pmCk, body: { slots: ['2030-01-01T00:00'] } })).status).toBe(400)

    const op = await call(`/api/events/${eventId}/interviews`, { cookie: opCk })
    expect(op.data.roles.map((r: any) => r.role.id)).toEqual(['r-pm', 'r-eng'])
    const pmOp = op.data.roles[0]
    expect(pmOp.suggestion).toBe('2027-01-18T19:30')
    expect(pmOp.interviewers).toEqual([{ id: expect.any(String), name: '小 P', filled: true }])
    expect(op.data.roles[1].interviewers[0].filled).toBe(false)
  })

  it('operators confirm a time (any slot), see who cannot make it and give them an individual time', async () => {
    const { eventId, pmCk, opCk, apply } = await setup()
    await apply('a', 'PM 引水人', ['2027-01-18T19:30'])
    await apply('b', 'PM 引水人', ['2027-01-19T20:00'])
    const confirm = (time: string | null, ck = opCk) => call(`/api/events/${eventId}/roles/r-pm/schedule`, { method: 'PUT', cookie: ck, body: { time } })
    expect((await confirm('2027-01-18T19:30', pmCk)).status).toBe(403)
    expect((await confirm('1999-01-01T00:00')).status).toBe(400)
    expect((await confirm('2027-01-18T19:30')).status).toBe(200)
    let pm = (await call(`/api/events/${eventId}/interviews`, { cookie: opCk })).data.roles[0]
    expect(pm.schedule.time).toBe('2027-01-18T19:30')
    expect(pm.unavailable.map((c: any) => c.name)).toEqual(['b'])
    const b = pm.unavailable[0]
    const individual = (candidateId: string, time: string | null) =>
      call(`/api/events/${eventId}/roles/r-pm/individual/${candidateId}`, { method: 'PUT', cookie: opCk, body: { time } })
    expect((await individual(b.id, '2027-01-19T20:00')).status).toBe(200)
    pm = (await call(`/api/events/${eventId}/interviews`, { cookie: opCk })).data.roles[0]
    expect(pm.schedule.individual).toEqual({ [b.id]: '2027-01-19T20:00' })
    expect(pm.unavailable.map((c: any) => [c.name, c.individual])).toEqual([['b', '2027-01-19T20:00']])
    const eng = (await call(`/api/events/${eventId}/roles/r-eng/individual/${b.id}`, { method: 'PUT', cookie: opCk, body: { time: null } }))
    expect(eng.status).toBe(404)
  })

  it('transition emails carry the interview time and interviewers get one email per role and time', async () => {
    const { eventId, opCk, apply } = await setup()
    await apply('a', 'PM 引水人', ['2027-01-18T19:30'])
    await apply('b', 'PM 引水人', ['2027-01-18T19:30'])
    await apply('c', 'PM 引水人', ['2027-01-19T20:00'])
    await call(`/api/events/${eventId}/roles/r-pm/schedule`, { method: 'PUT', cookie: opCk, body: { time: '2027-01-18T19:30' } })
    const list = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    const id = (n: string) => list.find((c: any) => c.name === n).id
    await call(`/api/events/${eventId}/roles/r-pm/individual/${id('c')}`, { method: 'PUT', cookie: opCk, body: { time: '2027-01-19T20:00' } })
    for (const n of ['a', 'b', 'c']) {
      expect((await call(`/api/candidates/${id(n)}/move`, { method: 'POST', cookie: opCk, body: { toStageId: 's-interview' } })).status).toBe(200)
    }
    const outbox = (await call(`/api/events/${eventId}/outbox`, { cookie: opCk })).data
    const toA = outbox.find((m: any) => m.to === 'a@x.com')
    expect(toA).toMatchObject({ subject: 'PM 引水人 面試通知', body: 'a，面試時間：1/18（一）19:30–20:00', status: 'pending' })
    expect(outbox.find((m: any) => m.to === 'c@x.com').body).toBe('c，面試時間：1/19（二）20:00–20:30')
    const toPm = outbox.filter((m: any) => m.to === 'pm@m.org').map((m: any) => [m.subject, m.body]).sort()
    expect(toPm).toEqual([
      ['PM 引水人 面試 1/18（一）19:30–20:00', '候選人：a、b'],
      ['PM 引水人 面試 1/19（二）20:00–20:30', '候選人：c'],
    ])
  })
})

describe('events without roles', () => {
  it('work as before: no role question, scorers see everyone, interviews list is empty', async () => {
    const adminCk = await login('admin@m.org')
    const ev = (await call('/api/events', { method: 'POST', body: plainInput, cookie: adminCk })).data
    expect(ev.formFields.some((f: FormField) => f.key === ROLE_FIELD_KEY)).toBe(false)
    const sc = (await call('/api/admin/users', { method: 'POST', body: { email: 'sc@m.org', name: 'Sc' }, cookie: adminCk })).data
    await call(`/api/admin/users/${sc.id}/permissions`, { method: 'PUT', body: { eventId: ev.id, role: 'scorer' }, cookie: adminCk })
    await call(`/api/public/events/${ev.id}/apply`, { method: 'POST', body: { answers: { name: 'x', email: 'x@x.com', track: 'PM', agree: true } } })
    const scCk = await login('sc@m.org')
    const list = (await call(`/api/events/${ev.id}/candidates`, { cookie: scCk })).data
    expect(list).toHaveLength(1)
    expect(list[0].roleId).toBeUndefined()
    expect((await call(`/api/events/${ev.id}/interviews`, { cookie: scCk })).data.roles).toEqual([])
  })
})

describe('duplicate', () => {
  it('copies roles; interviewers only when members are copied', async () => {
    const { eventId, adminCk, ids } = await setup()
    const withMembers = (await call(`/api/events/${eventId}/duplicate`, { method: 'POST', cookie: adminCk, body: { copyMembers: true } })).data
    expect(withMembers.roles.map((r: any) => [r.name, r.interviewerIds])).toEqual([['PM 引水人', [ids.pmId]], ['工程引水人', [ids.engId]]])
    const bare = (await call(`/api/events/${eventId}/duplicate`, { method: 'POST', cookie: adminCk, body: { copyMembers: false } })).data
    expect(bare.roles.map((r: any) => [r.name, r.interviewerIds])).toEqual([['PM 引水人', []], ['工程引水人', []]])
    expect(bare.formFields.some((f: FormField) => f.key === ROLE_FIELD_KEY)).toBe(true)
  })
})

describe('revoked interviewers', () => {
  it('revoking access removes the interviewer; a later save does not grant it back and they get no mail', async () => {
    const { eventId, adminCk, opCk, ids, apply } = await setup()
    await call(`/api/admin/users/${ids.engId}/permissions`, { method: 'PUT', body: { eventId, role: null }, cookie: adminCk })
    const ev = (await call(`/api/events/${eventId}`, { cookie: opCk })).data
    expect(ev.roles[1].interviewerIds).toEqual([])
    const { id: _i, createdAt: _c2, role: _r, candidateCount: _n, ...input } = ev
    await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: { ...input, headcount: 9 } })
    const users = (await call('/api/admin/users', { cookie: adminCk })).data
    expect(users.find((u: any) => u.id === ids.engId).permissions).toEqual([])
    await apply('e1', '工程引水人', ['2027-01-19T20:00'])
    const cand = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data[0]
    await call(`/api/candidates/${cand.id}/move`, { method: 'POST', cookie: opCk, body: { toStageId: 's-interview' } })
    const outbox = (await call(`/api/events/${eventId}/outbox`, { cookie: opCk })).data
    expect(outbox.map((m: any) => m.to)).toEqual(['e1@x.com'])
  })

  it('a settings page loaded before the revocation cannot appoint (and re-grant) them; an admin grant lifts that', async () => {
    const { eventId, adminCk, opCk, ids } = await setup()
    const stale = (await call(`/api/events/${eventId}`, { cookie: opCk })).data
    await call(`/api/admin/users/${ids.engId}/permissions`, { method: 'PUT', body: { eventId, role: null }, cookie: adminCk })
    const { id: _i, createdAt: _c2, role: _r, candidateCount: _n, ...input } = stale
    const saved = await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: input })
    expect(saved.data.roles[1].interviewerIds).toEqual([])
    const perms = async () => (await call('/api/admin/users', { cookie: adminCk })).data.find((u: any) => u.id === ids.engId).permissions
    expect(await perms()).toEqual([])
    await call(`/api/admin/users/${ids.engId}/permissions`, { method: 'PUT', body: { eventId, role: 'scorer' }, cookie: adminCk })
    const again = await call(`/api/events/${eventId}`, { method: 'PUT', cookie: opCk, body: input })
    expect(again.data.roles[1].interviewerIds).toEqual([ids.engId])
  })

  it('does not mail an interviewer who lost access by other means', async () => {
    const { eventId, opCk, ids, apply } = await setup()
    await repo.setPermission(ids.pmId, eventId, null)
    await apply('p1', 'PM 引水人', ['2027-01-18T19:00'])
    const cand = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data[0]
    await call(`/api/candidates/${cand.id}/move`, { method: 'POST', cookie: opCk, body: { toStageId: 's-interview' } })
    const outbox = (await call(`/api/events/${eventId}/outbox`, { cookie: opCk })).data
    expect(outbox.map((m: any) => m.to)).toEqual(['p1@x.com'])
  })
})

describe('roles added after people applied', () => {
  it('operators assign a role to unassigned applicants in bulk; they then count for that role', async () => {
    const adminCk = await login('admin@m.org')
    const ev = (await call('/api/events', { method: 'POST', body: { ...plainInput, formFields: [...plainInput.formFields, when] }, cookie: adminCk })).data
    for (const n of ['old1', 'old2', 'old3']) {
      await call(`/api/public/events/${ev.id}/apply`, { method: 'POST', body: { answers: { name: n, email: `${n}@x.com`, track: 'PM', agree: true, when: ['2027-01-18T19:00'] } } })
    }
    const sc = (await call('/api/admin/users', { method: 'POST', body: { email: 'pm@m.org', name: 'PM' }, cookie: adminCk })).data
    const { id: _i, createdAt: _c2, role: _r, candidateCount: _n, ...input } = (await call(`/api/events/${ev.id}`, { cookie: adminCk })).data
    const roles = [{ id: 'r-pm', name: 'PM', interviewerIds: [sc.id] }, { id: 'r-eng', name: 'Eng', interviewerIds: [] }]
    expect((await call(`/api/events/${ev.id}`, { method: 'PUT', cookie: adminCk, body: { ...input, roles } })).status).toBe(200)
    const list = (await call(`/api/events/${ev.id}/candidates`, { cookie: adminCk })).data
    expect(list.every((c: any) => c.roleId === undefined)).toBe(true)
    const scCk = await login('pm@m.org')
    expect((await call(`/api/events/${ev.id}/candidates`, { cookie: scCk })).data).toEqual([])

    const ids = list.filter((c: any) => c.name !== 'old3').map((c: any) => c.id)
    const assign = (body: unknown, cookie = adminCk) => call(`/api/events/${ev.id}/assign-role`, { method: 'POST', cookie, body })
    expect((await assign({ candidateIds: ids, roleId: 'r-pm' }, scCk)).status).toBe(403)
    expect((await assign({ candidateIds: ids, roleId: 'r-gone' })).status).toBe(404)
    const done = await assign({ candidateIds: ids, roleId: 'r-pm' })
    expect(done.status).toBe(200)
    expect(done.data.updated).toBe(2)

    expect((await call(`/api/events/${ev.id}/candidates`, { cookie: scCk })).data.map((c: any) => c.name).sort()).toEqual(['old1', 'old2'])
    const pm = (await call(`/api/events/${ev.id}/interviews`, { cookie: adminCk })).data.roles[0]
    expect(pm.candidates.map((c: any) => c.name).sort()).toEqual(['old1', 'old2'])
    expect(pm.tally.find((s: any) => s.id === '2027-01-18T19:00').candidateIds).toHaveLength(2)
    // A role can be cleared again (back to 未指定)
    expect((await assign({ candidateIds: [ids[0]], roleId: null })).data.updated).toBe(1)
    expect((await call(`/api/events/${ev.id}/candidates`, { cookie: scCk })).data).toHaveLength(1)
  })

  it('rejects assigning roles on an event without roles', async () => {
    const adminCk = await login('admin@m.org')
    const ev = (await call('/api/events', { method: 'POST', body: plainInput, cookie: adminCk })).data
    const res = await call(`/api/events/${ev.id}/assign-role`, { method: 'POST', cookie: adminCk, body: { candidateIds: ['x'], roleId: 'r' } })
    expect(res.status).toBe(404)
  })
})

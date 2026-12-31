import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { createMemoryMailer, type MemoryMailer } from '../server/mailer.ts'
import type { Repo } from '../server/repo.ts'
import { makeEvent } from './fixtures.ts'
import { createBackground, makeRepo } from './store.ts'

type App = ReturnType<typeof createApp>
let app: App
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
  const req = await app.request('/api/auth/request-code', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  expect(req.status).toBe(200)
  await bg.flush()
  const challenge = (req.headers.get('set-cookie') ?? '').split(';')[0]
  const code = mailer.lastCodeFor(email)
  const res = await app.request('/api/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: challenge },
    body: JSON.stringify({ email, code }),
  })
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').match(/sid=[^;]+/)?.[0] ?? ''
}

const { id: _id, createdAt: _c, ...eventInput } = makeEvent()

beforeEach(async () => {
  repo = makeRepo()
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
  await call('/api/admin/users', { method: 'POST', body: { email: 'out@m.org', name: 'Out' }, cookie: adminCk })
  await call(`/api/admin/users/${opUser.data.id}/permissions`, { method: 'PUT', body: { eventId, role: 'operator' }, cookie: adminCk })
  await call(`/api/admin/users/${scUser.data.id}/permissions`, { method: 'PUT', body: { eventId, role: 'scorer' }, cookie: adminCk })
  const apply = await call(`/api/public/events/${eventId}/apply`, {
    method: 'POST',
    body: { answers: { name: '王小明', email: 'ming@x.com', track: 'PM', years: '3', agree: true } },
  })
  expect(apply.status).toBe(201)
  return {
    eventId,
    adminCk,
    opCk: await login('op@m.org'),
    scCk: await login('sc@m.org'),
    outCk: await login('out@m.org'),
  }
}

describe('auth', () => {
  it('rejects unauthenticated access', async () => {
    expect((await call('/api/events')).status).toBe(401)
  })
})

describe('admin', () => {
  it('only admin can manage users', async () => {
    const { opCk } = await setup()
    expect((await call('/api/admin/users', { cookie: opCk })).status).toBe(403)
  })

  it('lists users with their permissions and can revoke', async () => {
    const { adminCk, eventId } = await setup()
    const users = await call('/api/admin/users', { cookie: adminCk })
    const sc = users.data.find((u: any) => u.email === 'sc@m.org')
    expect(sc.permissions).toEqual([{ userId: sc.id, eventId, role: 'scorer' }])
    await call(`/api/admin/users/${sc.id}/permissions`, { method: 'PUT', body: { eventId, role: null }, cookie: adminCk })
    const after = await call('/api/admin/users', { cookie: adminCk })
    expect(after.data.find((u: any) => u.id === sc.id).permissions).toEqual([])
  })
})

describe('events & visibility', () => {
  it('users only see events they have permission on', async () => {
    const { opCk, outCk } = await setup()
    expect((await call('/api/events', { cookie: opCk })).data).toHaveLength(1)
    expect((await call('/api/events', { cookie: outCk })).data).toHaveLength(0)
  })

  it('scorer cannot edit event config, operator can', async () => {
    const { eventId, scCk, opCk } = await setup()
    const body = { ...eventInput, headcount: 8 }
    expect((await call(`/api/events/${eventId}`, { method: 'PUT', body, cookie: scCk })).status).toBe(403)
    const ok = await call(`/api/events/${eventId}`, { method: 'PUT', body, cookie: opCk })
    expect(ok.status).toBe(200)
    expect(ok.data.headcount).toBe(8)
  })

  it('rejects invalid config', async () => {
    const { eventId, opCk } = await setup()
    const r = await call(`/api/events/${eventId}`, { method: 'PUT', body: { ...eventInput, headcount: 0 }, cookie: opCk })
    expect(r.status).toBe(400)
  })
})

describe('public apply', () => {
  it('exposes only open events and validates answers', async () => {
    const { eventId, opCk } = await setup()
    const pub = await call(`/api/public/events/${eventId}`)
    expect(pub.data.formFields).toHaveLength(6)
    expect(pub.data.transitions).toBeUndefined()
    const bad = await call(`/api/public/events/${eventId}/apply`, { method: 'POST', body: { answers: { name: '' } } })
    expect(bad.status).toBe(400)
    await call(`/api/events/${eventId}`, { method: 'PUT', body: { ...eventInput, status: 'closed' }, cookie: opCk })
    expect((await call(`/api/public/events/${eventId}`)).status).toBe(404)
  })
})

describe('new form field types', () => {
  it('saves radio / checkboxes / section fields and stores array answers', async () => {
    const { eventId, opCk } = await setup()
    const formFields = [
      ...eventInput.formFields,
      { key: 'sec', label: '報名表單', type: 'section', required: false, description: '**請**填寫' },
      { key: 'team', label: '組別', type: 'radio', required: true, options: ['活動組', '官網組'], description: '選一個' },
      { key: 'terms', label: '屆數', type: 'checkboxes', required: true, options: ['一', '二'], requireAll: false },
    ]
    const saved = await call(`/api/events/${eventId}`, { method: 'PUT', body: { ...eventInput, formFields }, cookie: opCk })
    expect(saved.status).toBe(200)
    const apply = await call(`/api/public/events/${eventId}/apply`, {
      method: 'POST',
      body: { answers: { name: '林', email: 'lin@x.com', track: 'PM', agree: true, team: '官網組', terms: ['二', '一'] } },
    })
    expect(apply.status).toBe(201)
    const list = await call(`/api/events/${eventId}/candidates`, { cookie: opCk })
    const lin = list.data.find((c: { email: string }) => c.email === 'lin@x.com')
    expect(lin.answers.terms).toEqual(['一', '二'])
    expect(lin.answers.team).toBe('官網組')
  })
})

describe('pipeline', () => {
  it('lists candidates for viewers only', async () => {
    const { eventId, scCk, outCk } = await setup()
    const list = await call(`/api/events/${eventId}/candidates`, { cookie: scCk })
    expect(list.data[0].name).toBe('王小明')
    expect(list.data[0].stageId).toBe('s-applied')
    expect((await call(`/api/events/${eventId}/candidates`, { cookie: outCk })).status).toBe(404)
  })

  it('operator moves candidate, emails land in outbox; scorer cannot move', async () => {
    const { eventId, opCk, scCk } = await setup()
    const [cand] = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    expect((await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-interview' }, cookie: scCk })).status).toBe(403)
    expect((await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-offer' }, cookie: opCk })).status).toBe(400)
    const moved = await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-interview' }, cookie: opCk })
    expect(moved.status).toBe(200)
    expect(moved.data.candidate.stageId).toBe('s-interview')
    const outbox = await call(`/api/events/${eventId}/outbox`, { cookie: opCk })
    expect(outbox.data.map((m: any) => m.to).sort()).toEqual(['hr@m.org', 'lead@m.org', 'ming@x.com'])
  })

  it('scorers score current stage; detail shows scores; invalid score rejected', async () => {
    const { eventId, opCk, scCk, outCk } = await setup()
    const [cand] = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-interview' }, cookie: opCk })
    const body = { stageId: 's-interview', values: { 'c-comm': 4, 'c-exp': 3 }, comment: '不錯' }
    expect((await call(`/api/candidates/${cand.id}/scores`, { method: 'PUT', body, cookie: outCk })).status).toBe(404)
    expect((await call(`/api/candidates/${cand.id}/scores`, { method: 'PUT', body: { ...body, values: { 'c-comm': 9 } }, cookie: scCk })).status).toBe(400)
    expect((await call(`/api/candidates/${cand.id}/scores`, { method: 'PUT', body, cookie: scCk })).status).toBe(200)
    // upsert: same user scoring again replaces
    await call(`/api/candidates/${cand.id}/scores`, { method: 'PUT', body: { ...body, values: { 'c-comm': 5, 'c-exp': 5 } }, cookie: scCk })
    const detail = await call(`/api/candidates/${cand.id}`, { cookie: opCk })
    expect(detail.data.scores).toHaveLength(1)
    expect(detail.data.scores[0].values['c-comm']).toBe(5)
    expect(detail.data.emails).toHaveLength(3)
  })
})

describe('security hardening', () => {
  it('scorers do not receive email bodies or transition email templates', async () => {
    const { eventId, opCk, scCk } = await setup()
    const [cand] = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-interview' }, cookie: opCk })
    expect((await call(`/api/candidates/${cand.id}`, { cookie: scCk })).data.emails).toEqual([])
    const ev = await call(`/api/events/${eventId}`, { cookie: scCk })
    expect(ev.data.transitions.every((t: any) => t.actions.length === 0)).toBe(true)
    const list = await call('/api/events', { cookie: scCk })
    expect(list.data[0].transitions.every((t: any) => t.actions.length === 0)).toBe(true)
  })

  it('duplicate application gets the same response and is kept, flagged for operators', async () => {
    const { eventId, opCk } = await setup()
    const dup = await call(`/api/public/events/${eventId}/apply`, {
      method: 'POST',
      body: { answers: { name: '冒名', email: 'ming@x.com', track: 'PM', agree: true } },
    })
    expect(dup.status).toBe(201)
    const list = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    expect(list).toHaveLength(2)
    expect(list.filter((c: any) => c.duplicate)).toHaveLength(1)
  })

  it('expired sessions are rejected', async () => {
    let t = Date.parse('2026-12-01T00:00:00Z')
    repo = makeRepo(() => new Date(t).toISOString())
    await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
    app = createApp(repo, { mailer, background: bg.run })
    const ck = await login('admin@m.org')
    expect((await call('/api/me', { cookie: ck })).status).toBe(200)
    t += 15 * 24 * 3600 * 1000
    expect((await call('/api/me', { cookie: ck })).status).toBe(401)
  })

  it('the old passwordless login endpoint is gone', async () => {
    const res = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@m.org' }) })
    expect(res.status).not.toBe(200)
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('review follow-ups', () => {
  it('/me only lists events the user can access', async () => {
    const { scCk, adminCk } = await setup()
    await call('/api/events', { method: 'POST', body: { ...eventInput, title: '秘密草稿' }, cookie: adminCk })
    const me = await call('/api/me', { cookie: scCk })
    expect(Object.keys(me.data.roles)).toHaveLength(1)
  })

  it('move with expectedStageId mismatch is rejected (concurrent move)', async () => {
    const { eventId, opCk } = await setup()
    const [cand] = (await call(`/api/events/${eventId}/candidates`, { cookie: opCk })).data
    await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-interview', expectedStageId: 's-applied' }, cookie: opCk })
    const stale = await call(`/api/candidates/${cand.id}/move`, { method: 'POST', body: { toStageId: 's-reject', expectedStageId: 's-applied' }, cookie: opCk })
    expect(stale.status).toBe(409)
  })

  it('rejects oversized public payloads', async () => {
    const { eventId } = await setup()
    const big = await call(`/api/public/events/${eventId}/apply`, { method: 'POST', body: { answers: { name: 'x'.repeat(300_000) } } })
    expect(big.status).toBe(413)
  })
})

describe('duplicate event', () => {
  it('admin copies the config without candidates; the copy is a draft members can operate', async () => {
    const { eventId, adminCk, opCk } = await setup()
    const res = await call(`/api/events/${eventId}/duplicate`, { method: 'POST', body: { copyMembers: true }, cookie: adminCk })
    expect(res.status).toBe(201)
    expect(res.data.id).not.toBe(eventId)
    expect(res.data.status).toBe('draft')
    expect(res.data.formFields).toEqual(eventInput.formFields)
    expect(res.data.transitions).toEqual(eventInput.transitions)
    const list = await call(`/api/events/${res.data.id}/candidates`, { cookie: opCk })
    expect(list.data).toEqual([])
    expect((await call(`/api/events/${res.data.id}`, { cookie: opCk })).data.role).toBe('operator')
  })

  it('copyMembers=false leaves the scorer out of the copy', async () => {
    const { eventId, adminCk, scCk } = await setup()
    const res = await call(`/api/events/${eventId}/duplicate`, { method: 'POST', body: { copyMembers: false }, cookie: adminCk })
    expect(res.status).toBe(201)
    expect((await call(`/api/events/${res.data.id}`, { cookie: scCk })).status).toBe(404)
  })

  it('only admins can duplicate: operator, scorer and outsider get 403; unknown event 404; bad body 400', async () => {
    const { eventId, opCk, scCk, outCk, adminCk } = await setup()
    const path = `/api/events/${eventId}/duplicate`
    for (const cookie of [opCk, scCk, outCk]) {
      expect((await call(path, { method: 'POST', body: { copyMembers: true }, cookie })).status).toBe(403)
    }
    expect((await call('/api/events/nope/duplicate', { method: 'POST', body: { copyMembers: true }, cookie: adminCk })).status).toBe(404)
    expect((await call(path, { method: 'POST', body: { copyMembers: 'yes' }, cookie: adminCk })).status).toBe(400)
    expect((await call('/api/events', { cookie: adminCk })).data).toHaveLength(1)
  })

  it('applying to the copy never shows up in the source', async () => {
    const { eventId, adminCk } = await setup()
    const copy = await call(`/api/events/${eventId}/duplicate`, { method: 'POST', body: { copyMembers: true }, cookie: adminCk })
    await call(`/api/events/${copy.data.id}`, { method: 'PUT', body: { ...copy.data, status: 'open', id: undefined, createdAt: undefined }, cookie: adminCk })
    const apply = await call(`/api/public/events/${copy.data.id}/apply`, {
      method: 'POST',
      body: { answers: { name: '李新人', email: 'new@x.com', track: 'Eng', agree: true } },
    })
    expect(apply.status).toBe(201)
    const src = await call(`/api/events/${eventId}/candidates`, { cookie: adminCk })
    expect(src.data.map((c: any) => c.email)).toEqual(['ming@x.com'])
    const dst = await call(`/api/events/${copy.data.id}/candidates`, { cookie: adminCk })
    expect(dst.data.map((c: any) => c.email)).toEqual(['new@x.com'])
  })
})

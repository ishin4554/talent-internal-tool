import { describe, expect, it } from 'vitest'
import type { EmailAction, OutboxEmail } from '../shared/types.ts'
import { validateEventConfig } from '../shared/eventConfig.ts'
import { syncRoleField } from '../shared/roles.ts'
import { mergeGroupedEmail, moveCandidate, templateVars } from '../shared/workflow.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const roles = [{ id: 'r-pm', name: 'PM 引水人', interviewerIds: ['u-a', 'u-b'] }]
const toCandidate: EmailAction = { type: 'email', recipient: 'candidate', subject: '{{role}} 面試 {{interviewTime}}', body: '{{name}} 你好，面試時間 {{interviewTime}}' }
const toInterviewers: EmailAction = { type: 'email', recipient: 'interviewers', subject: '{{role}} 面試 {{interviewTime}}', body: '候選人：{{candidates}}' }
const event = makeEvent({
  roles,
  transitions: makeEvent().transitions.map((t) => (t.id === 't1' ? { ...t, actions: [toCandidate, toInterviewers] } : t)),
})
const ctx = { interviewTime: '1/18（一）19:30–20:00', interviewerEmails: ['a@m.org', 'b@m.org'] }
const NOW = '2027-01-10T00:00:00.000Z'

describe('templateVars', () => {
  it('fills {{role}} with the candidate role and {{interviewTime}} with the given time', () => {
    const vars = templateVars(event, makeCandidate({ roleId: 'r-pm' }), 's-applied', 's-interview', { interviewTime: 'T' })
    expect(vars.role).toBe('PM 引水人')
    expect(vars.interviewTime).toBe('T')
  })
  it('keeps the old targetRole and an empty interview time on events without roles', () => {
    const vars = templateVars(makeEvent(), makeCandidate(), 's-applied', 's-interview')
    expect(vars.role).toBe('引水人（mentor）')
    expect(vars.interviewTime).toBe('')
  })
})

describe('moveCandidate with interviewers', () => {
  it('mails the candidate with the time and each interviewer of the role once, grouped by transition, role and time', () => {
    const r = moveCandidate(event, makeCandidate({ roleId: 'r-pm' }), 's-interview', 'u-op', NOW, ctx)
    if (!r.ok) throw new Error(r.error)
    const [cand, a, b] = r.value.emails
    expect(cand).toMatchObject({ to: 'ming@x.com', subject: 'PM 引水人 面試 1/18（一）19:30–20:00', body: '王小明 你好，面試時間 1/18（一）19:30–20:00' })
    expect(cand.group).toBeUndefined()
    expect(a).toMatchObject({ to: 'a@m.org', body: '候選人：王小明' })
    expect(b.to).toBe('b@m.org')
    expect(a.group).toMatchObject({ key: 't1|1|r-pm|1/18（一）19:30–20:00', candidateIds: ['c1'], candidateNames: ['王小明'] })
  })
  it('sends no interviewer email when the role has no interviewers', () => {
    const r = moveCandidate(event, makeCandidate({ roleId: 'r-pm' }), 's-interview', 'u-op', NOW, { interviewTime: '', interviewerEmails: [] })
    if (!r.ok) throw new Error(r.error)
    expect(r.value.emails.map((e) => e.to)).toEqual(['ming@x.com'])
  })
})

describe('mergeGroupedEmail', () => {
  const first = moveCandidate(event, makeCandidate({ roleId: 'r-pm' }), 's-interview', 'u-op', NOW, ctx)
  const second = moveCandidate(event, makeCandidate({ id: 'c2', name: '李小華', roleId: 'r-pm' }), 's-interview', 'u-op', NOW, ctx)
  if (!first.ok || !second.ok) throw new Error('setup')
  const stored: OutboxEmail = { ...first.value.emails[1], id: 'm1', eventId: 'e1', candidateId: 'c1', createdAt: NOW, status: 'pending' }
  const incoming = second.value.emails[1]

  it('adds the next candidate of the same group to the pending interviewer email', () => {
    const merged = mergeGroupedEmail(stored, incoming)
    expect(merged?.body).toBe('候選人：王小明、李小華')
    expect(merged?.group?.candidateIds).toEqual(['c1', 'c2'])
    expect(merged?.id).toBe('m1')
  })
  it('does not merge into another recipient, group, a sent email or one an operator edited', () => {
    expect(mergeGroupedEmail(stored, { ...incoming, to: 'b@m.org' })).toBeNull()
    expect(mergeGroupedEmail(stored, { ...incoming, group: { ...incoming.group!, key: 'other' } })).toBeNull()
    expect(mergeGroupedEmail({ ...stored, status: 'sent' }, incoming)).toBeNull()
    expect(mergeGroupedEmail({ ...stored, body: '我改過了' }, incoming)).toBeNull()
    expect(mergeGroupedEmail(stored, { ...incoming, group: undefined })).toBeNull()
  })
  it('keeps the email as is when the candidate is already in it', () => {
    expect(mergeGroupedEmail(stored, first.value.emails[1])?.body).toBe('候選人：王小明')
  })
})

describe('interviewer email rules', () => {
  it('keeps two interviewer emails of one transition apart', () => {
    const other: EmailAction = { ...toInterviewers, subject: '第二封 {{interviewTime}}' }
    const ev = makeEvent({ roles, transitions: event.transitions.map((t) => (t.id === 't1' ? { ...t, actions: [toInterviewers, other] } : t)) })
    const r1 = moveCandidate(ev, makeCandidate({ roleId: 'r-pm' }), 's-interview', 'u-op', NOW, ctx)
    const r2 = moveCandidate(ev, makeCandidate({ id: 'c2', name: '李小華', roleId: 'r-pm' }), 's-interview', 'u-op', NOW, ctx)
    if (!r1.ok || !r2.ok) throw new Error('setup')
    const stored: OutboxEmail = { ...r1.value.emails[0], id: 'm1', eventId: 'e1', candidateId: 'c1', createdAt: NOW, status: 'pending' }
    const secondAction = r2.value.emails.find((e) => e.to === 'a@m.org' && e.subject.startsWith('第二封'))!
    expect(mergeGroupedEmail(stored, secondAction)).toBeNull()
  })
  it('rejects per-candidate variables in interviewer emails and interviewer recipients on apply emails', () => {
    const { id: _i, createdAt: _c, ...input } = makeEvent({ roles })
    const bad = { ...toInterviewers, body: '{{name}} {{candidates}}' }
    const withBad = { ...input, transitions: input.transitions.map((t) => (t.id === 't1' ? { ...t, actions: [bad] } : t)) }
    expect(validateEventConfig(syncRoleField(withBad)).join()).toContain('不能用 {{name}}')
    const applyBad = { ...input, applyEmails: { enabled: true, actions: [toInterviewers] } }
    expect(validateEventConfig(syncRoleField(applyBad))).toContain('報名送出時的信不能寄給「該角色的面試官」')
  })
})

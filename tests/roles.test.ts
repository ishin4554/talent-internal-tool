import { describe, expect, it } from 'vitest'
import { validateEventConfig } from '../shared/eventConfig.ts'
import { canSeeCandidate, interviewerRoles, ROLE_FIELD_KEY, roleIdForAnswer, roleNameOf, scheduleField, syncRoleField } from '../shared/roles.ts'
import type { FormField, RecruitRole } from '../shared/types.ts'
import { filterCandidates } from '../shared/filter.ts'
import { NO_ROLE } from '../shared/roles.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const roles: RecruitRole[] = [
  { id: 'r-pm', name: 'PM 引水人', interviewerIds: ['u-a'] },
  { id: 'r-eng', name: '工程引水人', interviewerIds: ['u-b', 'u-a'] },
]
const slotsField = (key: string): FormField => ({
  key, label: key, type: 'availability', required: true,
  availability: { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '21:00', slotMinutes: 30 },
})
const { id: _id, createdAt: _c, ...base } = makeEvent()

describe('syncRoleField', () => {
  it('adds a required, undeletable single-choice question after email with the role names', () => {
    const next = syncRoleField({ ...base, roles })
    const i = next.formFields.findIndex((f) => f.key === ROLE_FIELD_KEY)
    expect(i).toBe(next.formFields.findIndex((f) => f.key === 'email') + 1)
    expect(next.formFields[i]).toMatchObject({ type: 'radio', required: true, system: true, label: '報名角色', options: ['PM 引水人', '工程引水人'] })
  })

  it('follows renames, additions and removals and keeps the label, help text and position the operator chose', () => {
    const first = syncRoleField({ ...base, roles })
    const edited = {
      ...first,
      formFields: [...first.formFields.filter((f) => f.key !== ROLE_FIELD_KEY), { ...first.formFields.find((f) => f.key === ROLE_FIELD_KEY)!, label: '想應徵', description: '只能選一個' }],
    }
    const next = syncRoleField({ ...edited, roles: [{ ...roles[0], name: 'PM' }, { id: 'r-d', name: '設計', interviewerIds: [] }] })
    const field = next.formFields.at(-1)!
    expect(field).toMatchObject({ key: ROLE_FIELD_KEY, label: '想應徵', description: '只能選一個', options: ['PM', '設計'], required: true, system: true, type: 'radio' })
  })

  it('restores required / system / type when an old page tampered with them', () => {
    const first = syncRoleField({ ...base, roles })
    const tampered = { ...first, formFields: first.formFields.map((f) => (f.key === ROLE_FIELD_KEY ? { ...f, required: false, system: false, type: 'checkboxes' as const } : f)) }
    expect(syncRoleField(tampered).formFields.find((f) => f.key === ROLE_FIELD_KEY)).toMatchObject({ required: true, system: true, type: 'radio' })
  })

  it('removes the question when the event has no roles, and leaves events without roles untouched', () => {
    const withRoles = syncRoleField({ ...base, roles })
    expect(syncRoleField({ ...withRoles, roles: [] }).formFields.some((f) => f.key === ROLE_FIELD_KEY)).toBe(false)
    const plain = { ...base }
    expect(syncRoleField(plain)).toBe(plain)
  })

  it('returns the same object when nothing changes', () => {
    const once = syncRoleField({ ...base, roles })
    expect(syncRoleField(once)).toBe(once)
  })
})

describe('role lookups', () => {
  const event = makeEvent({ roles })
  it('maps an answer to its role id', () => {
    expect(roleIdForAnswer(roles, '工程引水人')).toBe('r-eng')
    expect(roleIdForAnswer(roles, 'nope')).toBeUndefined()
  })
  it('names the candidate role, falling back to the old free-text targetRole on events without roles', () => {
    expect(roleNameOf(event, makeCandidate({ roleId: 'r-pm' }))).toBe('PM 引水人')
    expect(roleNameOf(makeEvent(), makeCandidate())).toBe('引水人（mentor）')
    expect(roleNameOf(event, makeCandidate())).toBe('')
  })
  it('lists the roles a user interviews', () => {
    expect(interviewerRoles(event, 'u-a').map((r) => r.id)).toEqual(['r-pm', 'r-eng'])
    expect(interviewerRoles(event, 'u-b').map((r) => r.id)).toEqual(['r-eng'])
    expect(interviewerRoles(event, 'u-x')).toEqual([])
  })
})

describe('canSeeCandidate', () => {
  const event = makeEvent({ roles })
  it('operators see everyone', () => {
    expect(canSeeCandidate(event, 'operator', 'u-x', makeCandidate({ roleId: 'r-pm' }))).toBe(true)
    expect(canSeeCandidate(event, 'operator', 'u-x', makeCandidate())).toBe(true)
  })
  it('scorers only see applicants of roles they interview', () => {
    expect(canSeeCandidate(event, 'scorer', 'u-b', makeCandidate({ roleId: 'r-eng' }))).toBe(true)
    expect(canSeeCandidate(event, 'scorer', 'u-b', makeCandidate({ roleId: 'r-pm' }))).toBe(false)
    expect(canSeeCandidate(event, 'scorer', 'u-b', makeCandidate())).toBe(false)
    expect(canSeeCandidate(event, 'scorer', 'u-b', makeCandidate({ roleId: 'r-gone' }))).toBe(false)
  })
  it('on an event without roles scorers see everyone, as before', () => {
    expect(canSeeCandidate(makeEvent(), 'scorer', 'u-b', makeCandidate())).toBe(true)
    expect(canSeeCandidate(makeEvent({ roles: [] }), 'scorer', 'u-b', makeCandidate())).toBe(true)
  })
  it('nobody else sees anyone', () => {
    expect(canSeeCandidate(makeEvent(), null, 'u-b', makeCandidate())).toBe(false)
  })
})

describe('scheduleField', () => {
  it('uses the only time question automatically', () => {
    const event = makeEvent({ formFields: [...makeEvent().formFields, slotsField('when')] })
    expect(scheduleField(event)?.key).toBe('when')
  })
  it('uses the chosen question when there are several, and none until one is chosen', () => {
    const fields = [...makeEvent().formFields, slotsField('a'), slotsField('b')]
    expect(scheduleField(makeEvent({ formFields: fields }))).toBeUndefined()
    expect(scheduleField(makeEvent({ formFields: fields, scheduleFieldKey: 'b' }))?.key).toBe('b')
  })
  it('is undefined without a time question', () => {
    expect(scheduleField(makeEvent())).toBeUndefined()
  })
})

describe('role config validation', () => {
  const input = (over: object) => syncRoleField({ ...base, ...over })
  it('accepts roles with unique names', () => {
    expect(validateEventConfig(input({ roles }))).toEqual([])
  })
  it('rejects empty and duplicate role names', () => {
    expect(validateEventConfig(input({ roles: [{ id: 'a', name: ' ', interviewerIds: [] }] }))).toContain('角色名稱不可空白')
    expect(validateEventConfig(input({ roles: [{ id: 'a', name: 'PM', interviewerIds: [] }, { id: 'b', name: 'PM', interviewerIds: [] }] }))).toContain('角色名稱重複：PM')
  })
  it('rejects a schedule question that is not a time question', () => {
    expect(validateEventConfig(input({ roles, scheduleFieldKey: 'track' }))).toContain('排面試時間用的題目需為「可面試時段」題')
  })
  it('flags interviewer emails on an event without roles', () => {
    const transitions = base.transitions.map((t, i) =>
      i === 0 ? { ...t, actions: [{ type: 'email' as const, recipient: 'interviewers' as const, subject: 's', body: 'b' }] } : t,
    )
    expect(validateEventConfig(input({ transitions }))).toContain('寄信對象選了「該角色的面試官」，但這場招募還沒有設定角色')
  })
})

describe('role filter', () => {
  const list = [makeCandidate({ id: 'a', roleId: 'r-pm' }), makeCandidate({ id: 'b' }), makeCandidate({ id: 'c', roleId: 'r-eng' })]
  it('filters by role id, or applicants without a role', () => {
    expect(filterCandidates(list, { roleId: 'r-pm' }).map((c) => c.id)).toEqual(['a'])
    expect(filterCandidates(list, { roleId: NO_ROLE }).map((c) => c.id)).toEqual(['b'])
    expect(filterCandidates(list, { roleId: '' }).map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })
})

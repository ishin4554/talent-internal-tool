import { describe, expect, it } from 'vitest'
import { effectiveTime, formatSlot, roleCandidates, roleTally, suggestTime, unavailableFor } from '../shared/interviewSchedule.ts'
import type { FormField, RoleSchedule } from '../shared/types.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const field: FormField = {
  key: 'when', label: '可面試時段', type: 'availability', required: true,
  availability: { startDate: '2027-01-18', endDate: '2027-01-19', dayStart: '19:00', dayEnd: '20:30', slotMinutes: 30 },
}
const roles = [
  { id: 'r-pm', name: 'PM', interviewerIds: ['u-a', 'u-b'] },
  { id: 'r-eng', name: 'Eng', interviewerIds: ['u-c'] },
]
const event = makeEvent({ roles, formFields: [...makeEvent().formFields, field] })
const person = (id: string, roleId: string, when: string[], stageId = 's-applied') =>
  makeCandidate({ id, name: id, roleId, stageId, answers: { name: id, email: `${id}@x.com`, when } })

describe('roleCandidates', () => {
  it('keeps applicants of the role that are still in the process', () => {
    const list = [person('a', 'r-pm', []), person('b', 'r-eng', []), person('c', 'r-pm', [], 's-reject'), person('d', 'r-pm', [], 's-interview')]
    expect(roleCandidates(event, list, 'r-pm').map((c) => c.id)).toEqual(['a', 'd'])
  })
})

describe('roleTally', () => {
  it('counts applicants and assigned interviewers per slot, ignoring slots outside the grid and unassigned users', () => {
    const people = [person('a', 'r-pm', ['2027-01-18T19:00', '2027-01-18T19:30']), person('b', 'r-pm', ['2027-01-18T19:30', '2099-01-01T00:00'])]
    const tally = roleTally(field, people, [
      { userId: 'u-a', slots: ['2027-01-18T19:30'] },
      { userId: 'u-x', slots: ['2027-01-18T19:00'] },
    ], roles[0].interviewerIds)
    expect(tally).toHaveLength(6)
    expect(tally[0]).toMatchObject({ id: '2027-01-18T19:00', candidateIds: ['a'], interviewerIds: [] })
    expect(tally[1]).toMatchObject({ id: '2027-01-18T19:30', candidateIds: ['a', 'b'], interviewerIds: ['u-a'] })
    expect(tally[2]).toMatchObject({ candidateIds: [], interviewerIds: [] })
  })
})

describe('suggestTime', () => {
  const slot = (id: string, c: number, i: number) => ({ id, date: id.slice(0, 10), start: id.slice(11), end: '', candidateIds: Array.from({ length: c }, (_, n) => `c${n}`), interviewerIds: Array.from({ length: i }, (_, n) => `i${n}`) })

  it('picks the slot with the most applicants among slots at least one interviewer can make', () => {
    const tally = [slot('2027-01-18T19:00', 5, 0), slot('2027-01-18T19:30', 3, 1), slot('2027-01-18T20:00', 4, 1)]
    expect(suggestTime(tally)?.id).toBe('2027-01-18T20:00')
  })
  it('breaks ties by more interviewers, then by the earliest slot', () => {
    expect(suggestTime([slot('2027-01-18T19:00', 2, 1), slot('2027-01-18T19:30', 2, 2)])?.id).toBe('2027-01-18T19:30')
    expect(suggestTime([slot('2027-01-18T19:30', 2, 1), slot('2027-01-18T19:00', 2, 1)])?.id).toBe('2027-01-18T19:00')
  })
  it('suggests nothing when no interviewer is free or no applicant can make any interviewer slot', () => {
    expect(suggestTime([slot('2027-01-18T19:00', 3, 0)])).toBeNull()
    expect(suggestTime([slot('2027-01-18T19:00', 0, 2)])).toBeNull()
    expect(suggestTime([])).toBeNull()
  })
})

describe('individual times', () => {
  const schedule: RoleSchedule = { eventId: 'e1', roleId: 'r-pm', time: '2027-01-18T19:30', individual: { b: '2027-01-19T20:00' }, updatedAt: '' }
  it('uses the individual time when there is one, else the role time', () => {
    expect(effectiveTime(schedule, 'a')).toBe('2027-01-18T19:30')
    expect(effectiveTime(schedule, 'b')).toBe('2027-01-19T20:00')
    expect(effectiveTime(undefined, 'a')).toBeNull()
    expect(effectiveTime({ ...schedule, time: null }, 'a')).toBeNull()
  })
  it('lists applicants who did not pick the role time', () => {
    const people = [person('a', 'r-pm', ['2027-01-18T19:30']), person('b', 'r-pm', ['2027-01-19T20:00']), person('c', 'r-pm', [])]
    expect(unavailableFor(field, people, '2027-01-18T19:30').map((c) => c.id)).toEqual(['b', 'c'])
  })
})

describe('formatSlot', () => {
  it('reads as date, weekday and time range', () => {
    expect(formatSlot(field, '2027-01-18T19:30')).toBe('1/18（一）19:30–20:00')
    expect(formatSlot(field, 'junk')).toBe('')
    expect(formatSlot(undefined, '2027-01-18T19:30')).toBe('')
  })
})

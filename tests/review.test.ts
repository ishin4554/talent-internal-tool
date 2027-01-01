import { describe, expect, it } from 'vitest'
import { reviewGroups } from '../shared/review.ts'
import type { Score } from '../shared/types.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const roles = [
  { id: 'r-pm', name: 'PM', interviewerIds: ['u-a', 'u-b'] },
  { id: 'r-eng', name: 'Eng', interviewerIds: ['u-c'] },
]
const event = makeEvent({ roles })
const inInterview = { stageId: 's-interview', history: [{ from: null, to: 's-interview', byUserId: null, at: '2026-12-01T00:00:00.000Z' }] }
const cands = [
  makeCandidate({ id: 'c1', name: '甲', roleId: 'r-pm', ...inInterview, createdAt: '2026-12-01T00:00:00.000Z' }),
  makeCandidate({ id: 'c2', name: '乙', roleId: 'r-pm', createdAt: '2026-12-02T00:00:00.000Z' }),
  makeCandidate({ id: 'c3', name: '丙', roleId: 'r-eng', ...inInterview }),
  makeCandidate({ id: 'c4', name: '丁' }),
]
const score = (candidateId: string, userId: string, v: number): Score => ({
  id: `${candidateId}-${userId}`, candidateId, stageId: 's-interview', userId, values: { 'c-comm': v, 'c-exp': v }, comment: '', updatedAt: '',
})
const names = new Map([['u-a', 'A'], ['u-b', 'B'], ['u-c', 'C']])

describe('reviewGroups', () => {
  it('lists only the roles the user interviews, with each applicant of the role', () => {
    const groups = reviewGroups({ event, candidates: cands, scores: [], names, userId: 'u-a', fallbackInterviewers: [] })
    expect(groups.map((g) => g.role?.id)).toEqual(['r-pm'])
    expect(groups[0].rows.map((r) => r.id).sort()).toEqual(['c1', 'c2'])
    expect(groups[0].interviewers).toEqual([{ id: 'u-a', name: 'A' }, { id: 'u-b', name: 'B' }])
  })

  it('gives the current stage average and who has not scored yet, including me', () => {
    const groups = reviewGroups({ event, candidates: cands, scores: [score('c1', 'u-b', 4)], names, userId: 'u-a', fallbackInterviewers: [] })
    const row = groups[0].rows.find((r) => r.id === 'c1')!
    expect(row).toMatchObject({ scorable: true, stageName: '面試', percent: 80, count: 1, scoredByMe: false })
    expect(row.missing).toEqual([{ id: 'u-a', name: 'A' }])
  })

  it('marks applicants whose stage has no scorecard as not scorable, and sorts the ones waiting for me first', () => {
    const groups = reviewGroups({ event, candidates: cands, scores: [score('c1', 'u-a', 3)], names, userId: 'u-a', fallbackInterviewers: [] })
    const c2 = groups[0].rows.find((r) => r.id === 'c2')!
    expect(c2).toMatchObject({ scorable: false, percent: null, missing: [] })
    const mine = reviewGroups({ event, candidates: cands, scores: [], names, userId: 'u-a', fallbackInterviewers: [] })
    expect(mine[0].rows[0].id).toBe('c1')
  })

  it('returns nothing for someone who interviews no role', () => {
    expect(reviewGroups({ event, candidates: cands, scores: [], names, userId: 'u-x', fallbackInterviewers: [] })).toEqual([])
  })

  it('events without roles: one group of every applicant; interviewers are the event scorers', () => {
    const plain = makeEvent()
    const groups = reviewGroups({ event: plain, candidates: cands, scores: [], names, userId: 'u-a', fallbackInterviewers: ['u-a', 'u-c'] })
    expect(groups).toHaveLength(1)
    expect(groups[0].role).toBeNull()
    expect(groups[0].rows).toHaveLength(4)
    expect(groups[0].rows.find((r) => r.id === 'c1')!.missing.map((m) => m.id)).toEqual(['u-a', 'u-c'])
  })
})

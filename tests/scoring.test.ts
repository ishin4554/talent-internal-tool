import { describe, expect, it } from 'vitest'
import { summarizeScores, validateScore } from '../shared/scoring.ts'
import type { Score } from '../shared/types.ts'
import { makeEvent } from './fixtures.ts'

const stage = makeEvent().stages[1]
const mk = (userId: string, comm: number, exp: number): Score => ({
  id: userId, candidateId: 'c1', stageId: stage.id, userId, values: { 'c-comm': comm, 'c-exp': exp }, comment: '', updatedAt: '',
})

describe('scoring', () => {
  it('validates values within 0..max and all criteria present', () => {
    expect(validateScore(stage, { 'c-comm': 5, 'c-exp': 0 }).ok).toBe(true)
    expect(validateScore(stage, { 'c-comm': 6, 'c-exp': 1 }).ok).toBe(false)
    expect(validateScore(stage, { 'c-comm': 3 }).ok).toBe(false)
  })

  it('summarizes average per criterion and normalized total', () => {
    const s = summarizeScores(stage, [mk('a', 4, 2), mk('b', 2, 4)])
    expect(s.count).toBe(2)
    expect(s.perCriterion).toEqual({ 'c-comm': 3, 'c-exp': 3 })
    expect(s.percent).toBe(60)
  })

  it('returns null percent with no scores', () => {
    expect(summarizeScores(stage, []).percent).toBeNull()
  })
})

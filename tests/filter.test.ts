import { describe, expect, it } from 'vitest'
import { filterCandidates } from '../shared/filter.ts'
import { makeCandidate } from './fixtures.ts'

const list = [
  makeCandidate(),
  makeCandidate({ id: 'c2', name: 'Alice Chen', email: 'alice@x.com', stageId: 's-interview', answers: { track: 'Eng', years: 7 } }),
  makeCandidate({ id: 'c3', name: '陳設計', email: 'd@x.com', answers: { track: 'Design', years: 1 } }),
]

describe('filterCandidates', () => {
  it('filters by keyword over name/email/answers', () => {
    expect(filterCandidates(list, { q: 'alice' }).map((c) => c.id)).toEqual(['c2'])
    expect(filterCandidates(list, { q: 'design' }).map((c) => c.id)).toEqual(['c3'])
  })
  it('filters by stage and field values', () => {
    expect(filterCandidates(list, { stageId: 's-applied' }).map((c) => c.id)).toEqual(['c1', 'c3'])
    expect(filterCandidates(list, { fields: { track: 'Eng' } }).map((c) => c.id)).toEqual(['c2'])
  })
  it('empty filter returns all', () => {
    expect(filterCandidates(list, {})).toHaveLength(3)
  })
})

import { describe, expect, it } from 'vitest'
import { dragResult, rectangle } from '../src/slotSelection.ts'

const days = ['2027-01-18', '2027-01-19', '2027-01-20']
const times = ['19:00', '19:30', '20:00']

describe('rectangle', () => {
  it('covers every slot between two corners, in either drag direction', () => {
    const expected = ['2027-01-18T19:30', '2027-01-18T20:00', '2027-01-19T19:30', '2027-01-19T20:00']
    expect(rectangle(days, times, '2027-01-18T19:30', '2027-01-19T20:00')).toEqual(expected)
    expect(rectangle(days, times, '2027-01-19T20:00', '2027-01-18T19:30')).toEqual(expected)
  })
  it('is a single slot for a click', () => {
    expect(rectangle(days, times, '2027-01-20T19:00', '2027-01-20T19:00')).toEqual(['2027-01-20T19:00'])
  })
})

describe('dragResult', () => {
  const value = ['2027-01-18T19:00', '2027-01-18T19:30']
  it('starting on an empty slot adds the whole rectangle', () => {
    expect(dragResult(days, times, value, '2027-01-18T20:00', '2027-01-19T19:30')).toEqual([
      '2027-01-18T19:00', '2027-01-18T19:30', '2027-01-18T20:00', '2027-01-19T19:30', '2027-01-19T20:00',
    ])
  })
  it('starting on a picked slot removes the whole rectangle', () => {
    expect(dragResult(days, times, value, '2027-01-18T19:30', '2027-01-18T20:00')).toEqual(['2027-01-18T19:00'])
  })
  it('a click toggles one slot', () => {
    expect(dragResult(days, times, value, '2027-01-18T19:00', '2027-01-18T19:00')).toEqual(['2027-01-18T19:30'])
  })
})

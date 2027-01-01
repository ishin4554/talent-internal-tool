import { describe, expect, it } from 'vitest'
import {
  type AvailabilityInvite, availabilityIssues, defaultAvailability, generateSlots, inviteState, sanitizeSlots, slotRanges,
  summarizeAvailability, surveyDays, weekday,
} from '../shared/availability.ts'
import type { AvailabilityConfig, Stage } from '../shared/types.ts'

const cfg: AvailabilityConfig = { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30, linkTtlDays: 7 }
const stage: Stage = { id: 's-time', name: '時間調查', criteria: [], availability: cfg }

const invite = (over: Partial<AvailabilityInvite> = {}): AvailabilityInvite => ({
  candidateId: 'c1', eventId: 'e1', stageId: 's-time', token: 'tok', slots: [],
  createdAt: '2027-01-10T00:00:00.000Z', expiresAt: '2027-01-17T00:00:00.000Z', ...over,
})

describe('generateSlots', () => {
  it('creates one slot per step for every day in the range (1/18–1/22, 19–22, 30 min = 5 × 6)', () => {
    const slots = generateSlots(cfg)
    expect(slots).toHaveLength(30)
    expect(slots[0]).toEqual({ id: '2027-01-18T19:00', date: '2027-01-18', start: '19:00', end: '19:30' })
    expect(slots.at(-1)).toEqual({ id: '2027-01-22T21:30', date: '2027-01-22', start: '21:30', end: '22:00' })
  })

  it('drops a trailing partial slot', () => {
    const slots = generateSlots({ ...cfg, startDate: '2027-01-18', endDate: '2027-01-18', dayEnd: '20:45', slotMinutes: 60 })
    expect(slots.map((s) => s.id)).toEqual(['2027-01-18T19:00'])
  })

  it('crosses month boundaries and returns nothing for an invalid config', () => {
    expect(surveyDays({ ...cfg, startDate: '2027-01-30', endDate: '2027-02-02' })).toEqual(['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02'])
    expect(generateSlots({ ...cfg, startDate: '2027-01-22', endDate: '2027-01-18' })).toEqual([])
    expect(generateSlots({ ...cfg, dayStart: '22:00', dayEnd: '19:00' })).toEqual([])
  })

  it('labels weekdays in Chinese', () => {
    expect(weekday('2027-01-18')).toBe('一')
    expect(weekday('2027-01-24')).toBe('日')
  })
})

describe('availabilityIssues', () => {
  it('accepts a sensible config', () => {
    expect(availabilityIssues(stage)).toEqual([])
    expect(availabilityIssues({ ...stage, availability: undefined })).toEqual([])
  })

  it.each([
    [{ startDate: '2027-13-01' }, '日期'],
    [{ endDate: '2027-01-17' }, '結束日期'],
    [{ endDate: '2027-03-30' }, '31 天'],
    [{ dayStart: '25:00' }, '時間'],
    [{ dayEnd: '19:00' }, '結束時間'],
    [{ slotMinutes: 7 }, '每格'],
    [{ dayStart: '19:00', dayEnd: '19:20' }, '至少'],
    [{ linkTtlDays: 0 }, '有效天數'],
  ] as const)('rejects %o', (patch, text) => {
    const issues = availabilityIssues({ ...stage, availability: { ...cfg, ...patch } })
    expect(issues.join()).toContain(text)
  })

  it('does not allow a scorecard on a time survey stage', () => {
    expect(availabilityIssues({ ...stage, criteria: [{ id: 'c', label: '溝通', max: 5 }] }).join()).toContain('打分')
  })
})

describe('sanitizeSlots', () => {
  it('dedupes and sorts known slots', () => {
    expect(sanitizeSlots(cfg, ['2027-01-19T19:00', '2027-01-18T21:30', '2027-01-19T19:00'])).toEqual({
      ok: true, value: ['2027-01-18T21:30', '2027-01-19T19:00'],
    })
  })

  it('rejects slots outside the survey', () => {
    expect(sanitizeSlots(cfg, ['2027-01-18T18:30']).ok).toBe(false)
    expect(sanitizeSlots(cfg, ['2027-01-18T19:15']).ok).toBe(false)
  })
})

describe('inviteState', () => {
  const cand = { stageId: 's-time' }
  it('is open before expiry while the candidate is in the stage', () => {
    expect(inviteState(invite(), cand, '2027-01-16T23:59:59.000Z')).toBe('open')
  })
  it('expires at expiresAt', () => {
    expect(inviteState(invite(), cand, '2027-01-17T00:00:00.000Z')).toBe('expired')
  })
  it('closes once the candidate left the stage', () => {
    expect(inviteState(invite(), { stageId: 's-interview' }, '2027-01-12T00:00:00.000Z')).toBe('closed')
  })
})

describe('summarizeAvailability', () => {
  const now = '2027-01-12T00:00:00.000Z'
  const people = [
    { id: 'c1', name: '林以安', stageId: 's-time' },
    { id: 'c2', name: '陳柏宇', stageId: 's-time' },
    { id: 'c3', name: '張書瑜', stageId: 's-time' },
    { id: 'c4', name: '黃冠廷', stageId: 's-time' },
    { id: 'c5', name: '吳佳穎', stageId: 's-interview' },
    { id: 'c6', name: '無關的人', stageId: 'applied' },
  ]
  const invites = [
    invite({ candidateId: 'c1', slots: ['2027-01-18T19:00', '2027-01-18T19:30'], submittedAt: now }),
    invite({ candidateId: 'c2', slots: ['2027-01-18T19:00', '2027-01-30T19:00'], submittedAt: now }),
    invite({ candidateId: 'c3' }),
    invite({ candidateId: 'c5', slots: ['2027-01-18T19:00'], submittedAt: now }),
    invite({ candidateId: 'c4', stageId: 'other-stage', slots: ['2027-01-18T19:00'], submittedAt: now }),
  ]
  const sum = summarizeAvailability(stage, people, invites, now)

  it('counts who is available in each slot (ignoring slots no longer in the survey)', () => {
    const at = (id: string) => sum.slots.find((s) => s.id === id)!
    expect(at('2027-01-18T19:00').candidateIds).toEqual(['c1', 'c2', 'c5'])
    expect(at('2027-01-18T19:30').candidateIds).toEqual(['c1'])
    expect(at('2027-01-19T19:00').candidateIds).toEqual([])
    expect(sum.slots).toHaveLength(30)
    expect(sum.maxCount).toBe(3)
  })

  it('lists respondents with their slots, including people who already moved on', () => {
    expect(sum.respondents.map((r) => [r.candidateId, r.slots.length, r.inStage])).toEqual([
      ['c1', 2, true], ['c2', 1, true], ['c5', 1, false],
    ])
  })

  it('lists people in the stage who have not answered, with why', () => {
    expect(sum.notSubmitted).toEqual([
      { candidateId: 'c3', name: '張書瑜', reason: 'pending', expiresAt: '2027-01-17T00:00:00.000Z' },
      { candidateId: 'c4', name: '黃冠廷', reason: 'no-link' },
    ])
  })

  it('marks an unanswered expired link', () => {
    const late = summarizeAvailability(stage, people.slice(2, 3), [invite({ candidateId: 'c3' })], '2027-01-20T00:00:00.000Z')
    expect(late.notSubmitted[0].reason).toBe('expired')
  })
})

describe('slotRanges', () => {
  it('merges consecutive slots per day', () => {
    expect(slotRanges(cfg, ['2027-01-18T19:00', '2027-01-18T19:30', '2027-01-18T21:00', '2027-01-20T19:00'])).toEqual([
      { date: '2027-01-18', start: '19:00', end: '20:00' },
      { date: '2027-01-18', start: '21:00', end: '21:30' },
      { date: '2027-01-20', start: '19:00', end: '19:30' },
    ])
  })
})

describe('defaultAvailability', () => {
  it('starts a week after today, Mon–Fri style 5 days, evenings', () => {
    const d = defaultAvailability('2027-01-11')
    expect(d).toEqual({ startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30, linkTtlDays: 7 })
    expect(availabilityIssues({ ...stage, availability: d })).toEqual([])
  })
})

describe('event config', () => {
  it('reports survey problems on the stage', async () => {
    const { eventConfigIssues } = await import('../shared/eventConfig.ts')
    const { makeEvent } = await import('./fixtures.ts')
    const { id: _i, createdAt: _c, ...input } = makeEvent()
    const bad = { ...input, stages: [...input.stages, { ...stage, availability: { ...cfg, dayEnd: '18:00' } }] }
    expect(eventConfigIssues(bad)).toContainEqual({ message: '「時間調查」每天的結束時間要晚於開始時間', target: { kind: 'stage', id: 's-time' } })
    expect(eventConfigIssues({ ...input, stages: [...input.stages, stage] })).toEqual([])
  })

  it('accepts a survey stage through the API schema and rejects junk', async () => {
    const { eventSchema } = await import('../server/schemas.ts')
    const { makeEvent } = await import('./fixtures.ts')
    const { id: _i, createdAt: _c, ...input } = makeEvent()
    const parsed = eventSchema.parse({ ...input, stages: [...input.stages, stage] })
    expect(parsed.stages.at(-1)?.availability).toEqual(cfg)
    expect(eventSchema.safeParse({ ...input, stages: [{ ...stage, availability: { ...cfg, dayStart: 19 } }] }).success).toBe(false)
  })
})

describe('link deadline (Taiwan time)', () => {
  it('lasts until the end of the Taiwan day, ttl days later', async () => {
    const { linkExpiry, deadlineLabel } = await import('../shared/availability.ts')
    expect(linkExpiry('2027-01-10T00:00:00.000Z', 7)).toBe('2027-01-17T16:00:00.000Z')
    // 2027-01-10 17:00Z is already 1/11 in Taiwan
    expect(linkExpiry('2027-01-10T17:00:00.000Z', 7)).toBe('2027-01-18T16:00:00.000Z')
    expect(deadlineLabel('2027-01-17T16:00:00.000Z')).toBe('1/17（日）23:59')
  })
})

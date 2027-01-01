import { describe, expect, it } from 'vitest'
import { formatFieldAnswer } from '../shared/answers.ts'
import {
  availabilityIssues, defaultAvailability, formatSlotRanges, generateSlots, sanitizeSlots, slotRanges, summarizeAvailability,
  surveyDays, taiwanToday, weekday,
} from '../shared/availability.ts'
import { eventConfigIssues } from '../shared/eventConfig.ts'
import { changeFieldType, validateSubmission } from '../shared/form.ts'
import { normalizeEvent } from '../shared/normalize.ts'
import type { AvailabilityConfig, FormField, RecruitEvent } from '../shared/types.ts'
import { applicantVars, applyEmailsFor, templateVars } from '../shared/workflow.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const cfg: AvailabilityConfig = { startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30 }
const field: FormField = { key: 'slots', label: '可面試時段', type: 'availability', required: true, availability: cfg }
const baseFields = makeEvent().formFields

describe('generateSlots', () => {
  it('creates one slot per step for every day in the range (1/18–1/22, 19–22, 30 min = 5 × 6)', () => {
    const slots = generateSlots(cfg)
    expect(slots).toHaveLength(30)
    expect(slots[0]).toEqual({ id: '2027-01-18T19:00', date: '2027-01-18', start: '19:00', end: '19:30' })
    expect(slots.at(-1)).toEqual({ id: '2027-01-22T21:30', date: '2027-01-22', start: '21:30', end: '22:00' })
  })

  it('drops a trailing partial slot', () => {
    const slots = generateSlots({ ...cfg, endDate: '2027-01-18', dayEnd: '20:45', slotMinutes: 60 })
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
    expect(availabilityIssues('可面試時段', cfg)).toEqual([])
  })

  it('needs settings', () => {
    expect(availabilityIssues('可面試時段', undefined).join()).toContain('設定')
  })

  it.each([
    [{ startDate: '2027-13-01' }, '日期'],
    [{ endDate: '2027-01-17' }, '結束日期'],
    [{ endDate: '2027-03-30' }, '31 天'],
    [{ dayStart: '25:00' }, '時間'],
    [{ dayEnd: '19:00' }, '結束時間'],
    [{ slotMinutes: 7 }, '每格'],
    [{ slotMinutes: 150 }, '每格'],
    [{ dayStart: '19:00', dayEnd: '19:20' }, '至少'],
  ] as const)('rejects %o', (patch, text) => {
    expect(availabilityIssues('可面試時段', { ...cfg, ...patch }).join()).toContain(text)
  })

  it('is reported on the form field by the event config check', () => {
    const { id: _i, createdAt: _c, ...input } = makeEvent()
    const bad = { ...input, formFields: [...baseFields, { ...field, availability: { ...cfg, dayEnd: '18:00' } }] }
    expect(eventConfigIssues(bad)).toContainEqual({
      message: '「可面試時段」每天的結束時間要晚於開始時間', target: { kind: 'formField', index: baseFields.length },
    })
    expect(eventConfigIssues({ ...input, formFields: [...baseFields, field] })).toEqual([])
  })
})

describe('answer validation', () => {
  const base = { name: '王小明', email: 'ming@x.com', track: 'PM', agree: true }
  const fields = [...baseFields, field]

  it('stores picked slots deduped and sorted', () => {
    const r = validateSubmission(fields, { ...base, slots: ['2027-01-19T19:00', '2027-01-18T21:30', '2027-01-19T19:00'] })
    expect(r).toEqual({ ok: true, answers: expect.objectContaining({ slots: ['2027-01-18T21:30', '2027-01-19T19:00'] }) })
  })

  it('rejects slots outside the configured range', () => {
    for (const bad of ['2027-01-18T18:30', '2027-01-18T19:15', '2027-01-23T19:00', 'nope']) {
      const r = validateSubmission(fields, { ...base, slots: [bad] })
      expect(r.ok, bad).toBe(false)
      if (!r.ok) expect(r.errors.slots).toContain('範圍')
    }
  })

  it('rejects non-array input', () => {
    const r = validateSubmission(fields, { ...base, slots: '2027-01-18T19:00' })
    expect(r.ok).toBe(false)
  })

  it('needs at least one slot when required', () => {
    for (const empty of [[], undefined, '']) {
      const r = validateSubmission(fields, { ...base, slots: empty })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.errors.slots).toBe('至少選一個時段')
    }
  })

  it('leaves an optional question without an answer when nothing is picked', () => {
    const r = validateSubmission([...baseFields, { ...field, required: false }], { ...base, slots: [] })
    expect(r.ok && 'slots' in r.answers).toBe(false)
    expect(r.ok).toBe(true)
  })

  it('an optional question never blocks an application, even with broken settings', () => {
    const broken = { ...field, required: false, availability: undefined }
    expect(validateSubmission([...baseFields, broken], { ...base }).ok).toBe(true)
  })

  it('sanitizeSlots works on its own', () => {
    expect(sanitizeSlots(cfg, ['2027-01-18T19:30', '2027-01-18T19:00'])).toEqual({ ok: true, value: ['2027-01-18T19:00', '2027-01-18T19:30'] })
    expect(sanitizeSlots(cfg, ['2027-01-18T18:30']).ok).toBe(false)
  })
})

describe('changeFieldType', () => {
  it('seeds a default survey when switching to availability and drops it when switching away', () => {
    const q: FormField = { key: 'q1', label: '時段', type: 'text', required: true }
    const a = changeFieldType(q, 'availability', '2027-01-11')
    expect(a).toEqual({ ...q, type: 'availability', availability: defaultAvailability('2027-01-11') })
    expect(changeFieldType(a, 'text')).toEqual(q)
  })

  it('keeps an existing survey when the type is re-selected', () => {
    expect(changeFieldType(field, 'availability', '2030-01-01').availability).toEqual(cfg)
  })

  it('defaults to five evenings a week out', () => {
    expect(defaultAvailability('2027-01-11')).toEqual({ startDate: '2027-01-18', endDate: '2027-01-22', dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30 })
  })

  it('uses Taiwan time for "today"', () => {
    expect(taiwanToday('2027-01-10T15:59:00.000Z')).toBe('2027-01-10')
    expect(taiwanToday('2027-01-10T16:00:00.000Z')).toBe('2027-01-11')
  })
})

describe('summarizeAvailability', () => {
  const people = [
    { id: 'c1', name: '林以安', answers: { slots: ['2027-01-18T19:00', '2027-01-18T19:30'] } },
    { id: 'c2', name: '陳柏宇', answers: { slots: ['2027-01-18T19:00', '2027-01-30T19:00'] } },
    { id: 'c3', name: '張書瑜', answers: {} },
    { id: 'c4', name: '黃冠廷', answers: { slots: 'garbage' } },
    { id: 'c5', name: '吳佳穎', answers: { slots: ['2027-01-18T19:00'] } },
  ]
  const sum = summarizeAvailability(field, people)

  it('counts who is available in each slot (ignoring slots no longer offered)', () => {
    const at = (id: string) => sum.slots.find((s) => s.id === id)!
    expect(at('2027-01-18T19:00').candidateIds).toEqual(['c1', 'c2', 'c5'])
    expect(at('2027-01-18T19:30').candidateIds).toEqual(['c1'])
    expect(at('2027-01-19T19:00').candidateIds).toEqual([])
    expect(sum.slots).toHaveLength(30)
    expect(sum.maxCount).toBe(3)
  })

  it('lists respondents with their slots', () => {
    expect(sum.respondents).toEqual([
      { candidateId: 'c1', name: '林以安', slots: ['2027-01-18T19:00', '2027-01-18T19:30'] },
      { candidateId: 'c2', name: '陳柏宇', slots: ['2027-01-18T19:00'] },
      { candidateId: 'c5', name: '吳佳穎', slots: ['2027-01-18T19:00'] },
    ])
  })

  it('lists people who did not answer this question', () => {
    expect(sum.notSubmitted).toEqual([{ candidateId: 'c3', name: '張書瑜' }, { candidateId: 'c4', name: '黃冠廷' }])
  })
})

describe('displaying an answer', () => {
  const ids = ['2027-01-18T19:00', '2027-01-18T19:30', '2027-01-18T20:00', '2027-01-18T21:00', '2027-01-20T19:00']

  it('merges consecutive slots per day', () => {
    expect(slotRanges(cfg, ids)).toEqual([
      { date: '2027-01-18', start: '19:00', end: '20:30' },
      { date: '2027-01-18', start: '21:00', end: '21:30' },
      { date: '2027-01-20', start: '19:00', end: '19:30' },
    ])
    expect(formatSlotRanges(cfg, ids)).toBe('1/18（一）19:00–20:30、1/18（一）21:00–21:30、1/20（三）19:00–19:30')
  })

  it('formatFieldAnswer uses ranges for a time question and the usual text for others', () => {
    expect(formatFieldAnswer(field, ['2027-01-18T19:00'])).toBe('1/18（一）19:00–19:30')
    expect(formatFieldAnswer(field, undefined)).toBe('')
    expect(formatFieldAnswer(field, '「可面試時段」')).toBe('「可面試時段」')
    expect(formatFieldAnswer(baseFields[2], 'PM')).toBe('PM')
  })

  it('HR emails get the merged ranges; the applicant confirmation never carries the answer (MIN-90)', () => {
    const event = makeEvent({
      formFields: [...baseFields, field],
      applyEmails: {
        enabled: true,
        actions: [
          { type: 'email', recipient: 'candidate', subject: '收到', body: '時段：{{slots}}' },
          { type: 'email', recipient: 'custom', customTo: 'hr@m.org', subject: '新報名', body: '時段：{{slots}}' },
        ],
      },
    })
    const cand = makeCandidate({ answers: { ...makeCandidate().answers, slots: ['2027-01-18T19:00', '2027-01-18T19:30'] } })
    expect(templateVars(event, cand, '', cand.stageId).slots).toBe('1/18（一）19:00–20:00')
    expect(applicantVars(event, cand, cand.stageId).slots).toBeUndefined()
    const [mine, hr] = applyEmailsFor(event, cand)
    expect(mine.body).toBe('時段：')
    expect(hr.body).toBe('時段：1/18（一）19:00–20:00')
  })
})

describe('old time survey stages (MIN-62) still load', () => {
  const legacy = {
    ...makeEvent(),
    stages: [
      ...makeEvent().stages,
      { id: 's-time', name: '時間調查', criteria: [], availability: { ...cfg, linkTtlDays: 7 } },
    ],
  } as unknown as RecruitEvent

  it('normalizeEvent drops the stage survey and keeps everything else', () => {
    const n = normalizeEvent(legacy)
    expect(n.stages.at(-1)).toEqual({ id: 's-time', name: '時間調查', criteria: [] })
    expect(n.stages.slice(0, -1)).toEqual(makeEvent().stages)
    expect(n.formFields).toEqual(legacy.formFields)
    expect(legacy.stages.at(-1)).toHaveProperty('availability')
  })

  it('an old event passes the config check once normalized', () => {
    const { id: _i, createdAt: _c, ...input } = normalizeEvent(legacy)
    expect(eventConfigIssues(input)).toEqual([])
  })

  it('flags emails that still use the removed link variables', () => {
    const { id: _i, createdAt: _c, ...input } = normalizeEvent(legacy)
    const withLink = {
      ...input,
      transitions: input.transitions.map((t) =>
        t.id === 't1' ? { ...t, actions: [{ ...t.actions[0], body: '請在 {{ availabilityDeadline }} 前填：{{availabilityLink}}' }] } : t),
    }
    const issues = eventConfigIssues(withLink)
    expect(issues.map((i) => i.message)).toEqual([
      expect.stringContaining('{{availabilityLink}}'),
      expect.stringContaining('{{availabilityDeadline}}'),
    ])
    expect(issues[0].target).toEqual({ kind: 'transition', id: 't1' })
  })

  it('the API schema strips a stage survey sent by an old page', async () => {
    const { eventSchema } = await import('../server/schemas.ts')
    const { id: _i, createdAt: _c, ...input } = legacy
    const parsed = eventSchema.parse(input)
    expect(parsed.stages.at(-1)).toEqual({ id: 's-time', name: '時間調查', criteria: [] })
  })

  it('the API schema accepts a time question and rejects junk settings', async () => {
    const { eventSchema } = await import('../server/schemas.ts')
    const { id: _i, createdAt: _c, ...input } = makeEvent()
    const parsed = eventSchema.parse({ ...input, formFields: [...baseFields, field] })
    expect(parsed.formFields.at(-1)).toEqual(field)
    expect(eventSchema.safeParse({ ...input, formFields: [...baseFields, { ...field, availability: { ...cfg, dayStart: 19 } }] }).success).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { answerFields, formatAnswer } from '../shared/answers.ts'
import { validateEventConfig } from '../shared/eventConfig.ts'
import { filterCandidates } from '../shared/filter.ts'
import { changeFieldType, validateSubmission } from '../shared/form.ts'
import type { FormField } from '../shared/types.ts'
import { templateVars } from '../shared/workflow.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const base: FormField[] = makeEvent().formFields.slice(0, 2)
const intro: FormField = { key: 'sec', label: '報名表單', type: 'section', required: false, description: '請填寫以下問題' }
const team: FormField = { key: 'team', label: '想擔任哪組助理', type: 'radio', required: true, options: ['活動組', '宣傳/設計組', '官網組'] }
const terms: FormField = { key: 'terms', label: '參與過哪屆', type: 'checkboxes', required: true, options: ['第一屆', '第二屆', '第三屆'] }
const confirm: FormField = { key: 'confirm', label: '再次確認', type: 'checkboxes', required: true, requireAll: true, options: ['A', 'B'] }
const optional: FormField = { key: 'slots', label: '面試時段', type: 'checkboxes', required: false, options: ['x', 'y'] }
const fields = [...base, intro, team, terms, confirm, optional]
const who = { name: '王小明', email: 'ming@x.com' }
const good = { ...who, team: '官網組', terms: ['第三屆', '第一屆'], confirm: ['A', 'B'] }

describe('validateSubmission — new field types', () => {
  it('accepts radio and multi-select answers, keeping option order', () => {
    const r = validateSubmission(fields, good)
    if (!r.ok) throw new Error(JSON.stringify(r.errors))
    expect(r.answers.team).toBe('官網組')
    expect(r.answers.terms).toEqual(['第一屆', '第三屆'])
    expect(r.answers.confirm).toEqual(['A', 'B'])
  })

  it('never stores an answer for a section', () => {
    const r = validateSubmission(fields, { ...good, sec: 'injected' })
    expect(r.ok && 'sec' in r.answers).toBe(false)
  })

  it('rejects radio values outside the options', () => {
    const r = validateSubmission(fields, { ...good, team: '財務組' })
    expect(!r.ok && r.errors.team).toBeTruthy()
  })

  it('requires at least one checked box on a required multi-select', () => {
    const r = validateSubmission(fields, { ...good, terms: [] })
    expect(!r.ok && r.errors.terms).toBe('至少勾選一項')
  })

  it('rejects unknown options and non-array input', () => {
    expect(validateSubmission(fields, { ...good, terms: ['第九屆'] }).ok).toBe(false)
    expect(validateSubmission(fields, { ...good, terms: '第一屆' }).ok).toBe(false)
  })

  it('dedupes repeated options', () => {
    const r = validateSubmission(fields, { ...good, terms: ['第一屆', '第一屆'] })
    expect(r.ok && r.answers.terms).toEqual(['第一屆'])
  })

  it('requireAll means every option must be checked', () => {
    const r = validateSubmission(fields, { ...good, confirm: ['A'] })
    expect(!r.ok && r.errors.confirm).toBe('每一項都需要勾選')
  })

  it('omits an empty optional multi-select', () => {
    const r = validateSubmission(fields, { ...good, slots: [] })
    expect(r.ok && 'slots' in r.answers).toBe(false)
  })

  it('keeps legacy select and single checkbox behaviour', () => {
    const legacy = makeEvent().formFields
    const r = validateSubmission(legacy, { ...who, track: 'PM', agree: 'true' })
    expect(r.ok && r.answers.agree).toBe(true)
  })
})

describe('formatAnswer / answerFields', () => {
  it('formats every answer shape', () => {
    expect(formatAnswer(['a', 'b'])).toBe('a、b')
    expect(formatAnswer(true)).toBe('是')
    expect(formatAnswer(false)).toBe('否')
    expect(formatAnswer(3)).toBe('3')
    expect(formatAnswer(undefined)).toBe('')
  })
  it('drops sections from answer fields', () => {
    expect(answerFields(fields).map((f) => f.key)).not.toContain('sec')
  })
})

describe('filters and template vars with array answers', () => {
  const list = [
    makeCandidate({ id: 'a', answers: { terms: ['第一屆', '第三屆'] } }),
    makeCandidate({ id: 'b', answers: { terms: ['第二屆'] } }),
  ]
  it('field filter matches when the array contains the value', () => {
    expect(filterCandidates(list, { fields: { terms: '第三屆' } }).map((c) => c.id)).toEqual(['a'])
  })
  it('keyword search looks inside arrays', () => {
    expect(filterCandidates(list, { q: '第二屆' }).map((c) => c.id)).toEqual(['b'])
  })
  it('joins array answers in email variables', () => {
    const vars = templateVars(makeEvent(), list[0], 's-applied', 's-interview')
    expect(vars.terms).toBe('第一屆、第三屆')
  })
})

describe('validateEventConfig — new field types', () => {
  it('requires options on radio and checkboxes', () => {
    const e = makeEvent({ formFields: [...base, { ...team, options: [] }, { ...terms, options: [] }] })
    expect(validateEventConfig(e)).toHaveLength(2)
  })
  it('flags duplicate options', () => {
    const e = makeEvent({ formFields: [...base, { ...terms, options: ['a', 'a'] }] })
    expect(validateEventConfig(e)).toEqual(['「參與過哪屆」選項重複：a'])
  })
  it('flags blank options', () => {
    const e = makeEvent({ formFields: [...base, { ...terms, options: ['a', '  '] }] })
    expect(validateEventConfig(e)).toEqual(['「參與過哪屆」有空白選項'])
  })
  it('treats options that differ only by spaces as duplicates', () => {
    const e = makeEvent({ formFields: [...base, { ...terms, options: ['a', 'a '] }] })
    expect(validateEventConfig(e)).toEqual(['「參與過哪屆」選項重複：a'])
  })
  it('reports several blank options once', () => {
    const e = makeEvent({ formFields: [...base, { ...terms, options: ['a', '', ' '] }] })
    expect(validateEventConfig(e)).toEqual(['「參與過哪屆」有空白選項'])
  })
  it('accepts a section without options', () => {
    expect(validateEventConfig(makeEvent({ formFields: [...base, intro] }))).toEqual([])
  })
})

describe('changeFieldType', () => {
  it('keeps options between option types and seeds one when needed', () => {
    expect(changeFieldType(team, 'checkboxes').options).toEqual(team.options)
    expect(changeFieldType(base[0], 'radio').options).toEqual(['選項 1'])
  })
  it('drops options / requireAll for other types and sections are never required', () => {
    const s = changeFieldType(confirm, 'section')
    expect(s).toEqual({ key: 'confirm', label: '再次確認', type: 'section', required: false })
    expect(changeFieldType(confirm, 'radio').requireAll).toBeUndefined()
  })
})

describe('8th cohort assistant form demo', () => {
  it('is a valid event config and accepts the demo answers', async () => {
    const { ASSISTANT_FORM, ASSISTANT_PEOPLE } = await import('../server/seedAssistantForm.ts')
    expect(validateEventConfig(makeEvent({ formFields: ASSISTANT_FORM }))).toEqual([])
    const p = ASSISTANT_PEOPLE[0]
    const r = validateSubmission(ASSISTANT_FORM, {
      ...p, facebook: 'fb', volunteer: 'v', why: 'w', portfolio: 'l',
      confirm: ['我已確認可以全程協助行政工作', '我已了解助教在曼陀號計畫擔任的角色'],
    })
    expect(r.ok).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { eventConfigIssues, validateEventConfig } from '../shared/eventConfig.ts'
import { needsMyScore, unscoredCriteria } from '../shared/scoring.ts'
import { isFinalStage } from '../shared/workflow.ts'
import { batchSendPrompt, finalMovePrompt } from '../src/confirmText.ts'
import { isDraftDirty } from '../src/settingsDraft.ts'
import { makeEvent } from './fixtures.ts'

describe('isFinalStage (#3 move guard)', () => {
  it('is true for stages without outgoing transitions', () => {
    const e = makeEvent()
    expect(isFinalStage(e, 's-offer')).toBe(true)
    expect(isFinalStage(e, 's-reject')).toBe(true)
  })
  it('is false for stages the candidate can still move on from', () => {
    const e = makeEvent()
    expect(isFinalStage(e, 's-applied')).toBe(false)
    expect(isFinalStage(e, 's-interview')).toBe(false)
  })
})

describe('finalMovePrompt (#3)', () => {
  it('names the candidate, target stage and queued mail count', () => {
    expect(finalMovePrompt('王小明', '錄取', 1)).toBe('確定把「王小明」移到「錄取」？會產生 1 封待寄信。移動後無法移回。')
    expect(finalMovePrompt('王小明', '未錄取', 0)).toBe('確定把「王小明」移到「未錄取」？移動後無法移回。')
  })
})

describe('unscoredCriteria (#6)', () => {
  const stage = makeEvent().stages[1]
  it('lists criteria without a value', () => {
    expect(unscoredCriteria(stage, {}).map((c) => c.id)).toEqual(['c-comm', 'c-exp'])
    expect(unscoredCriteria(stage, { 'c-comm': 0 }).map((c) => c.id)).toEqual(['c-exp'])
  })
  it('is empty when every criterion is scored', () => {
    expect(unscoredCriteria(stage, { 'c-comm': 3, 'c-exp': 5 })).toEqual([])
  })
})

describe('needsMyScore (#8)', () => {
  const e = makeEvent()
  it('is true only in a stage with a scorecard I have not scored', () => {
    expect(needsMyScore({ stageId: 's-interview', scoredByMe: false }, e)).toBe(true)
    expect(needsMyScore({ stageId: 's-interview', scoredByMe: true }, e)).toBe(false)
    expect(needsMyScore({ stageId: 's-applied', scoredByMe: false }, e)).toBe(false)
  })
})

describe('eventConfigIssues (#10)', () => {
  it('ties basic-info problems to their field', () => {
    const issues = eventConfigIssues(makeEvent({ title: ' ', headcount: 0 }))
    expect(issues).toContainEqual({ message: '事件名稱必填', target: { kind: 'field', name: 'title' } })
    expect(issues).toContainEqual({ message: '招募人數需為正整數', target: { kind: 'field', name: 'headcount' } })
  })
  it('ties stage, form field and transition problems to the item', () => {
    const base = makeEvent()
    const e = makeEvent({
      stages: base.stages.map((s) => (s.id === 's-offer' ? { ...s, name: '' } : s)),
      formFields: base.formFields.map((f) => (f.key === 'track' ? { ...f, options: [] } : f)),
      transitions: [{ id: 't9', from: 's-applied', to: 's-offer', actions: [{ type: 'email', recipient: 'custom', subject: 's', body: 'b' }] }],
    })
    const targets = eventConfigIssues(e).map((i) => i.target)
    expect(targets).toContainEqual({ kind: 'stage', id: 's-offer' })
    expect(targets).toContainEqual({ kind: 'formField', index: 2 })
    expect(targets).toContainEqual({ kind: 'transition', id: 't9' })
  })
  it('keeps validateEventConfig as the plain message list', () => {
    const e = makeEvent({ title: '' })
    expect(validateEventConfig(e)).toEqual(eventConfigIssues(e).map((i) => i.message))
  })
})

describe('isDraftDirty (#1)', () => {
  const { id: _id, createdAt: _c, ...saved } = makeEvent()
  it('is false for an untouched draft', () => {
    expect(isDraftDirty({ ...saved }, saved)).toBe(false)
  })
  it('is true after any edit, including nested ones', () => {
    expect(isDraftDirty({ ...saved, title: 'x' }, saved)).toBe(true)
    expect(isDraftDirty({ ...saved, stages: saved.stages.map((s, i) => (i === 0 ? { ...s, name: '新' } : s)) }, saved)).toBe(true)
  })
})

describe('batchSendPrompt (#15)', () => {
  it('asks only when sending more than one mail', () => {
    expect(batchSendPrompt(1)).toBeNull()
    expect(batchSendPrompt(3)).toBe('確定寄出 3 封信？寄出後無法收回。')
  })
})

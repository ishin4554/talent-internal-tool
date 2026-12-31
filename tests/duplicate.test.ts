import { describe, expect, it } from 'vitest'
import { COPY_SUFFIX, duplicateEventInput } from '../shared/duplicate.ts'
import { makeEvent } from './fixtures.ts'

describe('duplicateEventInput', () => {
  it('copies every setting, marks the title and starts as a draft', () => {
    const source = makeEvent({ status: 'open' })
    const { id: _id, createdAt: _c, ...config } = source
    const copy = duplicateEventInput(source)
    expect(copy).toEqual({ ...config, title: `${source.title}${COPY_SUFFIX}`, status: 'draft' })
    expect(copy).not.toHaveProperty('id')
    expect(copy).not.toHaveProperty('createdAt')
  })

  it('is a deep copy: changing the copy never touches the source', () => {
    const source = makeEvent()
    const before = structuredClone(source)
    const copy = duplicateEventInput(source)
    copy.formFields[2].options!.push('PMO')
    copy.stages[1].criteria[0].max = 10
    copy.transitions[0].actions[0].subject = 'changed'
    expect(source).toEqual(before)
  })

  it('keeps the title within 120 characters', () => {
    const copy = duplicateEventInput(makeEvent({ title: 'x'.repeat(120) }))
    expect(copy.title).toHaveLength(120)
    expect(copy.title.endsWith(COPY_SUFFIX)).toBe(true)
  })
})

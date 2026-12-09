import { describe, expect, it } from 'vitest'
import { validateSubmission } from '../shared/form.ts'
import { makeEvent } from './fixtures.ts'

const fields = makeEvent().formFields
const good = { name: '王小明', email: 'ming@x.com', track: 'PM', years: '3', agree: true }

describe('validateSubmission', () => {
  it('accepts a valid submission and coerces number fields', () => {
    const r = validateSubmission(fields, good)
    if (!r.ok) throw new Error(JSON.stringify(r.errors))
    expect(r.answers.years).toBe(3)
  })

  it('reports required, email, select and checkbox errors', () => {
    const r = validateSubmission(fields, { name: '', email: 'bad', track: 'Sales', agree: false })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(Object.keys(r.errors).sort()).toEqual(['agree', 'email', 'name', 'track'])
  })

  it('drops unknown keys', () => {
    const r = validateSubmission(fields, { ...good, hacker: 'x' })
    expect(r.ok && 'hacker' in r.answers).toBe(false)
  })

  it('rejects invalid url and number', () => {
    const r = validateSubmission(fields, { ...good, years: 'abc', portfolio: 'not a url' })
    expect(r.ok).toBe(false)
  })
})

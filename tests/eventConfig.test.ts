import { describe, expect, it } from 'vitest'
import { validateEventConfig } from '../shared/eventConfig.ts'
import { makeEvent } from './fixtures.ts'

describe('validateEventConfig', () => {
  it('accepts the fixture', () => {
    expect(validateEventConfig(makeEvent())).toEqual([])
  })
  it('flags transitions pointing to unknown stages', () => {
    const e = makeEvent({ transitions: [{ id: 't', from: 's-applied', to: 'ghost', actions: [] }] })
    expect(validateEventConfig(e).length).toBeGreaterThan(0)
  })
  it('requires at least one stage, positive headcount, name+email fields', () => {
    const e = makeEvent({ stages: [], headcount: 0, formFields: [], transitions: [] })
    expect(validateEventConfig(e).length).toBeGreaterThanOrEqual(3)
  })
  it('requires custom email actions to have recipients', () => {
    const e = makeEvent({
      transitions: [{ id: 't', from: 's-applied', to: 's-offer', actions: [{ type: 'email', recipient: 'custom', subject: 's', body: 'b' }] }],
    })
    expect(validateEventConfig(e).length).toBe(1)
  })
})

describe('validateEventConfig hardening', () => {
  it('requires email field to be a required email type and name required', () => {
    const base = makeEvent()
    const fields = base.formFields.map((f) => (f.key === 'email' ? { ...f, type: 'text' as const, required: false } : f))
    expect(validateEventConfig({ ...base, formFields: fields }).length).toBeGreaterThan(0)
    const fields2 = base.formFields.map((f) => (f.key === 'name' ? { ...f, required: false } : f))
    expect(validateEventConfig({ ...base, formFields: fields2 }).length).toBeGreaterThan(0)
  })
  it('rejects duplicate from→to transitions', () => {
    const base = makeEvent()
    const e = { ...base, transitions: [...base.transitions, { ...base.transitions[0], id: 'dup' }] }
    expect(validateEventConfig(e).length).toBeGreaterThan(0)
  })
  it('rejects invalid custom recipient addresses', () => {
    const e = makeEvent({
      transitions: [{ id: 't', from: 's-applied', to: 's-offer', actions: [{ type: 'email', recipient: 'custom', customTo: 'hr@m.org, nope', subject: 's', body: 'b' }] }],
    })
    expect(validateEventConfig(e).length).toBe(1)
  })
})

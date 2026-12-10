import { describe, expect, it } from 'vitest'
import { defaultEventInput } from '../shared/defaults.ts'
import { addStage, addTransition, moveStage, newTargets, removeStage, removeTransition } from '../src/pages/settings/workflow/ops.ts'

const base = defaultEventInput()
const flow = { stages: base.stages, transitions: base.transitions }

describe('workflow ops', () => {
  it('addStage appends a named stage and returns its id', () => {
    const { next, id } = addStage(flow)
    expect(next.stages.at(-1)).toMatchObject({ id, name: '新狀態', criteria: [] })
    expect(flow.stages).toHaveLength(5)
  })

  it('removeStage drops the stage and every transition touching it', () => {
    const next = removeStage(flow, 'interview')
    expect(next.stages.map((s) => s.id)).not.toContain('interview')
    expect(next.transitions.some((t) => t.from === 'interview' || t.to === 'interview')).toBe(false)
  })

  it('moveStage shifts a stage within bounds', () => {
    expect(moveStage(flow, 'review', -1).stages.map((s) => s.id).slice(0, 2)).toEqual(['review', 'applied'])
    expect(moveStage(flow, 'applied', -1)).toBe(flow)
    expect(moveStage(flow, 'rejected', 1)).toBe(flow)
  })

  it('newTargets lists stages not yet reachable from a stage', () => {
    expect(newTargets(flow, 'review')).toEqual(['applied', 'offer'])
  })

  it('addTransition creates an email-less transition and returns its id', () => {
    const { next, id } = addTransition(flow, 'review', 'offer')
    expect(next.transitions.find((t) => t.id === id)).toMatchObject({ from: 'review', to: 'offer', actions: [] })
  })

  it('removeTransition drops only that transition', () => {
    const next = removeTransition(flow, 't-review')
    expect(next.transitions).toHaveLength(flow.transitions.length - 1)
  })
})

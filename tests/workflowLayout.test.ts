import { describe, expect, it } from 'vitest'
import { defaultEventInput } from '../shared/defaults.ts'
import { layoutWorkflow, NODE_W } from '../src/pages/settings/workflow/layout.ts'

const { stages, transitions } = defaultEventInput()

describe('layoutWorkflow', () => {
  const layout = layoutWorkflow(stages, transitions)

  it('places stages left to right in pipeline order on one row', () => {
    const xs = layout.nodes.map((n) => n.x)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    expect(new Set(layout.nodes.map((n) => n.y)).size).toBe(1)
    expect(layout.nodes.map((n) => n.stage.id)).toEqual(stages.map((s) => s.id))
  })

  it('arcs forward transitions above the row and backward ones below', () => {
    const back = layoutWorkflow(stages, [...transitions, { id: 'back', from: 'interview', to: 'review', actions: [] }])
    const row = back.nodes[0].y
    const fwd = back.edges.find((e) => e.transition.id === 't-interview')!
    const bwd = back.edges.find((e) => e.transition.id === 'back')!
    expect(fwd.side).toBe('above')
    expect(fwd.label.y).toBeLessThan(row)
    expect(bwd.side).toBe('below')
    expect(bwd.label.y).toBeGreaterThan(row)
  })

  it('makes longer jumps arc higher so labels do not collide', () => {
    const short = layout.edges.find((e) => e.transition.id === 't-review')!
    const long = layout.edges.find((e) => e.transition.id === 't-rej-review')!
    expect(long.label.y).toBeLessThan(short.label.y)
  })

  it('sizes the canvas to contain every node and label', () => {
    const last = layout.nodes.at(-1)!
    expect(layout.width).toBeGreaterThanOrEqual(last.x + NODE_W)
    for (const e of layout.edges) {
      expect(e.label.y).toBeGreaterThan(0)
      expect(e.label.y).toBeLessThan(layout.height)
    }
  })

  it('skips transitions pointing at missing stages', () => {
    const l = layoutWorkflow(stages, [{ id: 'x', from: 'applied', to: 'ghost', actions: [] }])
    expect(l.edges).toEqual([])
  })
})

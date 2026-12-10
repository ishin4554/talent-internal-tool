import type { Stage, Transition } from '../../../../shared/types.ts'

export const NODE_W = 132
export const NODE_H = 60
const GAP = 64
const PAD_X = 56
const PAD_Y = 28
/** Arc height for a jump to the neighbouring stage; each extra skipped stage adds ARC_STEP. */
const ARC_BASE = 34
const ARC_STEP = 26
/** Ports sit off-centre so incoming and outgoing arcs on one node don't overlap. */
const PORT = 22

export interface NodeBox {
  stage: Stage
  index: number
  x: number
  y: number
}

export interface EdgeArc {
  transition: Transition
  side: 'above' | 'below'
  path: string
  label: { x: number; y: number }
}

export interface WorkflowLayout {
  nodes: NodeBox[]
  edges: EdgeArc[]
  width: number
  height: number
}

const arcHeight = (span: number) => ARC_BASE + ARC_STEP * (span - 1)
const centerX = (index: number) => PAD_X + index * (NODE_W + GAP) + NODE_W / 2

/** Arc diagram: stages on one row, forward transitions arc above, backward ones below. */
export function layoutWorkflow(stages: Stage[], transitions: Transition[]): WorkflowLayout {
  const index = new Map(stages.map((s, i) => [s.id, i]))
  const valid = transitions.filter((t) => index.has(t.from) && index.has(t.to) && t.from !== t.to)
  const spanOf = (t: Transition) => index.get(t.to)! - index.get(t.from)!
  const maxAbove = Math.max(0, ...valid.filter((t) => spanOf(t) > 0).map((t) => arcHeight(spanOf(t))))
  const maxBelow = Math.max(0, ...valid.filter((t) => spanOf(t) < 0).map((t) => arcHeight(-spanOf(t))))
  const rowY = PAD_Y + maxAbove
  const bottomY = rowY + NODE_H

  const nodes = stages.map((stage, i) => ({ stage, index: i, x: centerX(i) - NODE_W / 2, y: rowY }))
  const edges = valid.map((transition): EdgeArc => {
    const span = spanOf(transition)
    const forward = span > 0
    const h = arcHeight(Math.abs(span))
    const x1 = centerX(index.get(transition.from)!) + (forward ? PORT : -PORT)
    const x2 = centerX(index.get(transition.to)!) + (forward ? -PORT : PORT)
    const y = forward ? rowY : bottomY
    // A cubic with both control points at k reaches 0.75k at its apex.
    const cy = forward ? y - h / 0.75 : y + h / 0.75
    return {
      transition,
      side: forward ? 'above' : 'below',
      path: `M ${x1} ${y} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y}`,
      label: { x: (x1 + x2) / 2, y: forward ? y - h : y + h },
    }
  })

  return {
    nodes,
    edges,
    width: centerX(Math.max(stages.length - 1, 0)) + NODE_W / 2 + PAD_X,
    height: bottomY + maxBelow + PAD_Y,
  }
}

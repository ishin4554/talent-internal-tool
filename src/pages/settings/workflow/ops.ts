import { uid } from '../../../../shared/defaults.ts'
import type { Stage, Transition } from '../../../../shared/types.ts'

export interface Flow {
  stages: Stage[]
  transitions: Transition[]
}

export function addStage(flow: Flow): { next: Flow; id: string } {
  const id = uid('s')
  return { id, next: { ...flow, stages: [...flow.stages, { id, name: '新狀態', criteria: [] }] } }
}

export function removeStage(flow: Flow, id: string): Flow {
  return {
    stages: flow.stages.filter((s) => s.id !== id),
    transitions: flow.transitions.filter((t) => t.from !== id && t.to !== id),
  }
}

/** Moves a stage one step left (-1) or right (1); returns the same flow when out of bounds. */
export function moveStage(flow: Flow, id: string, dir: -1 | 1): Flow {
  const i = flow.stages.findIndex((s) => s.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= flow.stages.length) return flow
  const stages = flow.stages.map((s, k) => (k === i ? flow.stages[j] : k === j ? flow.stages[i] : s))
  return { ...flow, stages }
}

/** Stage ids a new transition from `from` could still point to. */
export function newTargets(flow: Flow, from: string): string[] {
  const taken = new Set(flow.transitions.filter((t) => t.from === from).map((t) => t.to))
  return flow.stages.map((s) => s.id).filter((id) => id !== from && !taken.has(id))
}

export function addTransition(flow: Flow, from: string, to: string): { next: Flow; id: string } {
  const id = uid('t')
  return { id, next: { ...flow, transitions: [...flow.transitions, { id, from, to, actions: [] }] } }
}

export function removeTransition(flow: Flow, id: string): Flow {
  return { ...flow, transitions: flow.transitions.filter((t) => t.id !== id) }
}

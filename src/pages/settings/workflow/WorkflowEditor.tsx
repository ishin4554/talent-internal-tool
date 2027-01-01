import { useEffect, useRef, useState } from 'react'
import type { EventInput } from '../../../../shared/eventConfig.ts'
import { hasRoles } from '../../../../shared/roles.ts'
import type { Patch } from '../EventSettings.tsx'
import { ApplyEmailSettings } from './ApplyEmailSettings.tsx'
import { addStage, type Flow } from './ops.ts'
import { StageDetail } from './StageDetail.tsx'
import { TransitionDetail } from './TransitionDetail.tsx'
import { WorkflowCanvas, type Selection } from './WorkflowCanvas.tsx'

interface Props {
  draft: EventInput
  patch: Patch
  counts: Map<string, number>
  errorStages?: ReadonlySet<string>
  errorTransitions?: ReadonlySet<string>
  applyEmailsError?: boolean
}

const NONE: ReadonlySet<string> = new Set()

export function WorkflowEditor({ draft, patch, counts, errorStages = NONE, errorTransitions = NONE, applyEmailsError = false }: Props) {
  const [selected, setSelected] = useState<Selection>(null)
  const panelRef = useRef<HTMLElement>(null)
  // Below 1720px the editor sits under the canvas: bring it into view so a click visibly does something.
  useEffect(() => {
    if (!selected) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    panelRef.current?.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
  }, [selected])
  const flow: Flow = { stages: draft.stages, transitions: draft.transitions }
  const onChange = (next: Flow) => patch({ stages: next.stages, transitions: next.transitions })
  const stage = selected?.kind === 'stage' ? draft.stages.find((s) => s.id === selected.id) : undefined
  const transition = selected?.kind === 'transition' ? draft.transitions.find((t) => t.id === selected.id) : undefined

  function newStage() {
    const { next, id } = addStage(flow)
    onChange(next)
    setSelected({ kind: 'stage', id })
  }

  return (
    <section className="settings-sec workflow-sec">
      <div className="row wf-head">
        <div>
          <h2>招募流程</h2>
          <p className="muted small">方塊是狀態，箭頭是可以切換的方向。點一下就能編輯打分表和切換時要寄的信。</p>
        </div>
        <button className="btn" onClick={newStage}>新增狀態</button>
      </div>
      <div className="wf-layout">
        <WorkflowCanvas flow={flow} selected={selected} counts={counts} errorStages={errorStages} errorTransitions={errorTransitions} onSelect={setSelected} />
        <aside className="wf-panel" ref={panelRef}>
          {stage && <StageDetail flow={flow} stage={stage} count={counts.get(stage.id) ?? 0} onChange={onChange} onSelect={setSelected} />}
          {transition && <TransitionDetail flow={flow} transition={transition} onChange={onChange} onSelect={setSelected} hasRoles={hasRoles(draft)} />}
          {!stage && !transition && <p className="muted wf-hint">點選上面的狀態或箭頭，在這裡編輯。</p>}
        </aside>
      </div>
      <ApplyEmailSettings draft={draft} patch={patch} hasError={applyEmailsError} />
    </section>
  )
}

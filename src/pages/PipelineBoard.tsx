import { useState } from 'react'
import { needsMyScore } from '../../shared/scoring.ts'
import { allowedTargets, isFinalStage } from '../../shared/workflow.ts'
import { api, type CandidateRow, type EventWithRole } from '../api.ts'
import { CandidateCard } from '../components/CandidateCard.tsx'
import { useConfirm } from '../components/ConfirmDialog.tsx'
import { OnlyMineToggle } from '../components/OnlyMineToggle.tsx'
import { finalMovePrompt } from '../confirmText.ts'
import { mailSummary } from '../mailSummary.ts'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  canOperate: boolean
  onlyMine: boolean
  onOnlyMineChange: (v: boolean) => void
  onSelect: (id: string) => void
  reload: () => Promise<void>
}

export function PipelineBoard({ event, candidates, canOperate, onlyMine, onOnlyMineChange, onSelect, reload }: Props) {
  const [dragging, setDragging] = useState<CandidateRow | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const droppable = new Set(dragging ? allowedTargets(event, dragging.stageId).map((s) => s.id) : [])
  const { confirm, dialog } = useConfirm()
  const visible = onlyMine ? candidates.filter((c) => needsMyScore(c, event)) : candidates

  async function drop(stageId: string) {
    const cand = dragging
    setDragging(null)
    if (!cand || !droppable.has(stageId)) return
    const to = event.stages.find((s) => s.id === stageId)?.name ?? ''
    if (isFinalStage(event, stageId)) {
      const mails = event.transitions.find((t) => t.from === cand.stageId && t.to === stageId)?.actions.length ?? 0
      if (!(await confirm({ message: finalMovePrompt(cand.name, to, mails), confirmLabel: `確定移到「${to}」` }))) return
    }
    try {
      const { emails } = await api.move(cand.id, stageId, cand.stageId)
      const mail = mailSummary(emails)
      setMessage({ kind: mail.failed ? 'error' : 'ok', text: `${cand.name} 已移到「${to}」${mail.text ? `，${mail.text}` : ''}` })
      await reload()
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : '移動失敗' })
    }
  }

  return (
    <>
      {message && <p className={message.kind === 'ok' ? 'notice' : 'error'} role="status">{message.text}</p>}
      {!canOperate && <p className="muted small">你在這個招募只有打分權限，無法移動人選。</p>}
      <OnlyMineToggle checked={onlyMine} onChange={onOnlyMineChange} />
      <div className="board">
        {event.stages.map((stage) => {
          const items = visible.filter((c) => c.stageId === stage.id)
          const state = dragging ? (droppable.has(stage.id) ? 'can-drop' : stage.id === dragging.stageId ? '' : 'no-drop') : ''
          return (
            <section
              key={stage.id}
              className={`lane ${state}`}
              data-stage={stage.name}
              onDragOver={(e) => droppable.has(stage.id) && e.preventDefault()}
              onDrop={() => drop(stage.id)}
            >
              <header className="lane-head">
                <h2>{stage.name}</h2>
                <span className="count">{items.length}</span>
              </header>
              {stage.criteria.length > 0 && <p className="lane-note">有打分表</p>}
              {stage.availability && <p className="lane-note">時間調查</p>}
              <div className="lane-body">
                {items.map((c) => (
                  <CandidateCard
                    key={c.id}
                    candidate={c}
                    event={event}
                    draggable={canOperate}
                    onDragStart={() => setDragging(c)}
                    onDragEnd={() => setDragging(null)}
                    onOpen={() => onSelect(c.id)}
                  />
                ))}
              </div>
            </section>
          )
        })}
      </div>
      {dialog}
    </>
  )
}

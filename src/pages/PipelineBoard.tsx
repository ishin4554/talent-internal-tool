import { useState } from 'react'
import { allowedTargets } from '../../shared/workflow.ts'
import { api, type CandidateRow, type EventWithRole } from '../api.ts'
import { CandidateCard } from '../components/CandidateCard.tsx'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  canOperate: boolean
  onSelect: (id: string) => void
  reload: () => Promise<void>
}

export function PipelineBoard({ event, candidates, canOperate, onSelect, reload }: Props) {
  const [dragging, setDragging] = useState<CandidateRow | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const droppable = new Set(dragging ? allowedTargets(event, dragging.stageId).map((s) => s.id) : [])

  async function drop(stageId: string) {
    const cand = dragging
    setDragging(null)
    if (!cand || !droppable.has(stageId)) return
    try {
      const { emails } = await api.move(cand.id, stageId, cand.stageId)
      const to = event.stages.find((s) => s.id === stageId)?.name
      const failed = emails.filter((m) => m.status === 'failed').length
      const mailNote = emails.length ? `，寄出 ${emails.length - failed} 封信${failed ? `，${failed} 封寄送失敗` : ''}` : ''
      setMessage({ kind: failed ? 'error' : 'ok', text: `${cand.name} 已移到「${to}」${mailNote}` })
      await reload()
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : '移動失敗' })
    }
  }

  return (
    <>
      {message && <p className={message.kind === 'ok' ? 'notice' : 'error'} role="status">{message.text}</p>}
      {!canOperate && <p className="muted small">你在這個招募只有打分權限，無法移動人選。</p>}
      <div className="board">
        {event.stages.map((stage) => {
          const items = candidates.filter((c) => c.stageId === stage.id)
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
    </>
  )
}

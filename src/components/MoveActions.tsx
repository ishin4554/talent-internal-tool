import { useState } from 'react'
import type { Candidate } from '../../shared/types.ts'
import { api, type EventWithRole } from '../api.ts'

interface Props {
  candidate: Candidate
  event: EventWithRole
  targets: string[]
  onMoved: () => Promise<void>
}

export function MoveActions({ candidate, event, targets, onMoved }: Props) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function move(to: string) {
    setBusy(true)
    try {
      const { emails } = await api.move(candidate.id, to, candidate.stageId)
      const failed = emails.filter((m) => m.status === 'failed').length
      setMsg(emails.length ? `已寄出 ${emails.length - failed} 封信${failed ? `，${failed} 封寄送失敗（見寄信紀錄）` : ''}` : null)
      await onMoved()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '移動失敗')
    } finally {
      setBusy(false)
    }
  }

  const transitionOf = (to: string) => event.transitions.find((t) => t.from === candidate.stageId && t.to === to)

  return (
    <section className="panel-sec">
      <h3>移動到</h3>
      {targets.length === 0 && <p className="muted small">這個狀態沒有設定後續流程。</p>}
      <div className="move-row">
        {targets.map((to) => {
          const mails = transitionOf(to)?.actions.length ?? 0
          return (
            <button key={to} className="btn" disabled={busy} onClick={() => move(to)}>
              {event.stages.find((s) => s.id === to)?.name}
              {mails > 0 && <span className="muted small">（寄 {mails} 封信）</span>}
            </button>
          )
        })}
      </div>
      {msg && <p className="notice small">{msg}</p>}
    </section>
  )
}

import { useEffect, useState } from 'react'
import type { Candidate } from '../../shared/types.ts'
import { isFinalStage } from '../../shared/workflow.ts'
import { api, type EventWithRole } from '../api.ts'
import { finalMovePrompt } from '../confirmText.ts'
import { mailSummary } from '../mailSummary.ts'
import { useConfirm } from './ConfirmDialog.tsx'

interface Props {
  candidate: Candidate
  event: EventWithRole
  targets: string[]
  onMoved: () => Promise<void>
}

/** After a move the next stage's buttons appear where the clicked one was; lock them briefly against a double click. */
export const MOVE_COOLDOWN_MS = 1000

export function MoveActions({ candidate, event, targets, onMoved }: Props) {
  const [busy, setBusy] = useState(false)
  const [cooling, setCooling] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()

  useEffect(() => {
    if (!cooling) return
    const timer = setTimeout(() => setCooling(false), MOVE_COOLDOWN_MS)
    return () => clearTimeout(timer)
  }, [cooling])

  const transitionOf = (to: string) => event.transitions.find((t) => t.from === candidate.stageId && t.to === to)
  const stageName = (id: string) => event.stages.find((s) => s.id === id)?.name ?? id

  async function move(to: string) {
    if (isFinalStage(event, to)) {
      const mails = transitionOf(to)?.actions.length ?? 0
      const ok = await confirm({ message: finalMovePrompt(candidate.name, stageName(to), mails), confirmLabel: `確定移到「${stageName(to)}」` })
      if (!ok) return
    }
    setBusy(true)
    try {
      const { emails } = await api.move(candidate.id, to, candidate.stageId)
      setMsg(mailSummary(emails).text || null)
      await onMoved()
      setCooling(true)
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '移動失敗')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel-sec">
      <h3>移動到</h3>
      {targets.length === 0 && <p className="muted small">這個狀態沒有設定後續流程。</p>}
      <div className="move-row">
        {targets.map((to) => {
          const mails = transitionOf(to)?.actions.length ?? 0
          return (
            <button key={to} className="btn" disabled={busy || cooling} onClick={() => move(to)}>
              {stageName(to)}
              {mails > 0 && <span className="muted small">（產生 {mails} 封待寄信）</span>}
            </button>
          )
        })}
      </div>
      {msg && <p className="notice small">{msg}</p>}
      {dialog}
    </section>
  )
}

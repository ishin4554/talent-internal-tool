import { useState } from 'react'
import { api, type CandidateRow, type EventWithRole } from '../api.ts'
import { useConfirm } from '../components/ConfirmDialog.tsx'
import { PendingMailCard } from '../components/PendingMailCard.tsx'
import { batchSendPrompt } from '../confirmText.ts'
import { mailSummary } from '../mailSummary.ts'
import { reviewQueue } from '../outboxReview.ts'
import { useAsync } from '../useAsync.ts'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  onSelect: (id: string) => void
  /** Lets the event page refresh the pending count on its tab. */
  onChanged: () => Promise<void>
}

/** Review area: emails queued by stage changes wait here until an operator confirms them. */
export function PendingMailPage({ event, candidates, onSelect, onChanged }: Props) {
  const { data, error, reload } = useAsync(() => api.outbox(event.id), [event.id])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; failed: boolean } | null>(null)
  const { confirm, dialog } = useConfirm()

  if (error) return <p className="error">{error}</p>
  if (!data) return null
  const queue = reviewQueue(data)
  const ids = new Set(queue.items.map((m) => m.id))
  const picked = [...selected].filter((id) => ids.has(id))
  const allPicked = queue.items.length > 0 && picked.length === queue.items.length
  const nameOf = (id: string) => candidates.find((c) => c.id === id)?.name ?? '（人選已不存在）'

  const refresh = async () => {
    await Promise.all([reload(), onChanged()])
  }
  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  async function sendPicked() {
    const prompt = batchSendPrompt(picked.length)
    if (prompt && !(await confirm({ message: prompt, confirmLabel: `寄出 ${picked.length} 封` }))) return
    await send(picked)
  }

  async function send(sendIds: string[]) {
    setBusy(true)
    setMsg(null)
    try {
      const { emails, skipped } = await api.sendEmails(sendIds)
      const summary = mailSummary(emails)
      const skippedText = skipped.length > 0 ? `${skipped.length} 封已被處理而略過` : ''
      setMsg({ text: [summary.text, skippedText].filter(Boolean).join('，') || '沒有寄出任何信', failed: summary.failed })
      setSelected(new Set([...selected].filter((id) => !sendIds.includes(id))))
      await refresh()
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : '寄送失敗', failed: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="outbox pending-review">
      <p className="muted small">移動人選時產生的信件會先停在這裡，確認內容後才會寄出。寄送失敗的信也會回到這裡，可以修改後重寄。</p>
      {queue.items.length === 0 ? (
        <p className="empty">沒有待寄出的信件。</p>
      ) : (
        <div className="pending-toolbar">
          <label className="small">
            <input
              type="checkbox"
              checked={allPicked}
              disabled={busy}
              onChange={() => setSelected(allPicked ? new Set() : ids)}
            />
            全選（待寄出 {queue.pending} 封{queue.failed > 0 && `，寄送失敗 ${queue.failed} 封`}）
          </label>
          <button className="btn primary" disabled={busy || picked.length === 0} onClick={() => void sendPicked()}>
            寄出選取的 {picked.length} 封
          </button>
        </div>
      )}
      {msg && <p className={msg.failed ? 'error small' : 'notice small'} role="status">{msg.text}</p>}
      {queue.items.map((m) => (
        <PendingMailCard
          key={m.id}
          mail={m}
          candidateName={nameOf(m.candidateId)}
          eventTitle={event.title}
          checked={selected.has(m.id)}
          busy={busy}
          onToggle={() => toggle(m.id)}
          onOpenCandidate={() => onSelect(m.candidateId)}
          onSend={() => send([m.id])}
          onChanged={refresh}
        />
      ))}
      {dialog}
    </div>
  )
}

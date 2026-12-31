import { useState } from 'react'
import { dayLabel, deadlineLabel, slotRanges } from '../../shared/availability.ts'
import { api, type AvailabilityEntry, type CandidateDetail, type EventWithRole } from '../api.ts'

interface Props {
  detail: CandidateDetail
  event: EventWithRole
  canOperate: boolean
  onChanged: () => Promise<void>
}

const STATE: Record<AvailabilityEntry['state'], (e: AvailabilityEntry) => string> = {
  open: (e) => `連結 ${deadlineLabel(e.expiresAt)} 前有效`,
  expired: (e) => `連結已過期（${deadlineLabel(e.expiresAt)}）`,
  closed: () => '已離開這個階段，不能再修改',
}

/** Times the candidate picked in each time survey stage; operators can copy or resend the link. */
export function AvailabilitySection({ detail, event, canOperate, onChanged }: Props) {
  const { candidate } = detail
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const surveys = event.stages.filter((s) => s.availability)
  const entries = detail.availability.filter((a) => surveys.some((s) => s.id === a.stageId))
  const current = surveys.find((s) => s.id === candidate.stageId)
  // In a survey stage without a link yet (e.g. the stage became a survey later): offer to create one.
  const missing = current && !entries.some((e) => e.stageId === current.id) ? current : null
  if (entries.length === 0 && !missing) return null

  async function resend() {
    setBusy(true)
    try {
      await api.resendAvailability(candidate.id)
      setMessage({ text: '已產生新連結（舊連結失效），信件在「待寄信件」等你確認後寄出' })
      await onChanged()
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : '重新寄送失敗', error: true })
    } finally {
      setBusy(false)
    }
  }
  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      setMessage({ text: '已複製連結' })
    } catch {
      setMessage({ text: `無法自動複製，請手動複製：${link}`, error: true })
    }
  }

  return (
    <section className="panel-sec availability-sec">
      <h3>可面試時間</h3>
      {entries.map((e) => {
        const stage = surveys.find((s) => s.id === e.stageId)!
        const ranges = slotRanges(stage.availability!, e.slots)
        return (
          <div key={e.stageId} className="availability-entry">
            {surveys.length > 1 && <p className="muted small">{stage.name}</p>}
            {!e.submittedAt ? (
              <p className="muted">還沒填寫</p>
            ) : ranges.length === 0 ? (
              <p>都不方便</p>
            ) : (
              <ul className="answer-list">
                {ranges.map((r) => <li key={r.date + r.start}>{dayLabel(r.date)} {r.start}–{r.end}</li>)}
              </ul>
            )}
            <p className={e.state === 'expired' ? 'error small' : 'muted small'}>{STATE[e.state](e)}</p>
            {canOperate && e.stageId === candidate.stageId && (
              <div className="row">
                {e.link && e.state === 'open' && <button className="btn" onClick={() => copy(e.link!)}>複製連結</button>}
                <button className="btn" onClick={resend} disabled={busy}>重新寄送連結</button>
              </div>
            )}
          </div>
        )
      })}
      {missing && (
        <div className="availability-entry">
          <p className="muted">還沒有填寫連結。</p>
          {canOperate && <button className="btn" onClick={resend} disabled={busy}>產生連結並寄信</button>}
        </div>
      )}
      {message && <p className={message.error ? 'error small' : 'notice small'} role="status">{message.text}</p>}
    </section>
  )
}

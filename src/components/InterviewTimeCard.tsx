import { useState } from 'react'
import { Link } from 'react-router-dom'
import { dayLabel } from '../../shared/availability.ts'
import { formatSlot, type RoleInterview, type SlotTally } from '../../shared/interviewSchedule.ts'
import { findRole } from '../../shared/roles.ts'
import type { Candidate } from '../../shared/types.ts'
import { api, type EventWithRole, type InterviewOverview } from '../api.ts'
import { useSession } from '../auth.tsx'
import { useAsync } from '../useAsync.ts'

/** Where a role's interviewers tick their times (MIN-98): the review page, one answer per role. */
export const reviewPath = (eventId: string, roleId?: string) => `/events/${eventId}/review${roleId ? `?role=${roleId}` : ''}`

/**
 * In the applicant panel (operators' board): the times moved to the review page, so interviewers of this applicant's
 * role get a link there instead of the picker.
 */
export function InterviewTimeLink({ event, candidate }: { event: EventWithRole; candidate: Pick<Candidate, 'roleId'> }) {
  const { user } = useSession()
  const role = findRole(event, candidate.roleId)
  if (!role?.interviewerIds.includes(user.id)) return null
  return (
    <section className="panel-sec interview-time" aria-label={`${role.name}面試時間`}>
      <p className="small">
        你是{role.name}的面試官。可以面試的時段改到<Link to={reviewPath(event.id, role.id)}>「我的面試」頁</Link>填，每個角色填一次就好。
      </p>
    </section>
  )
}

/** Top of the review page: the interviewer ticks which of the role's candidate times they can make. */
export function RoleTimeCard({ eventId, roleId }: { eventId: string; roleId: string }) {
  const q = useAsync(() => api.interviews(eventId), [eventId])
  if (q.error) return <p className="error small">{q.error}</p>
  const entry = q.data?.roles.find((r) => r.role.id === roleId)
  if (!q.data || !entry || entry.mySlots === null) return null
  return <TimeForm key={entry.role.id} eventId={eventId} overview={q.data} entry={entry} onSaved={q.reload} />
}

function TimeForm({ eventId, overview, entry, onSaved }: { eventId: string; overview: InterviewOverview; entry: RoleInterview; onSaved: () => Promise<void> }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(entry.mySlots ?? []))
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const field = overview.field ?? undefined
  const options = entry.tally.filter((s) => s.candidateIds.length > 0)
  const days = [...new Set(options.map((s) => s.date))]
  const confirmed = entry.schedule.time ? formatSlot(field, entry.schedule.time) : ''
  const total = entry.candidates.length

  function toggle(id: string) {
    setMsg(null)
    setPicked((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function save() {
    try {
      await api.saveMySlots(eventId, entry.role.id, [...picked])
      setMsg({ kind: 'ok', text: '已儲存你可以的時間' })
      await onSaved()
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : '儲存失敗' })
    }
  }

  return (
    <section className="review-card interview-time" aria-label={`${entry.role.name}面試時間`}>
      <h3>
        {entry.role.name}的面試時間
        {confirmed && <span className="muted small">　已確認：{confirmed}</span>}
      </h3>
      <p className="muted small">勾出所有你可以面試的時段，每個角色填一次就好；數字是這個時段可以的報名者人數（共 {total} 位）。</p>
      {!overview.field && <p className="muted small">還沒有設定排面試時間用的「可面試時段」題，請聯絡招募負責人。</p>}
      {overview.field && options.length === 0 && <p className="muted small">這個角色的報名者還沒有填可面試時段。</p>}
      {days.map((d) => (
        <fieldset key={d} className="slot-day">
          <legend>{dayLabel(d)}</legend>
          {options.filter((s) => s.date === d).map((s) => <SlotCheck key={s.id} slot={s} checked={picked.has(s.id)} onToggle={() => toggle(s.id)} />)}
        </fieldset>
      ))}
      {options.length > 0 && (
        <div>
          <button className="btn primary" onClick={save}>儲存我可以的時間</button>
          <span className="muted small score-hint">已勾 {options.filter((s) => picked.has(s.id)).length} 個時段</span>
        </div>
      )}
      {msg && <p className={msg.kind === 'ok' ? 'notice small' : 'error small'}>{msg.text}</p>}
    </section>
  )
}

function SlotCheck({ slot, checked, onToggle }: { slot: SlotTally; checked: boolean; onToggle: () => void }) {
  return (
    <label className={`slot-check${checked ? ' on' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span>{slot.start}–{slot.end}</span>
      <span className="slot-count" aria-label={`${slot.candidateIds.length} 位報名者可以`}>{slot.candidateIds.length} 人</span>
    </label>
  )
}

import { useEffect, useState } from 'react'
import { formatSlotRanges, generateSlots } from '../../shared/availability.ts'
import { formatSlot, type RoleInterview, type SlotTally } from '../../shared/interviewSchedule.ts'
import { api, type InterviewOverview } from '../api.ts'
import { useAsync } from '../useAsync.ts'

interface Props {
  eventId: string
  onSelect: (candidateId: string) => void
  /** Changes whenever the candidate list reloads, so counts stay current. */
  refreshKey?: unknown
}

type Field = NonNullable<InterviewOverview['field']>

/** Operator view: one interview time per role (system suggests, operator confirms) and individual times for the rest. */
export function InterviewPlanPage({ eventId, onSelect, refreshKey }: Props) {
  const { data, error, reload } = useAsync(() => api.interviews(eventId), [eventId])
  useEffect(() => {
    if (refreshKey) void reload()
  }, [refreshKey, reload])
  if (error) return <p className="error">{error}</p>
  if (!data) return null
  if (data.roles.length === 0) return <p className="empty">這場招募還沒有設定角色。到「設定」新增角色並指定面試官後，就能在這裡排面試時間。</p>
  if (!data.field) {
    return <p className="empty">還沒有排面試時間用的「可面試時段」題。到「設定」的報名表新增一題（有多題時在「招募角色」選要用哪一題）。</p>
  }
  const field = data.field
  return (
    <div className="interview-plan">
      <p className="muted small">時段取自報名表的「{field.label}」，台灣時間。每個角色的報名者一起面試；確認後，把人選拉到面試階段時換關信會帶入這個時間。</p>
      {data.roles.map((r) => <RolePlan key={r.role.id} eventId={eventId} field={field} entry={r} onSelect={onSelect} onChanged={reload} />)}
    </div>
  )
}

const countLabel = (s: SlotTally, total: number) => `報名者 ${s.candidateIds.length}/${total}・面試官 ${s.interviewerIds.length}`

interface RoleProps {
  eventId: string
  field: Field
  entry: RoleInterview
  onSelect: (id: string) => void
  onChanged: () => Promise<void>
}

function RolePlan({ eventId, field, entry, onSelect, onChanged }: RoleProps) {
  const total = entry.candidates.length
  const bySlot = new Map(entry.tally.map((s) => [s.id, s]))
  const suggestion = entry.suggestion ? bySlot.get(entry.suggestion) : undefined
  const confirmed = entry.schedule.time
  const [choice, setChoice] = useState(confirmed ?? entry.suggestion ?? '')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const choices = entry.tally.filter((s) => s.candidateIds.length > 0 || s.interviewerIds.length > 0 || s.id === confirmed)

  async function confirm(time: string | null) {
    try {
      await api.confirmTime(eventId, entry.role.id, time)
      setMsg({ kind: 'ok', text: time ? `已確認面試時間：${formatSlot(field, time)}` : '已取消確認' })
      await onChanged()
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : '儲存失敗' })
    }
  }

  return (
    <section className="role-plan" aria-label={`${entry.role.name}面試安排`}>
      <header className="role-plan-head">
        <h2>{entry.role.name}</h2>
        <span className="muted small">{total} 位報名者</span>
      </header>
      <p className="small">
        面試官：
        {entry.interviewers.length === 0 && <span className="error">還沒指定，請到「設定」的招募角色指定</span>}
        {entry.interviewers.map((i, n) => (
          <span key={i.id}>
            {n > 0 && '、'}
            {i.name}
            <span className={i.filled ? 'muted' : 'warn-text'}>（{i.filled ? '已填時間' : '還沒填時間'}）</span>
          </span>
        ))}
      </p>
      <div className="suggest-box">
        <strong>系統建議</strong>
        {suggestion ? (
          <span>
            {formatSlot(field, suggestion.id)}
            <span className="muted small">　{countLabel(suggestion, total)}</span>
          </span>
        ) : (
          <span className="muted small">還沒有建議：需要至少 1 位面試官填時間，而且那個時段有報名者可以。</span>
        )}
      </div>
      <div className="row confirm-row">
        <label className="field">
          <span>面試時間</span>
          <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label={`${entry.role.name}面試時間`}>
            <option value="">請選擇時段</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {formatSlot(field, s.id)}　{countLabel(s, total)}{s.id === entry.suggestion ? '（建議）' : ''}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" disabled={!choice || choice === confirmed} onClick={() => confirm(choice)}>確認面試時間</button>
        {confirmed && <button className="link-btn" onClick={() => confirm(null)}>取消確認</button>}
      </div>
      {confirmed ? (
        <p className="notice small">已確認：{formatSlot(field, confirmed)}</p>
      ) : (
        <p className="muted small">還沒確認。確認前，換關信的 {'{{interviewTime}}'} 會是空白。</p>
      )}
      {msg && <p className={msg.kind === 'ok' ? 'notice small' : 'error small'} role="status">{msg.text}</p>}
      {confirmed && <Unavailable eventId={eventId} field={field} entry={entry} onSelect={onSelect} onChanged={onChanged} />}
    </section>
  )
}

function Unavailable({ eventId, field, entry, onSelect, onChanged }: RoleProps) {
  const [error, setError] = useState<string | null>(null)
  const all = field.availability ? generateSlots(field.availability) : []
  if (entry.unavailable.length === 0) return <p className="muted small">所有報名者都可以參加這個時間。</p>

  async function setTime(candidateId: string, time: string) {
    setError(null)
    try {
      await api.setIndividualTime(eventId, entry.role.id, candidateId, time || null)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
    }
  }

  return (
    <div className="unavailable">
      <h3>排不進去的報名者（{entry.unavailable.length}）</h3>
      <p className="muted small">這些人沒有勾這個時段。可以替他另外設一個個別時間，換關信會改帶入個別時間。</p>
      <table className="table">
        <thead>
          <tr><th>姓名</th><th>他可以的時段</th><th>個別時間</th></tr>
        </thead>
        <tbody>
          {entry.unavailable.map((c) => {
            const own = new Set(c.slots)
            return (
              <tr key={c.id}>
                <td><button className="link-btn" onClick={() => onSelect(c.id)}>{c.name}</button></td>
                <td className="small">{field.availability && c.slots.length > 0 ? formatSlotRanges(field.availability, c.slots) : <span className="muted">沒有填</span>}</td>
                <td>
                  <select aria-label={`${c.name}的個別時間`} value={c.individual ?? ''} onChange={(e) => void setTime(c.id, e.target.value)}>
                    <option value="">不另外安排</option>
                    {c.slots.length > 0 && (
                      <optgroup label="他可以的時段">
                        {all.filter((s) => own.has(s.id)).map((s) => <option key={s.id} value={s.id}>{formatSlot(field, s.id)}</option>)}
                      </optgroup>
                    )}
                    <optgroup label="其他時段">
                      {all.filter((s) => !own.has(s.id)).map((s) => <option key={s.id} value={s.id}>{formatSlot(field, s.id)}</option>)}
                    </optgroup>
                  </select>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

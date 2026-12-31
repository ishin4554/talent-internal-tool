import { useEffect, useState } from 'react'
import { dayLabel, dayTimes, deadlineLabel, type NotSubmitted, slotRanges, surveyDays } from '../../shared/availability.ts'
import { api, type StageAvailability } from '../api.ts'
import { DayHeader } from '../components/SlotPicker.tsx'
import { useAsync } from '../useAsync.ts'

interface Props {
  eventId: string
  onSelect: (candidateId: string) => void
  /** Changes whenever the candidate list reloads (e.g. a link was resent from the panel), so counts stay current. */
  refreshKey?: unknown
}

const REASON: Record<NotSubmitted['reason'], (n: NotSubmitted) => string> = {
  'no-link': () => '還沒有連結（打開人選後可以產生並寄出）',
  pending: (n) => `等待填寫，${'expiresAt' in n ? deadlineLabel(n.expiresAt) : ''} 截止`,
  expired: (n) => `連結已過期（${'expiresAt' in n ? deadlineLabel(n.expiresAt) : ''}），可以重新寄送`,
}

/** Operator view of one event's time surveys: who can make each slot, each person's times, and who hasn't answered. */
export function AvailabilityStatsPage({ eventId, onSelect, refreshKey }: Props) {
  const { data, error, reload } = useAsync(() => api.availability(eventId), [eventId])
  useEffect(() => {
    if (refreshKey) void reload()
  }, [refreshKey, reload])
  const [stageId, setStageId] = useState<string | null>(null)
  if (error) return <p className="error">{error}</p>
  if (!data) return null
  if (data.length === 0) {
    return <p className="empty">還沒有時間調查階段。可以到「設定」把一個狀態的類型改成「時間調查」。</p>
  }
  const current = data.find((s) => s.stageId === stageId) ?? data[0]
  return (
    <div className="availability-stats">
      {data.length > 1 && (
        <label className="inline">
          調查
          <select value={current.stageId} onChange={(e) => setStageId(e.target.value)} aria-label="選擇時間調查">
            {data.map((s) => <option key={s.stageId} value={s.stageId}>{s.name}</option>)}
          </select>
        </label>
      )}
      <StageStats key={current.stageId} stage={current} onSelect={onSelect} />
    </div>
  )
}

function StageStats({ stage, onSelect }: { stage: StageAvailability; onSelect: (id: string) => void }) {
  const { survey, summary } = stage
  const [slotId, setSlotId] = useState<string | null>(null)
  const days = surveyDays(survey)
  const times = dayTimes(survey)
  const byId = new Map(summary.slots.map((s) => [s.id, s]))
  const names = new Map([...summary.respondents.map((r) => [r.candidateId, r.name] as const)])
  const picked = slotId ? byId.get(slotId) : undefined

  return (
    <>
      <p className="stats-line">
        <strong>{summary.respondents.length}</strong> 人已填，<strong>{summary.notSubmitted.length}</strong> 人還沒填
        <span className="muted small">　時段為台灣時間，每格 {survey.slotMinutes} 分鐘</span>
      </p>
      <div className="heat-layout">
        <section aria-label="熱度表">
          <h2>每個時段可以參加的人數</h2>
          <div className="slot-scroll">
            <table className="slot-grid heat">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">時間</span></th>
                  {days.map((d) => <DayHeader key={d} date={d} />)}
                </tr>
              </thead>
              <tbody>
                {times.map((t) => (
                  <tr key={t}>
                    <th scope="row">{t}</th>
                    {days.map((d) => {
                      const s = byId.get(`${d}T${t}`)!
                      const n = s.candidateIds.length
                      const level = summary.maxCount > 0 ? n / summary.maxCount : 0
                      return (
                        <td key={s.id}>
                          <button
                            type="button"
                            className={`slot${slotId === s.id ? ' on' : ''}${level > 0.6 ? ' hot' : ''}`}
                            style={{ ['--heat' as string]: level }}
                            aria-label={`${dayLabel(d)} ${t}，${n} 人`}
                            aria-pressed={slotId === s.id}
                            onClick={() => setSlotId(slotId === s.id ? null : s.id)}
                          >
                            {n > 0 ? n : ''}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">顏色越深代表越多人可以；點格子看是哪些人。</p>
        </section>
        <aside className="heat-detail" aria-live="polite">
          {picked ? (
            <>
              <h3>{dayLabel(picked.date)} {picked.start}–{picked.end}</h3>
              <p>{picked.candidateIds.length} 人可以</p>
              <ul className="name-list">
                {picked.candidateIds.map((id) => (
                  <li key={id}><button className="link-btn inline-link" onClick={() => onSelect(id)}>{names.get(id)}</button></li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">點左邊的格子，這裡會列出那個時段可以參加的人。</p>
          )}
        </aside>
      </div>

      <section className="stats-sec">
        <h2>還沒填（{summary.notSubmitted.length}）</h2>
        {summary.notSubmitted.length === 0 ? (
          <p className="muted">目前在這個階段的人都填了。</p>
        ) : (
          <ul className="people">
            {summary.notSubmitted.map((n) => (
              <li key={n.candidateId}>
                <button className="link-btn inline-link" onClick={() => onSelect(n.candidateId)}>{n.name}</button>
                <span className={n.reason === 'pending' ? 'muted small' : 'error small'}>{REASON[n.reason](n)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stats-sec">
        <h2>每個人可以的時段（{summary.respondents.length}）</h2>
        {summary.respondents.length === 0 ? (
          <p className="muted">還沒有人填寫。</p>
        ) : (
          <ul className="people">
            {summary.respondents.map((r) => {
              const ranges = slotRanges(survey, r.slots)
              return (
                <li key={r.candidateId}>
                  <button className="link-btn inline-link" onClick={() => onSelect(r.candidateId)}>{r.name}</button>
                  {!r.inStage && <span className="tag">已離開此階段</span>}
                  <span className="small">
                    {ranges.length === 0 ? '都不方便' : ranges.map((x) => `${dayLabel(x.date)} ${x.start}–${x.end}`).join('、')}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}

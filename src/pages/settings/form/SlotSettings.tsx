import { availabilityIssues, dayLabel, dayTimes, SLOT_MINUTES, surveyDays } from '../../../../shared/availability.ts'
import type { AvailabilityConfig, FormField } from '../../../../shared/types.ts'

interface Props {
  field: FormField & { availability: AvailabilityConfig }
  onChange: (f: FormField) => void
}

/** One-line summary for the collapsed card: "1/18（一）– 1/22（五），19:00–22:00，每格 30 分鐘". */
export function slotSummary(c: AvailabilityConfig): string {
  const days = surveyDays(c)
  if (days.length === 0) return '日期範圍不正確'
  const range = days.length === 1 ? dayLabel(days[0]) : `${dayLabel(days[0])}– ${dayLabel(days.at(-1)!)}`
  return `${range}，${c.dayStart}–${c.dayEnd}，每格 ${c.slotMinutes} 分鐘`
}

/** Time question settings: which days and times applicants can pick from (Taiwan time). */
export function SlotSettings({ field: f, onChange }: Props) {
  const c = f.availability
  const set = (patch: Partial<AvailabilityConfig>) => onChange({ ...f, availability: { ...c, ...patch } })
  const issues = availabilityIssues(f.label, c)
  const days = surveyDays(c).length
  const perDay = dayTimes(c).length

  return (
    <div className="survey-settings" role="group" aria-label="時段設定">
      <div className="survey-grid">
        <label className="field">
          <span>開始日期</span>
          <input type="date" value={c.startDate} onChange={(e) => set({ startDate: e.target.value })} />
        </label>
        <label className="field">
          <span>結束日期</span>
          <input type="date" value={c.endDate} min={c.startDate} onChange={(e) => set({ endDate: e.target.value })} />
        </label>
        <label className="field">
          <span>每天從</span>
          <input type="time" step={900} value={c.dayStart} onChange={(e) => set({ dayStart: e.target.value })} />
        </label>
        <label className="field">
          <span>到</span>
          <input type="time" step={900} value={c.dayEnd} onChange={(e) => set({ dayEnd: e.target.value })} />
        </label>
        <label className="field">
          <span>每格長度</span>
          <select value={c.slotMinutes} onChange={(e) => set({ slotMinutes: Number(e.target.value) })}>
            {SLOT_MINUTES.map((m) => <option key={m} value={m}>{m} 分鐘</option>)}
          </select>
        </label>
      </div>
      {issues.length > 0 ? (
        <ul className="error small">{issues.map((m) => <li key={m}>{m}</li>)}</ul>
      ) : (
        <p className="small survey-count">共 {days} 天 × 每天 {perDay} 格 = <strong>{days * perDay}</strong> 個時段（台灣時間）</p>
      )}
      <p className="muted small">報名者在格子上勾選可以面試的時段。結果會在「時間調查」分頁統計。已有人報名後改時段，不在新範圍內的舊答案不會列入統計。</p>
    </div>
  )
}

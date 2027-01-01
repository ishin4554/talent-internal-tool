import { availabilityIssues, dayTimes, SLOT_MINUTES, surveyDays } from '../../../../shared/availability.ts'
import type { AvailabilityConfig, Stage } from '../../../../shared/types.ts'
import type { Flow } from './ops.ts'
import type { Selection } from './WorkflowCanvas.tsx'

interface Props {
  flow: Flow
  stage: Stage & { availability: AvailabilityConfig }
  onChange: (next: AvailabilityConfig) => void
  onSelect: (s: Selection) => void
}

const LINK_VAR = '{{availabilityLink}}'

/** Time survey settings: which days and times applicants can pick, and how long their link lasts. */
export function AvailabilitySettings({ flow, stage, onChange, onSelect }: Props) {
  const c = stage.availability
  const set = (patch: Partial<AvailabilityConfig>) => onChange({ ...c, ...patch })
  const issues = availabilityIssues({ ...stage, criteria: [] })
  const days = surveyDays(c).length
  const perDay = dayTimes(c).length
  const name = new Map(flow.stages.map((s) => [s.id, s.name || '（未命名）']))
  const incoming = flow.transitions.filter((t) => t.to === stage.id)
  const withLink = (t: Flow['transitions'][number]) => t.actions.some((a) => a.body.includes(LINK_VAR) || a.subject.includes(LINK_VAR))

  return (
    <div className="survey-settings" role="group" aria-label="時間調查設定">
      <h4>時間調查</h4>
      <p className="muted small">人選進到這個狀態時，會產生一個專屬連結，讓他不用登入就能勾選可以面試的時段。時間都是台灣時間。</p>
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
        <label className="field">
          <span>連結有效天數</span>
          <input type="number" min={1} max={60} value={c.linkTtlDays} onChange={(e) => set({ linkTtlDays: Number(e.target.value) })} />
        </label>
      </div>
      {issues.length > 0 ? (
        <ul className="error small">{issues.map((m) => <li key={m}>{m}</li>)}</ul>
      ) : (
        <p className="small survey-count">共 {days} 天 × 每天 {perDay} 格 = <strong>{days * perDay}</strong> 個時段</p>
      )}
      <p className="muted small">
        連結會在寄出那天加上有效天數的 23:59 失效；在人選詳細資料可以重新寄送。截止前報名者可以回來修改。
      </p>

      <h4>把連結放進信裡</h4>
      <p className="muted small">
        在切換到這裡的寄信內容加上 <code>{LINK_VAR}</code>（連結）和 <code>{'{{availabilityDeadline}}'}</code>（截止時間）。
      </p>
      {incoming.length === 0 ? (
        <p className="muted small">還沒有切換會進到這個狀態。</p>
      ) : (
        <ul className="wf-links">
          {incoming.map((t) => (
            <li key={t.id}>
              <button className="link-btn" onClick={() => onSelect({ kind: 'transition', id: t.id })}>{name.get(t.from)} →</button>
              <span className={withLink(t) ? 'notice small' : 'error small'}>{withLink(t) ? '信裡有連結' : '信裡還沒有連結'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { dayLabel, deadlineLabel, slotRanges } from '../../shared/availability.ts'
import { api } from '../api.ts'
import { SlotPicker } from '../components/SlotPicker.tsx'
import { useAsync } from '../useAsync.ts'

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
const savedTime = (iso: string) => new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Public page behind an applicant's private link: pick the times you can interview. No login. */
export function AvailabilityFormPage() {
  const { token = '' } = useParams()
  const { data, error, setData } = useAsync(() => api.publicAvailability(token), [token])
  const [picked, setPicked] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  if (error) {
    return (
      <div className="apply availability-page">
        <h1>面試時間調查</h1>
        <p className="empty" role="alert">{error}</p>
      </div>
    )
  }
  if (!data) return null
  const value = picked ?? data.slots
  const dirty = !sameSet(value, data.slots)
  const ranges = slotRanges(data.survey, value)

  async function save() {
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await api.saveAvailability(token, value)
      setData({ ...data!, slots: saved.slots, submittedAt: saved.submittedAt })
      setPicked(null)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '儲存失敗，請再試一次')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="apply availability-page">
      <p className="apply-role">{data.event}</p>
      <h1>面試時間調查</h1>
      <p>
        {data.name} 你好，請勾選<strong>所有</strong>你可以參加面試的時段（台灣時間）。
        <br />
        <span className="muted small">{deadlineLabel(data.expiresAt)} 前都可以回到這個連結修改。</span>
      </p>
      <p className="muted small slot-hint">點一下選取或取消；按住拖曳可以一次選一整塊。</p>
      <SlotPicker survey={data.survey} value={value} onChange={setPicked} disabled={saving} />

      <section className="slot-summary" aria-live="polite">
        <h2>你選的時段</h2>
        {ranges.length === 0 ? (
          <p className="muted">還沒有選任何時段。如果都不方便，也可以直接送出，招募組會再跟你聯絡。</p>
        ) : (
          <ul>
            {ranges.map((r) => <li key={r.date + r.start}>{dayLabel(r.date)} {r.start}–{r.end}</li>)}
          </ul>
        )}
      </section>

      <div className="slot-actions">
        <button className="btn primary" type="button" onClick={save} disabled={saving || (!dirty && data.submittedAt !== null)}>
          {saving ? '儲存中…' : data.submittedAt ? '儲存修改' : '送出'}
        </button>
        {saveError && <p className="error" role="alert">{saveError}</p>}
        {!saveError && dirty && data.submittedAt && <p className="muted small">有修改還沒儲存</p>}
        {!saveError && !dirty && data.submittedAt && (
          <p className="notice" role="status">已儲存（{savedTime(data.submittedAt)}），謝謝你！</p>
        )}
      </div>
    </div>
  )
}

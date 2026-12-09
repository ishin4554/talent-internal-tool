import type { EventInput } from '../../../shared/eventConfig.ts'
import type { EventStatus } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'

export function BasicInfo({ draft, patch }: { draft: EventInput; patch: Patch }) {
  return (
    <section className="settings-sec">
      <h2>招募內容</h2>
      <div className="grid-2">
        <label className="field">
          <span>事件名稱</span>
          <input value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
        </label>
        <label className="field">
          <span>要招募誰</span>
          <input value={draft.targetRole} placeholder="例如：第九屆引水人（mentor）" onChange={(e) => patch({ targetRole: e.target.value })} />
        </label>
        <label className="field">
          <span>招募人數</span>
          <input type="number" min={1} value={draft.headcount} onChange={(e) => patch({ headcount: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>報名狀態</span>
          <select value={draft.status} onChange={(e) => patch({ status: e.target.value as EventStatus })}>
            <option value="draft">草稿（報名表不公開）</option>
            <option value="open">報名中</option>
            <option value="closed">已結束（報名表關閉）</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>JD</span>
        <textarea rows={6} value={draft.jd} onChange={(e) => patch({ jd: e.target.value })} />
      </label>
    </section>
  )
}

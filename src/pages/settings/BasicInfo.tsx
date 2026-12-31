import type { ReactNode } from 'react'
import type { EventInput } from '../../../shared/eventConfig.ts'
import type { EventStatus } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'

interface Props {
  draft: EventInput
  patch: Patch
  /** field name → error message, shown under the field */
  errors?: Record<string, string>
}

/** Error text sits outside the label (so it stays out of the input's name) and is linked with aria-describedby. */
function Field({ label, errorId, error, children }: { label: string; errorId?: string; error?: string; children: ReactNode }) {
  return (
    <div className="field-wrap">
      <label className="field">
        <span>{label}</span>
        {children}
      </label>
      {error && <p className="field-error" id={errorId}>{error}</p>}
    </div>
  )
}

const invalidProps = (error: string | undefined, id: string) =>
  error ? { 'aria-invalid': true as const, 'aria-describedby': id } : {}

export function BasicInfo({ draft, patch, errors = {} }: Props) {
  return (
    <section className="settings-sec">
      <h2>招募內容</h2>
      <div className="grid-2">
        <Field label="事件名稱" error={errors.title} errorId="err-title">
          <input value={draft.title} {...invalidProps(errors.title, 'err-title')} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <Field label="要招募誰">
          <input value={draft.targetRole} placeholder="例如：第九屆引水人（mentor）" onChange={(e) => patch({ targetRole: e.target.value })} />
        </Field>
        <Field label="招募人數" error={errors.headcount} errorId="err-headcount">
          <input
            type="number"
            min={1}
            value={draft.headcount}
            {...invalidProps(errors.headcount, 'err-headcount')}
            onChange={(e) => patch({ headcount: Number(e.target.value) })}
          />
        </Field>
        <Field label="報名狀態">
          <select value={draft.status} onChange={(e) => patch({ status: e.target.value as EventStatus })}>
            <option value="draft">草稿（報名表不公開）</option>
            <option value="open">報名中</option>
            <option value="closed">已結束（報名表關閉）</option>
          </select>
        </Field>
      </div>
      <Field label="JD">
        <textarea rows={6} value={draft.jd} onChange={(e) => patch({ jd: e.target.value })} />
      </Field>
    </section>
  )
}

import { useState } from 'react'
import type { EventInput } from '../../../shared/eventConfig.ts'
import type { FieldType, FormField } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'

const TYPE_LABEL: Record<FieldType, string> = {
  text: '短文字', textarea: '長文字', email: 'Email', url: '網址', number: '數字', select: '單選', checkbox: '勾選',
}
const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))

function nextKey(fields: FormField[]): string {
  let n = fields.length + 1
  while (fields.some((f) => f.key === `q${n}`)) n += 1
  return `q${n}`
}

export function FormBuilder({ draft, patch }: { draft: EventInput; patch: Patch }) {
  const set = (i: number, f: FormField) => patch({ formFields: replaceAt(draft.formFields, i, f) })
  return (
    <section className="settings-sec">
      <h2>報名表</h2>
      <p className="muted small">姓名與 Email 是固定欄位。key 用在名單篩選與信件變數，建立後盡量不要改。</p>
      <div className="form-fields">
        {draft.formFields.map((f, i) => (
          <div key={i} className="row form-field-row">
            <input aria-label="欄位名稱" value={f.label} onChange={(e) => set(i, { ...f, label: e.target.value })} />
            <input aria-label="key" className="key" value={f.key} disabled={f.system} onChange={(e) => set(i, { ...f, key: e.target.value })} />
            <select aria-label="類型" value={f.type} disabled={f.system} onChange={(e) => set(i, { ...f, type: e.target.value as FieldType, options: e.target.value === 'select' ? (f.options ?? ['選項 1']) : undefined })}>
              {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <label className="inline">
              <input type="checkbox" checked={f.required} disabled={f.system} onChange={(e) => set(i, { ...f, required: e.target.checked })} />
              必填
            </label>
            {!f.system && <button className="link-btn danger" onClick={() => patch({ formFields: draft.formFields.filter((_, j) => j !== i) })}>刪除</button>}
            {f.type === 'select' && (
              <OptionsInput key={f.key} options={f.options ?? []} onCommit={(options) => set(i, { ...f, options })} />
            )}
          </div>
        ))}
      </div>
      <button className="btn" onClick={() => patch({ formFields: [...draft.formFields, { key: nextKey(draft.formFields), label: '新問題', type: 'text', required: false }] })}>
        新增欄位
      </button>
    </section>
  )
}

/** Free-typing text box; options are parsed on blur so commas are not swallowed mid-typing. */
function OptionsInput({ options, onCommit }: { options: string[]; onCommit: (o: string[]) => void }) {
  const [text, setText] = useState(options.join(', '))
  return (
    <input
      aria-label="選項"
      className="options"
      placeholder="選項以逗號分隔"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onCommit(text.split(/[,，]/).map((s) => s.trim()).filter(Boolean))}
    />
  )
}

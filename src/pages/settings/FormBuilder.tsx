import { useState } from 'react'
import type { EventInput } from '../../../shared/eventConfig.ts'
import { changeFieldType } from '../../../shared/form.ts'
import { type FieldType, type FormField, OPTION_TYPES } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'

const TYPE_LABEL: Record<FieldType, string> = {
  text: '短文字',
  textarea: '長文字',
  email: 'Email',
  url: '網址',
  number: '數字',
  select: '下拉選單',
  radio: '單選（選項按鈕）',
  checkbox: '單一勾選',
  checkboxes: '多選（核取方塊）',
  section: '區段標題',
}
const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))

function nextKey(fields: FormField[]): string {
  let n = fields.length + 1
  while (fields.some((f) => f.key === `q${n}`)) n += 1
  return `q${n}`
}

export function FormBuilder({ draft, patch, errorRows }: { draft: EventInput; patch: Patch; errorRows?: ReadonlyMap<number, string> }) {
  const set = (i: number, f: FormField) => patch({ formFields: replaceAt(draft.formFields, i, f) })
  return (
    <section className="settings-sec">
      <h2>報名表</h2>
      <p className="muted small">
        姓名與 Email 是固定欄位。key 用在名單篩選與信件變數，建立後盡量不要改。說明文字支援 **粗體**、「- 」開頭的清單、單獨一行「---」分隔線。
      </p>
      <div className="form-fields">
        {draft.formFields.map((f, i) => (
          <FieldRow key={i} field={f} error={errorRows?.get(i)} onChange={(next) => set(i, next)} onRemove={() => patch({ formFields: draft.formFields.filter((_, j) => j !== i) })} />
        ))}
      </div>
      <button className="btn" onClick={() => patch({ formFields: [...draft.formFields, { key: nextKey(draft.formFields), label: '新問題', type: 'text', required: false }] })}>
        新增欄位
      </button>
    </section>
  )
}

function FieldRow({ field: f, error, onChange, onRemove }: { field: FormField; error?: string; onChange: (f: FormField) => void; onRemove: () => void }) {
  const isSection = f.type === 'section'
  return (
    <div className={`row form-field-row${isSection ? ' is-section' : ''}${error ? ' has-error' : ''}`} tabIndex={error ? -1 : undefined}>
      <input aria-label={isSection ? '區段標題' : '欄位名稱'} value={f.label} onChange={(e) => onChange({ ...f, label: e.target.value })} />
      <input aria-label="key" className="key" value={f.key} disabled={f.system} onChange={(e) => onChange({ ...f, key: e.target.value })} />
      <select aria-label="類型" value={f.type} disabled={f.system} onChange={(e) => onChange(changeFieldType(f, e.target.value as FieldType))}>
        {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {!isSection && (
        <label className="inline">
          <input type="checkbox" checked={f.required} disabled={f.system} onChange={(e) => onChange({ ...f, required: e.target.checked })} />
          必填
        </label>
      )}
      {f.type === 'checkboxes' && (
        <label className="inline">
          <input type="checkbox" checked={f.requireAll === true} onChange={(e) => onChange({ ...f, requireAll: e.target.checked || undefined })} />
          必須全部勾選
        </label>
      )}
      {!f.system && <button className="link-btn danger" onClick={onRemove}>刪除</button>}
      <textarea
        aria-label={isSection ? '區段說明' : '題目說明'}
        className="field-desc"
        rows={isSection ? 3 : 1}
        placeholder={isSection ? '區段說明（選填）' : '題目說明（選填）'}
        value={f.description ?? ''}
        onChange={(e) => onChange({ ...f, description: e.target.value || undefined })}
      />
      {error && <p className="field-error">{error}</p>}
      {OPTION_TYPES.includes(f.type) && (
        <OptionsInput key={`${f.key}-${f.type}`} options={f.options ?? []} onCommit={(options) => onChange({ ...f, options })} />
      )}
    </div>
  )
}

/** One option per line (options may contain commas); parsed on blur so typing is never interrupted. */
function OptionsInput({ options, onCommit }: { options: string[]; onCommit: (o: string[]) => void }) {
  const [text, setText] = useState(options.join('\n'))
  return (
    <textarea
      aria-label="選項"
      className="options"
      rows={Math.min(Math.max(options.length, 2), 10)}
      placeholder="一行一個選項"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onCommit(text.split('\n').map((s) => s.trim()).filter(Boolean))}
    />
  )
}

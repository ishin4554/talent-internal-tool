import type { DragEvent, KeyboardEvent } from 'react'
import { ROLE_FIELD_KEY } from '../../../../shared/roles.ts'
import { changeFieldType } from '../../../../shared/form.ts'
import { type FieldType, type FormField, OPTION_TYPES } from '../../../../shared/types.ts'
import { optionMarker, TYPE_META, typeMeta } from './fieldMeta.ts'
import type { NewFieldKind } from './formOps.ts'
import { OptionsEditor } from './OptionsEditor.tsx'
import { SlotSettings, slotSummary } from './SlotSettings.tsx'

export interface CardDrag {
  dragging: boolean
  dropEdge: 'before' | 'after' | null
  onHandleDragStart: (e: DragEvent<HTMLElement>) => void
  onDragEnd: () => void
  onDragOver: (e: DragEvent<HTMLLIElement>) => void
  onDrop: (e: DragEvent<HTMLLIElement>) => void
}

interface Props {
  field: FormField
  index: number
  /** Question number as respondents see it; null for section headings. */
  number: number | null
  total: number
  active: boolean
  error?: string
  keyLocked: boolean
  drag: CardDrag
  onActivate: () => void
  onCollapse: () => void
  onChange: (f: FormField) => void
  onMove: (dir: -1 | 1) => void
  onDuplicate: () => void
  onRemove: () => void
  onInsert: (kind: NewFieldKind) => void
}

export function FieldCard(props: Props) {
  const { field: f, index, number, total, active, error, drag, onActivate, onCollapse, onMove } = props
  const isSection = f.type === 'section'
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    if (e.key === 'Escape' && active) {
      e.preventDefault()
      onCollapse()
      return
    }
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    onMove(e.key === 'ArrowUp' ? -1 : 1)
  }
  const className = [
    'fb-card',
    isSection && 'is-section',
    active && 'is-active',
    error && 'has-error',
    drag.dragging && 'is-dragging',
    drag.dropEdge && `drop-${drag.dropEdge}`,
  ].filter(Boolean).join(' ')

  return (
    <li className={className} data-label={f.label} tabIndex={error ? -1 : undefined} onKeyDown={onKeyDown} onDragOver={drag.onDragOver} onDrop={drag.onDrop}>
      <div className="fb-card-bar">
        {/* Mouse-only affordance; keyboard and screen-reader users reorder with the buttons or Alt+Arrow. */}
        <span
          aria-hidden="true"
          className="fb-handle"
          draggable
          title="拖拉調整順序"
          onDragStart={drag.onHandleDragStart}
          onDragEnd={drag.onDragEnd}
        >⠿</span>
        <span className="fb-pos">{number === null ? '區段' : `第 ${number} 題`}</span>
        <span className="fb-bar-actions">
          <button type="button" className="icon-btn" aria-label={`上移「${f.label}」`} title="上移（Alt＋↑）" disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
          <button type="button" className="icon-btn" aria-label={`下移「${f.label}」`} title="下移（Alt＋↓）" disabled={index === total - 1} onClick={() => onMove(1)}>↓</button>
        </span>
      </div>
      {active ? <CardEditor {...props} /> : <CardPreview field={f} error={error} onActivate={onActivate} />}
    </li>
  )
}

function CardPreview({ field: f, error, onActivate }: { field: FormField; error?: string; onActivate: () => void }) {
  const meta = typeMeta(f.type)
  const options = f.options ?? []
  return (
    <button type="button" className="fb-preview" onClick={onActivate} aria-label={`編輯「${f.label}」`}>
      <span className="fb-preview-head">
        <span className="fb-preview-label">{f.label || '（未命名）'}{f.required && <span className="req" aria-hidden="true">＊</span>}</span>
        <span className="fb-type-chip"><span aria-hidden="true">{meta.icon}</span> {meta.label}</span>
        {f.system && <span className="fb-system">系統欄位</span>}
      </span>
      {f.description && <span className="fb-preview-desc">{f.description}</span>}
      {OPTION_TYPES.includes(f.type) && (
        <span className="fb-preview-options">
          {options.slice(0, 3).map((o, i) => <span key={i}>{optionMarker(f.type, i)} {o}</span>)}
          {options.length > 3 && <span className="muted">⋯ 另外 {options.length - 3} 個選項</span>}
        </span>
      )}
      {f.type === 'availability' && f.availability && <span className="fb-preview-desc">▦ {slotSummary(f.availability)}</span>}
      {error && <span className="field-error">{error}</span>}
    </button>
  )
}

function CardEditor({ field: f, error, keyLocked, onChange, onDuplicate, onRemove, onInsert }: Props) {
  const isSection = f.type === 'section'
  return (
    <div className="fb-editor">
      <div className="fb-editor-top">
        <input className="fb-title" aria-label={isSection ? '區段標題' : '題目'} placeholder={isSection ? '區段標題' : '題目'} value={f.label} onChange={(e) => onChange({ ...f, label: e.target.value })} />
        <select className="fb-type" aria-label="題型" value={f.type} disabled={f.system} onChange={(e) => onChange(changeFieldType(f, e.target.value as FieldType))}>
          {TYPE_META.map((m) => <option key={m.type} value={m.type}>{m.icon}　{m.label}</option>)}
        </select>
      </div>
      {f.system && <p className="fb-system-note"><span className="fb-system">系統欄位</span>每份報名都需要，不能刪除或改題型；題目文字、說明和順序可以改。</p>}
      <textarea
        className="fb-desc"
        aria-label={isSection ? '區段說明' : '說明'}
        rows={isSection ? 3 : 2}
        placeholder={isSection ? '區段說明（選填）' : '說明（選填）'}
        value={f.description ?? ''}
        onChange={(e) => onChange({ ...f, description: e.target.value || undefined })}
      />
      {f.key === ROLE_FIELD_KEY ? (
        <p className="fb-system-note">選項就是「招募角色」的名稱，會跟著角色自動更新：{(f.options ?? []).join('、')}</p>
      ) : (
        OPTION_TYPES.includes(f.type) && <OptionsEditor field={f} onChange={onChange} />
      )}
      {f.type === 'availability' && f.availability && <SlotSettings field={{ ...f, availability: f.availability }} onChange={onChange} />}
      {error && <p className="field-error">{error}</p>}
      <details className="fb-advanced">
        <summary>進階設定</summary>
        <label className="fb-key">
          <span>信件變數名稱（key）</span>
          <input aria-label="信件變數名稱（key）" value={f.key} disabled={f.system || keyLocked} onChange={(e) => onChange({ ...f, key: e.target.value })} />
        </label>
        <p className="muted small">
          {f.system ? '系統欄位的 key 固定。' : keyLocked ? '已有報名資料，key 鎖住以免舊答案對不上題目。' : `在信件裡用 {{${f.key || 'key'}}} 帶入答案；有人報名後就不能再改。`}
        </p>
      </details>
      <div className="fb-toolbar">
        {!f.system && (
          <>
            <button type="button" className="link-btn" onClick={onDuplicate}>複製</button>
            <button type="button" className="link-btn danger" onClick={onRemove}>刪除</button>
            {!isSection && <span className="fb-divider" aria-hidden="true" />}
          </>
        )}
        {f.type === 'checkboxes' && (
          <label className="inline">
            <input type="checkbox" checked={f.requireAll === true} onChange={(e) => onChange({ ...f, requireAll: e.target.checked || undefined })} />
            必須全部勾選
          </label>
        )}
        {!isSection && (
          <label className="fb-switch">
            <span>必填</span>
            <input type="checkbox" role="switch" checked={f.required} disabled={f.system} onChange={(e) => onChange({ ...f, required: e.target.checked })} />
          </label>
        )}
      </div>
      <div className="fb-float" role="toolbar" aria-label="新增">
        <button type="button" className="icon-btn" aria-label="在這題後面新增題目" title="在這題後面新增題目" onClick={() => onInsert('question')}>＋</button>
        <button type="button" className="icon-btn" aria-label="在這題後面新增區段標題" title="在這題後面新增區段標題" onClick={() => onInsert('section')}>§</button>
      </div>
    </div>
  )
}

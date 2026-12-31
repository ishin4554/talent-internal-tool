import { useState } from 'react'
import { RichText } from '../../components/RichText.tsx'

type Mode = 'edit' | 'preview'

/** JD textarea with an 編輯 / 預覽 switch; the preview uses the same renderer as the public apply page. */
export function JdEditor({ value, onChange }: { value: string; onChange: (jd: string) => void }) {
  const [mode, setMode] = useState<Mode>('edit')
  const tab = (m: Mode, label: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{label}</button>
  )
  return (
    <div className="field-wrap">
      <div className="jd-editor-head">
        <label htmlFor="jd-input"><span>JD</span></label>
        <div className="jd-toggle" role="group" aria-label="JD 顯示方式">
          {tab('edit', '編輯')}
          {tab('preview', '預覽')}
        </div>
      </div>
      {mode === 'edit' ? (
        <textarea id="jd-input" rows={10} value={value} aria-describedby="jd-hint" onChange={(e) => onChange(e.target.value)} />
      ) : (
        <div className="jd-preview" aria-label="JD 預覽">
          {value.trim() ? <RichText className="jd-preview-body" text={value} /> : <p className="muted">還沒有內容。</p>}
        </div>
      )}
      <p className="jd-hint" id="jd-hint">
        支援 Markdown：<code># 標題</code>、<code>**粗體**</code>、<code>*斜體*</code>、<code>~~刪除線~~</code>、<code>- 清單</code>（前面空兩格是子項目）、
        <code>1. 編號</code>、<code>[文字](https://…)</code>、<code>&gt; 引用</code>、<code>---</code> 分隔線。連結會開新分頁。
      </p>
    </div>
  )
}

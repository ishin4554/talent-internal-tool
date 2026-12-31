import { useEffect, useRef, useState } from 'react'
import type { FormField } from '../../../../shared/types.ts'
import { optionMarker } from './fieldMeta.ts'
import { addOption, moveOption, removeOption, setOption } from './formOps.ts'

/** One row per option; Enter adds the next option, like Google Forms. */
export function OptionsEditor({ field, onChange }: { field: FormField; onChange: (f: FormField) => void }) {
  const options = field.options ?? []
  const listRef = useRef<HTMLOListElement>(null)
  const [focusIndex, setFocusIndex] = useState<number | null>(null)

  useEffect(() => {
    if (focusIndex === null) return
    const input = listRef.current?.querySelectorAll<HTMLInputElement>('input.fb-option-input')[focusIndex]
    input?.focus()
    input?.select()
    setFocusIndex(null)
  }, [focusIndex])

  const add = (after?: number) => {
    onChange(addOption(field, after))
    setFocusIndex(after === undefined ? options.length : after + 1)
  }

  return (
    <div className="fb-options">
      <ol ref={listRef} className="fb-option-list">
        {options.map((o, i) => {
          const n = i + 1
          return (
            <li key={i} className="fb-option">
              <span className="fb-marker" aria-hidden="true">{optionMarker(field.type, i)}</span>
              <input
                className="fb-option-input"
                aria-label={`選項 ${n}`}
                value={o}
                aria-invalid={!o.trim() || options.findIndex((x) => x.trim() === o.trim()) !== i}
                onChange={(e) => onChange(setOption(field, i, e.target.value))}
                // The public form trims answers before matching them, so stray spaces would make an option unpickable.
                onBlur={() => o !== o.trim() && onChange(setOption(field, i, o.trim()))}
                onKeyDown={(e) => {
                  // keyCode 229: Safari reports the IME-confirming Enter with isComposing already false.
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  add(i)
                }}
              />
              <button type="button" className="icon-btn" aria-label={`上移選項 ${n}`} title="上移" disabled={i === 0} onClick={() => onChange(moveOption(field, i, -1))}>↑</button>
              <button type="button" className="icon-btn" aria-label={`下移選項 ${n}`} title="下移" disabled={i === options.length - 1} onClick={() => onChange(moveOption(field, i, 1))}>↓</button>
              <button type="button" className="icon-btn" aria-label={`刪除選項 ${n}`} title={options.length <= 1 ? '至少要有一個選項' : '刪除選項'} disabled={options.length <= 1} onClick={() => onChange(removeOption(field, i))}>✕</button>
            </li>
          )
        })}
      </ol>
      <div className="fb-option fb-option-add">
        <span className="fb-marker" aria-hidden="true">{optionMarker(field.type, options.length)}</span>
        <button type="button" className="link-btn" onClick={() => add()}>新增選項</button>
      </div>
    </div>
  )
}

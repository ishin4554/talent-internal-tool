import { type DragEvent, useEffect, useRef, useState } from 'react'
import type { EventInput } from '../../../shared/eventConfig.ts'
import type { FormField } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'
import { type CardDrag, FieldCard } from './form/FieldCard.tsx'
import { duplicateField, followIndex, insertField, moveField, type NewFieldKind, removeField, restoreField } from './form/formOps.ts'

interface Props {
  draft: EventInput
  patch: Patch
  errorRows?: ReadonlyMap<number, string>
  /** Keys that already have stored answers and must not change. */
  lockedKeys?: ReadonlySet<string>
}

type Drop = { index: number; edge: 'before' | 'after' }
/** After a move, refocus the same control (by aria-label) inside the card at its new position. */
type FocusRequest = { index: number; label: string | null }

const NO_LOCKS: ReadonlySet<string> = new Set()
const UNDO_MS = 10_000

/** Numbers questions the way the public form reads them; section headings get null. */
function questionNumbers(fields: readonly FormField[]): (number | null)[] {
  return fields.reduce<{ n: number; out: (number | null)[] }>(
    (acc, f) => (f.type === 'section' ? { ...acc, out: [...acc.out, null] } : { n: acc.n + 1, out: [...acc.out, acc.n + 1] }),
    { n: 0, out: [] },
  ).out
}

export function FormBuilder({ draft, patch, errorRows, lockedKeys = NO_LOCKS }: Props) {
  const fields = draft.formFields
  const listRef = useRef<HTMLOListElement>(null)
  const [active, setActive] = useState<number | null>(null)
  const [announce, setAnnounce] = useState('')
  const [removed, setRemoved] = useState<{ field: FormField; index: number } | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const [focusReq, setFocusReq] = useState<FocusRequest | null>(null)
  const [focusUndo, setFocusUndo] = useState(false)
  const undoRef = useRef<HTMLButtonElement>(null)

  // The deleted card's controls are gone; park focus on 復原 so keyboard users can undo right away.
  useEffect(() => {
    if (!focusUndo) return
    undoRef.current?.focus()
    setFocusUndo(false)
  }, [focusUndo])

  useEffect(() => {
    if (!focusReq) return
    const cardEl = listRef.current?.children[focusReq.index] as HTMLElement | undefined
    // :not(:disabled) — a move button is disabled once its card reaches the top / bottom; fall back to the card itself.
    const target = focusReq.label ? cardEl?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(focusReq.label)}"]:not(:disabled)`) : null
    ;(target ?? cardEl?.querySelector<HTMLElement>('.fb-title, .fb-preview'))?.focus()
    setFocusReq(null)
  }, [focusReq])

  useEffect(() => {
    if (!removed) return
    const timer = setTimeout(() => setRemoved(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [removed])

  const setFields = (formFields: FormField[]) => patch({ formFields })
  /** Keys a new or copied question must not take. */
  const reserved = (): ReadonlySet<string> => new Set([...lockedKeys, ...(removed ? [removed.field.key] : [])])
  /** Undo restores by position, so it only stays offered until the list changes shape again. */
  const structural = (formFields: FormField[]) => {
    setFields(formFields)
    setRemoved(null)
  }

  function move(from: number, to: number, keepFocus: boolean) {
    const next = moveField(fields, from, to)
    if (next === fields) return
    // The card keeps its label, so the focused control's aria-label still identifies it at the new position.
    const label = keepFocus ? (document.activeElement?.getAttribute('aria-label') ?? null) : null
    structural(next)
    setActive((a) => followIndex(a, from, to))
    setAnnounce(`「${fields[from].label}」已移到第 ${to + 1} 個位置`)
    if (keepFocus) setFocusReq({ index: to, label })
  }

  function insert(after: number, kind: NewFieldKind) {
    const { next, index } = insertField(fields, after, kind, reserved())
    structural(next)
    setActive(index)
    setFocusReq({ index, label: null })
  }

  function duplicate(i: number) {
    const { next, index } = duplicateField(fields, i, reserved())
    if (next === fields) return
    structural(next)
    setActive(index)
    setAnnounce(`已複製「${fields[i].label}」`)
    setFocusReq({ index, label: null })
  }

  function remove(i: number) {
    const next = removeField(fields, i)
    if (next === fields) return
    setFields(next)
    setRemoved({ field: fields[i], index: i })
    setActive(null)
    setFocusUndo(true)
  }

  function undoRemove() {
    if (!removed) return
    const index = Math.min(removed.index, fields.length)
    setFields(restoreField(fields, index, removed.field))
    setActive(index)
    setRemoved(null)
    setFocusReq({ index, label: null })
  }

  const dragFor = (i: number): CardDrag => ({
    dragging: dragFrom === i,
    dropEdge: drop?.index === i && dragFrom !== null ? drop.edge : null,
    onHandleDragStart: (e) => {
      const cardEl = e.currentTarget.closest('li')
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(i))
      if (cardEl) e.dataTransfer.setDragImage(cardEl, 24, 16)
      setDragFrom(i)
    },
    onDragEnd: () => {
      setDragFrom(null)
      setDrop(null)
    },
    onDragOver: (e: DragEvent<HTMLLIElement>) => {
      if (dragFrom === null) return
      e.preventDefault()
      const rect = e.currentTarget.getBoundingClientRect()
      const edge = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      if (drop?.index !== i || drop.edge !== edge) setDrop({ index: i, edge })
    },
    onDrop: (e: DragEvent<HTMLLIElement>) => {
      e.preventDefault()
      if (dragFrom !== null && drop) {
        const slot = drop.edge === 'after' ? drop.index + 1 : drop.index
        move(dragFrom, dragFrom < slot ? slot - 1 : slot, false)
      }
      setDragFrom(null)
      setDrop(null)
    },
  })

  const numbers = questionNumbers(fields)

  return (
    <section className="settings-sec fb">
      <h2>報名表</h2>
      <p className="muted small">
        點題目卡片就能編輯。拖拉 ⠿ 或按 ↑↓ 調整順序（游標在卡片裡時也能按 Alt＋↑／↓）。說明文字支援 Markdown（**粗體**、「- 」清單、[文字](網址) 連結、「---」分隔線等，跟 JD 一樣）。
      </p>
      <ol className="fb-list" aria-label="報名表題目" ref={listRef}>
        {fields.map((f, i) => (
          <FieldCard
            key={i}
            field={f}
            index={i}
            number={numbers[i]}
            total={fields.length}
            active={active === i}
            error={errorRows?.get(i)}
            keyLocked={lockedKeys.has(f.key)}
            drag={dragFor(i)}
            onActivate={() => {
              setActive(i)
              setFocusReq({ index: i, label: null })
            }}
            onCollapse={() => {
              setActive(null)
              setFocusReq({ index: i, label: null })
            }}
            onChange={(next) => setFields(fields.map((x, j) => (j === i ? next : x)))}
            onMove={(dir) => move(i, i + dir, true)}
            onDuplicate={() => duplicate(i)}
            onRemove={() => remove(i)}
            onInsert={(kind) => insert(i, kind)}
          />
        ))}
      </ol>
      {removed && (
        <div className="fb-undo" role="status">
          已刪除「{removed.field.label}」
          <button ref={undoRef} type="button" className="link-btn" onClick={undoRemove}>復原</button>
        </div>
      )}
      <div className="fb-add">
        <button type="button" className="btn" onClick={() => insert(-1, 'question')}>＋ 新增題目</button>
        <button type="button" className="btn" onClick={() => insert(-1, 'section')}>＋ 新增區段標題</button>
      </div>
      <p className="sr-only" aria-live="polite">{announce}</p>
    </section>
  )
}

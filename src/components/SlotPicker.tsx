import { type PointerEvent, useEffect, useRef, useState } from 'react'
import { dayLabel, dayTimes, surveyDays, weekday } from '../../shared/availability.ts'
import type { AvailabilityConfig } from '../../shared/types.ts'
import { dragResult } from '../slotSelection.ts'

interface Props {
  survey: AvailabilityConfig
  value: string[]
  onChange: (next: string[]) => void
  disabled?: boolean
}

interface Drag {
  anchor: string
  current: string
}

/** Column header: date over weekday, narrow enough for five days on a phone. */
export function DayHeader({ date }: { date: string }) {
  return (
    <th scope="col" aria-label={dayLabel(date)}>
      {Number(date.slice(5, 7))}/{Number(date.slice(8, 10))}
      <span className="wd">{weekday(date)}</span>
    </th>
  )
}

const slotAt = (x: number, y: number) =>
  (document.elementFromPoint(x, y)?.closest('[data-slot]') as HTMLElement | null)?.dataset.slot ?? null

/**
 * When2meet-style grid: days across, times down. Press and drag paints a rectangle (adds, or removes when the drag
 * starts on a picked slot); each cell is also a toggle button for keyboard users.
 */
export function SlotPicker({ survey, value, onChange, disabled = false }: Props) {
  const days = surveyDays(survey)
  const times = dayTimes(survey)
  const [drag, setDrag] = useState<Drag | null>(null)
  // The latest drag and props, read by window listeners (state in their closure could be a render behind).
  const live = useRef({ drag, value, onChange, days, times })
  live.current = { drag, value, onChange, days, times }
  const shown = new Set(drag ? dragResult(days, times, value, drag.anchor, drag.current) : value)
  const dragging = drag !== null

  // Listen on window so leaving the grid mid-drag (or releasing outside it) neither drops nor ends the drag early.
  useEffect(() => {
    if (!dragging) return
    const cellAt = (e: globalThis.PointerEvent) => slotAt(e.clientX, e.clientY) ?? live.current.drag!.current
    const move = (e: globalThis.PointerEvent) => {
      const d = live.current.drag!
      const id = cellAt(e)
      if (id !== d.current) setDrag({ ...d, current: id })
    }
    const up = (e: globalThis.PointerEvent) => {
      const { drag: d, value: v, onChange: change, days: ds, times: ts } = live.current
      change(dragResult(ds, ts, v, d!.anchor, cellAt(e)))
      setDrag(null)
    }
    const cancel = () => setDrag(null)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [dragging])

  function start(e: PointerEvent<HTMLButtonElement>, id: string) {
    if (disabled || e.button !== 0) return
    e.preventDefault()
    // Touch captures the pointer to the first cell; release so moves report the cell under the finger.
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    setDrag({ anchor: id, current: id })
  }

  return (
    <div className="slot-scroll">
      <table className="slot-grid picker" aria-label="可以面試的時段">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">時間</span></th>
            {days.map((d) => <DayHeader key={d} date={d} />)}
          </tr>
        </thead>
        <tbody>
          {times.map((t) => (
            <tr key={t}>
              <th scope="row">{t}</th>
              {days.map((d) => {
                const id = `${d}T${t}`
                const on = shown.has(id)
                return (
                  <td key={id}>
                    <button
                      type="button"
                      className={on ? 'slot on' : 'slot'}
                      data-slot={id}
                      aria-pressed={on}
                      aria-label={`${dayLabel(d)} ${t}`}
                      disabled={disabled}
                      onPointerDown={(e) => start(e, id)}
                      // Pointer drags are handled above; this is for keyboard (Enter / Space), where detail is 0.
                      onClick={(e) => e.detail === 0 && onChange(dragResult(days, times, value, id, id))}
                    />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

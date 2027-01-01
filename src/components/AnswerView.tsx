import { formatAnswer } from '../../shared/answers.ts'
import { currentSlots, dayLabel, slotRanges } from '../../shared/availability.ts'
import type { AnswerValue, FormField } from '../../shared/types.ts'

/** A time answer as merged ranges, one per line ("1/18（一）19:00–20:30"). */
function SlotsView({ field, value }: { field: FormField; value: string[] }) {
  const ranges = field.availability ? slotRanges(field.availability, currentSlots(field.availability, value)) : []
  if (ranges.length === 0) return <span className="muted">選的時段都不在目前的範圍內</span>
  return <ul className="answer-list">{ranges.map((r) => <li key={r.date + r.start}>{dayLabel(r.date)}{r.start}–{r.end}</li>)}</ul>
}

/** One application answer, shown the way its question type reads best. */
export function AnswerView({ field, value }: { field: FormField; value: AnswerValue | undefined }) {
  if (field.type === 'availability' && Array.isArray(value)) return <SlotsView field={field} value={value} />
  if (Array.isArray(value)) return <ul className="answer-list">{value.map((o) => <li key={o}>{o}</li>)}</ul>
  const text = formatAnswer(value)
  if (!text) return <span className="muted">未填</span>
  return field.type === 'url' ? <a href={text} target="_blank" rel="noreferrer">{text}</a> : <>{text}</>
}

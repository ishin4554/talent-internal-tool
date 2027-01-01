import type { AvailabilityConfig, FormField, Result } from './types.ts'

/** Time question (可面試時段) logic: slot generation, answer checks, stats and display. All times are Taiwan time. */

export interface Slot {
  id: string
  date: string
  start: string
  end: string
}

export const MAX_SURVEY_DAYS = 31
export const SLOT_MINUTES = [15, 30, 60, 90, 120] as const
/** More picks than any valid question can offer (31 days × 96 quarter hours); bounds an answer's size. */
export const MAX_PICKS = MAX_SURVEY_DAYS * 96
const DAY_MS = 24 * 60 * 60 * 1000
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

/** UTC midnight of a YYYY-MM-DD date, or NaN if it is not a real calendar date. */
function dayMs(date: string): number {
  const m = DATE.exec(date)
  if (!m) return NaN
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(ms).toISOString().slice(0, 10) === date ? ms : NaN
}
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const minutes = (time: string) => {
  const m = TIME.exec(time)
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export const addDays = (date: string, n: number) => toDate(dayMs(date) + n * DAY_MS)
export const weekday = (date: string) => '日一二三四五六'[new Date(dayMs(date)).getUTCDay()]

/** Taiwan is UTC+8 with no daylight saving. */
const TAIWAN_OFFSET_MS = 8 * 60 * 60 * 1000
/** Today's date (YYYY-MM-DD) in Taiwan. */
export const taiwanToday = (nowIso = new Date().toISOString()) => toDate(Date.parse(nowIso) + TAIWAN_OFFSET_MS)

/** Every date in the range, in order (empty when the range is invalid or too long). */
export function surveyDays(c: AvailabilityConfig): string[] {
  const from = dayMs(c.startDate)
  const to = dayMs(c.endDate)
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return []
  const count = (to - from) / DAY_MS + 1
  if (count > MAX_SURVEY_DAYS) return []
  return Array.from({ length: count }, (_, i) => toDate(from + i * DAY_MS))
}

/** Start times (HH:MM) of the slots in one day; a trailing partial slot is dropped. */
export function dayTimes(c: AvailabilityConfig): string[] {
  const from = minutes(c.dayStart)
  const to = minutes(c.dayEnd)
  const step = c.slotMinutes
  if (Number.isNaN(from) || Number.isNaN(to) || !Number.isInteger(step) || step <= 0) return []
  const out: string[] = []
  for (let t = from; t + step <= to; t += step) out.push(hhmm(t))
  return out
}

export function generateSlots(c: AvailabilityConfig): Slot[] {
  const times = dayTimes(c)
  return surveyDays(c).flatMap((date) =>
    times.map((start) => ({ id: `${date}T${start}`, date, start, end: hhmm(minutes(start) + c.slotMinutes) })),
  )
}

/** Human-readable problems with a time question's settings; empty when valid. */
export function availabilityIssues(label: string, c: AvailabilityConfig | undefined): string[] {
  const name = label.trim() || '可面試時段'
  if (!c) return [`「${name}」缺少時段設定`]
  const issues: string[] = []
  const from = dayMs(c.startDate)
  const to = dayMs(c.endDate)
  if (Number.isNaN(from) || Number.isNaN(to)) issues.push(`「${name}」的日期格式不正確`)
  else if (to < from) issues.push(`「${name}」的結束日期不能早於開始日期`)
  else if ((to - from) / DAY_MS + 1 > MAX_SURVEY_DAYS) issues.push(`「${name}」的日期範圍最多 ${MAX_SURVEY_DAYS} 天`)
  const start = minutes(c.dayStart)
  const end = minutes(c.dayEnd)
  if (Number.isNaN(start) || Number.isNaN(end)) issues.push(`「${name}」的時間格式不正確`)
  else if (end <= start) issues.push(`「${name}」每天的結束時間要晚於開始時間`)
  if (!(SLOT_MINUTES as readonly number[]).includes(c.slotMinutes)) issues.push(`「${name}」每格長度只能是 ${SLOT_MINUTES.join('、')} 分鐘`)
  else if (!Number.isNaN(start) && end > start && dayTimes(c).length === 0) issues.push(`「${name}」每天至少要有一格時段`)
  return issues
}

/** Validate an applicant's picks against the question: unknown slots are an error; the result is deduped and sorted. */
export function sanitizeSlots(c: AvailabilityConfig, ids: string[]): Result<string[]> {
  const known = new Set(generateSlots(c).map((s) => s.id))
  if (ids.some((id) => !known.has(id))) return { ok: false, error: '有時段不在可選的範圍內，請重新整理後再選' }
  return { ok: true, value: [...new Set(ids)].sort() }
}

/** Saved picks that the question still offers (its dates or slot length may have changed since). */
export function currentSlots(c: AvailabilityConfig, value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const known = new Set(generateSlots(c).map((s) => s.id))
  return value.filter((id): id is string => typeof id === 'string' && known.has(id))
}

export interface SlotCount extends Slot {
  candidateIds: string[]
}
export interface Respondent {
  candidateId: string
  name: string
  slots: string[]
}
export interface AvailabilitySummary {
  slots: SlotCount[]
  maxCount: number
  respondents: Respondent[]
  /** People who did not answer this question (only possible when it is optional, or added after they applied). */
  notSubmitted: { candidateId: string; name: string }[]
}

interface Person {
  id: string
  name: string
  answers: Record<string, unknown>
}

/** Per-slot headcount for one time question, from everyone's application answers. */
export function summarizeAvailability(field: FormField, people: Person[]): AvailabilitySummary {
  const all = field.availability ? generateSlots(field.availability) : []
  const answered = (p: Person) => Array.isArray(p.answers[field.key])
  const respondents: Respondent[] = people
    .filter(answered)
    .map((p) => ({ candidateId: p.id, name: p.name, slots: field.availability ? currentSlots(field.availability, p.answers[field.key]) : [] }))
  const notSubmitted = people.filter((p) => !answered(p)).map((p) => ({ candidateId: p.id, name: p.name }))
  // Index once per pick (not per slot × respondent): a full 31-day, 15-minute grid has ~3,000 slots.
  const bySlot = new Map<string, string[]>()
  for (const r of respondents) for (const id of r.slots) bySlot.set(id, [...(bySlot.get(id) ?? []), r.candidateId])
  const slots = all.map((s) => ({ ...s, candidateIds: bySlot.get(s.id) ?? [] }))
  return { slots, maxCount: Math.max(0, ...slots.map((s) => s.candidateIds.length)), respondents, notSubmitted }
}

/** Merge picked slots into continuous ranges per day, for compact display ("1/18（一）19:00–20:00"). */
export function slotRanges(c: AvailabilityConfig, ids: string[]): { date: string; start: string; end: string }[] {
  const picked = new Set(ids)
  const out: { date: string; start: string; end: string }[] = []
  for (const s of generateSlots(c)) {
    if (!picked.has(s.id)) continue
    const last = out.at(-1)
    if (last && last.date === s.date && last.end === s.start) out[out.length - 1] = { ...last, end: s.end }
    else out.push({ date: s.date, start: s.start, end: s.end })
  }
  return out
}

/** "1/18（一）" */
export const dayLabel = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}（${weekday(date)}）`

/** "1/18（一）19:00–20:30、1/20（三）19:00–19:30"; empty when nothing is picked. */
export const formatSlotRanges = (c: AvailabilityConfig, ids: string[]) =>
  slotRanges(c, ids).map((r) => `${dayLabel(r.date)}${r.start}–${r.end}`).join('、')

/** Starting settings for a new time question: five evenings starting a week from `today`. */
export function defaultAvailability(today: string): AvailabilityConfig {
  const startDate = addDays(today, 7)
  return { startDate, endDate: addDays(startDate, 4), dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30 }
}

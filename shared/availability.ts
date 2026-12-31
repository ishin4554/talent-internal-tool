import type { AvailabilityConfig, Result, Stage } from './types.ts'

/**
 * One per candidate × time survey stage. `token` is the applicant's private link (it is the only credential);
 * re-entering the stage or resending replaces it, so older links stop working.
 */
export interface AvailabilityInvite {
  candidateId: string
  eventId: string
  stageId: string
  token: string
  createdAt: string
  expiresAt: string
  /** Slot ids (`YYYY-MM-DDTHH:MM`) the applicant can attend. */
  slots: string[]
  /** Last time the applicant saved; missing = not answered yet. */
  submittedAt?: string
}

export interface Slot {
  id: string
  date: string
  start: string
  end: string
}

export const MAX_SURVEY_DAYS = 31
export const SLOT_MINUTES = [15, 30, 60, 90, 120] as const
export const MAX_LINK_TTL_DAYS = 60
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

/** Every date in the survey range, in order (empty when the range is invalid or too long). */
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

/** Human-readable problems with a stage's survey settings; empty for a valid survey or a normal stage. */
export function availabilityIssues(stage: Stage): string[] {
  const c = stage.availability
  if (!c) return []
  const name = stage.name || '時間調查'
  const issues: string[] = []
  if (stage.criteria.length > 0) issues.push(`「${name}」是時間調查，不能設定打分項目`)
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
  if (!Number.isInteger(c.linkTtlDays) || c.linkTtlDays < 1 || c.linkTtlDays > MAX_LINK_TTL_DAYS) {
    issues.push(`「${name}」連結有效天數要是 1–${MAX_LINK_TTL_DAYS} 的整數`)
  }
  return issues
}

/** Validate an applicant's picks against the survey: unknown slots are an error; the result is deduped and sorted. */
export function sanitizeSlots(c: AvailabilityConfig, ids: string[]): Result<string[]> {
  const known = new Set(generateSlots(c).map((s) => s.id))
  if (ids.some((id) => !known.has(id))) return { ok: false, error: '有時段不在這次調查的範圍內，請重新整理後再選' }
  return { ok: true, value: [...new Set(ids)].sort() }
}

export type InviteState = 'open' | 'expired' | 'closed'

/** A link works only before it expires and while the candidate is still in that survey stage. */
export function inviteState(invite: AvailabilityInvite, candidate: { stageId: string }, nowIso: string): InviteState {
  if (candidate.stageId !== invite.stageId) return 'closed'
  return Date.parse(nowIso) < Date.parse(invite.expiresAt) ? 'open' : 'expired'
}

export interface SlotCount extends Slot {
  candidateIds: string[]
}
export interface Respondent {
  candidateId: string
  name: string
  slots: string[]
  submittedAt: string
  /** false = already moved past the survey stage (kept so their answer is still visible). */
  inStage: boolean
}
export type NotSubmitted =
  | { candidateId: string; name: string; reason: 'no-link' }
  | { candidateId: string; name: string; reason: 'pending' | 'expired'; expiresAt: string }
export interface AvailabilitySummary {
  slots: SlotCount[]
  maxCount: number
  respondents: Respondent[]
  notSubmitted: NotSubmitted[]
}

interface Person {
  id: string
  name: string
  stageId: string
}

/**
 * Per-slot headcount for one survey stage. Everyone who answered counts (even after moving on);
 * "not answered" only lists people currently in the stage. Picks outside the current survey are ignored.
 */
export function summarizeAvailability(stage: Stage, people: Person[], invites: AvailabilityInvite[], nowIso: string): AvailabilitySummary {
  const all = stage.availability ? generateSlots(stage.availability) : []
  const known = new Set(all.map((s) => s.id))
  const mine = new Map(invites.filter((i) => i.stageId === stage.id).map((i) => [i.candidateId, i]))
  const respondents: Respondent[] = people.flatMap((p) => {
    const inv = mine.get(p.id)
    if (!inv?.submittedAt) return []
    return [{ candidateId: p.id, name: p.name, slots: inv.slots.filter((s) => known.has(s)), submittedAt: inv.submittedAt, inStage: p.stageId === stage.id }]
  })
  const notSubmitted: NotSubmitted[] = people
    .filter((p) => p.stageId === stage.id && !mine.get(p.id)?.submittedAt)
    .map((p) => {
      const inv = mine.get(p.id)
      if (!inv) return { candidateId: p.id, name: p.name, reason: 'no-link' as const }
      const reason = inviteState(inv, p, nowIso) === 'open' ? ('pending' as const) : ('expired' as const)
      return { candidateId: p.id, name: p.name, reason, expiresAt: inv.expiresAt }
    })
  const slots = all.map((s) => ({ ...s, candidateIds: respondents.filter((r) => r.slots.includes(s.id)).map((r) => r.candidateId) }))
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

/** Starting settings when a stage becomes a time survey: five evenings starting a week from `today`. */
export function defaultAvailability(today: string): AvailabilityConfig {
  const startDate = addDays(today, 7)
  return { startDate, endDate: addDays(startDate, 4), dayStart: '19:00', dayEnd: '22:00', slotMinutes: 30, linkTtlDays: 7 }
}

/** Survey times are Taiwan wall-clock time (UTC+8, no daylight saving). */
const TAIWAN_OFFSET_MS = 8 * 60 * 60 * 1000

const endOfTaiwanDay = (date: string) => new Date(dayMs(addDays(date, 1)) - TAIWAN_OFFSET_MS).toISOString()

/**
 * A link lasts until 23:59 Taiwan time, `ttlDays` days after the (Taiwan) day it was issued,
 * but never past the survey's last day (`lastDate`): picking times that are already over is pointless.
 */
export function linkExpiry(nowIso: string, ttlDays: number, lastDate?: string): string {
  const today = toDate(Date.parse(nowIso) + TAIWAN_OFFSET_MS)
  const byTtl = endOfTaiwanDay(addDays(today, ttlDays))
  if (!lastDate || Number.isNaN(dayMs(lastDate))) return byTtl
  const bySurvey = endOfTaiwanDay(lastDate)
  return bySurvey < byTtl ? bySurvey : byTtl
}

/** Saved picks that still exist in the survey (dates or slot length may have changed since). */
export function currentSlots(c: AvailabilityConfig, ids: string[]): string[] {
  const known = new Set(generateSlots(c).map((s) => s.id))
  return ids.filter((id) => known.has(id))
}

/** "1/17（日）23:59" in Taiwan time: the last minute a link still works. */
export function deadlineLabel(expiresAt: string): string {
  const last = new Date(Date.parse(expiresAt) + TAIWAN_OFFSET_MS - 60_000)
  const date = last.toISOString().slice(0, 10)
  return `${dayLabel(date)}${last.toISOString().slice(11, 16)}`
}

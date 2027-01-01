import { currentSlots, dayLabel, generateSlots, type Slot } from './availability.ts'
import { isFinalStage } from './workflow.ts'
import type { Candidate, FormField, RecruitEvent, RoleSchedule } from './types.ts'

/** Role interview scheduling (MIN-95): everyone of a role interviews together at one slot of the schedule question. */

export interface SlotTally extends Slot {
  candidateIds: string[]
  interviewerIds: string[]
}

type Person = Pick<Candidate, 'id' | 'answers'>

/** Applicants of the role still in the process (not in an end stage such as 錄取／未錄取). */
export function roleCandidates<C extends Pick<Candidate, 'roleId' | 'stageId'>>(event: Pick<RecruitEvent, 'transitions'>, candidates: C[], roleId: string): C[] {
  return candidates.filter((c) => c.roleId === roleId && !isFinalStage(event, c.stageId))
}

const picksOf = (field: FormField, p: Person) => (field.availability ? currentSlots(field.availability, p.answers[field.key]) : [])

/** Every slot of the question with who can make it: applicants of the role and the role's assigned interviewers. */
export function roleTally(field: FormField, people: Person[], interviewerSlots: { userId: string; slots: string[] }[], interviewerIds: string[]): SlotTally[] {
  if (!field.availability) return []
  const byCandidate = new Map<string, string[]>()
  for (const p of people) for (const id of picksOf(field, p)) byCandidate.set(id, [...(byCandidate.get(id) ?? []), p.id])
  const assigned = new Set(interviewerIds)
  const byInterviewer = new Map<string, string[]>()
  for (const s of interviewerSlots) {
    if (!assigned.has(s.userId)) continue
    for (const id of new Set(s.slots)) byInterviewer.set(id, [...(byInterviewer.get(id) ?? []), s.userId])
  }
  return generateSlots(field.availability).map((s) => ({ ...s, candidateIds: byCandidate.get(s.id) ?? [], interviewerIds: byInterviewer.get(s.id) ?? [] }))
}

/**
 * Suggested interview time: among slots at least one interviewer can make, the one the most applicants can make;
 * ties go to more interviewers, then the earliest slot. null when no such slot has any applicant.
 */
export function suggestTime(tally: SlotTally[]): SlotTally | null {
  const best = tally
    .filter((s) => s.interviewerIds.length > 0 && s.candidateIds.length > 0)
    .sort((a, b) => b.candidateIds.length - a.candidateIds.length || b.interviewerIds.length - a.interviewerIds.length || a.id.localeCompare(b.id))
  return best[0] ?? null
}

/** The slot a candidate interviews at: their individual time, else the role's confirmed time. */
export function effectiveTime(schedule: Pick<RoleSchedule, 'time' | 'individual'> | undefined, candidateId: string): string | null {
  return schedule?.individual[candidateId] ?? schedule?.time ?? null
}

/** Applicants who did not pick `time` on the schedule question. */
export function unavailableFor<P extends Person>(field: FormField, people: P[], time: string): P[] {
  return people.filter((p) => !picksOf(field, p).includes(time))
}

/** "1/18（一）19:30–20:00"; empty when the slot is not part of the question. */
export function formatSlot(field: Pick<FormField, 'availability'> | undefined, slotId: string): string {
  const slot = field?.availability ? generateSlots(field.availability).find((s) => s.id === slotId) : undefined
  return slot ? `${dayLabel(slot.date)}${slot.start}–${slot.end}` : ''
}

export const isSlotOf = (field: Pick<FormField, 'availability'> | undefined, slotId: string) => formatSlot(field, slotId) !== ''

/** GET /events/:id/interviews, one entry per role the user may see. */
export interface RoleInterview {
  role: { id: string; name: string }
  interviewers: { id: string; name: string; filled: boolean }[]
  candidates: { id: string; name: string; stageId: string }[]
  /** Slots that matter for this role: someone can make it, or it is the chosen / an individual time. */
  tally: SlotTally[]
  /** The current user's slots when they interview this role; null otherwise. */
  mySlots: string[] | null
  suggestion: string | null
  schedule: { time: string | null; individual: Record<string, string> }
  /** Applicants who did not pick the confirmed time, with their own picks and individual time. */
  unavailable: { id: string; name: string; slots: string[]; individual: string | null }[]
}

export interface InterviewOverview {
  field: Pick<FormField, 'key' | 'label' | 'availability'> | null
  roles: RoleInterview[]
}

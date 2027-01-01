import { currentSlots } from '../shared/availability.ts'
import { effectiveTime, formatSlot, roleCandidates, roleTally, type SlotTally, suggestTime, unavailableFor } from '../shared/interviewSchedule.ts'
import { findRole, interviewerRoles, rolesOf, scheduleField } from '../shared/roles.ts'
import type { Candidate, EventRole, FormField, InterviewerSlots, RecruitEvent, RoleSchedule, User } from '../shared/types.ts'
import type { MoveContext } from '../shared/workflow.ts'
import type { Repo } from './repo.ts'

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

interface Sources {
  candidates: Candidate[]
  slots: InterviewerSlots[]
  schedules: RoleSchedule[]
  users: User[]
}

function roleInterview(event: RecruitEvent, field: FormField | undefined, roleId: string, userId: string, src: Sources): RoleInterview {
  const role = findRole(event, roleId)!
  const people = roleCandidates(event, src.candidates, role.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const slots = src.slots.filter((s) => s.roleId === role.id)
  const schedule = src.schedules.find((s) => s.roleId === role.id)
  const names = new Map(src.users.map((u) => [u.id, u.name]))
  const time = schedule?.time ?? null
  const individual = schedule?.individual ?? {}
  const keep = new Set([time, ...Object.values(individual)])
  const tally = field ? roleTally(field, people, slots, role.interviewerIds) : []
  return {
    role: { id: role.id, name: role.name },
    interviewers: role.interviewerIds.map((id) => ({ id, name: names.get(id) ?? '已刪除使用者', filled: slots.some((s) => s.userId === id) })),
    candidates: people.map((p) => ({ id: p.id, name: p.name, stageId: p.stageId })),
    tally: tally.filter((s) => s.candidateIds.length > 0 || s.interviewerIds.length > 0 || keep.has(s.id)),
    mySlots: role.interviewerIds.includes(userId) ? (slots.find((s) => s.userId === userId)?.slots ?? []) : null,
    suggestion: suggestTime(tally)?.id ?? null,
    schedule: { time, individual },
    unavailable: field && time
      ? unavailableFor(field, people, time).map((p) => ({
          id: p.id, name: p.name, individual: individual[p.id] ?? null,
          slots: field.availability ? currentSlots(field.availability, p.answers[field.key]) : [],
        }))
      : [],
  }
}

/** Operators see every role; scorers only the roles they interview. */
export async function interviewOverview(repo: Repo, event: RecruitEvent, role: EventRole | null, userId: string): Promise<InterviewOverview> {
  const visible = role === 'operator' ? rolesOf(event) : interviewerRoles(event, userId)
  const field = scheduleField(event)
  if (visible.length === 0) return { field: field ? pick(field) : null, roles: [] }
  const [candidates, slots, schedules, users] = await Promise.all([
    repo.listCandidates(event.id), repo.interviewerSlotsForEvent(event.id), repo.schedulesForEvent(event.id), repo.listUsers(),
  ])
  const src = { candidates, slots, schedules, users }
  return { field: field ? pick(field) : null, roles: visible.map((r) => roleInterview(event, field, r.id, userId, src)) }
}

const pick = ({ key, label, availability }: FormField) => ({ key, label, availability })

/** Interview time and interviewer addresses for a candidate's transition emails. */
export async function moveContext(repo: Repo, event: RecruitEvent, cand: Candidate): Promise<MoveContext> {
  const role = findRole(event, cand.roleId)
  if (!role) return { interviewTime: '', interviewerEmails: [] }
  const [schedules, users] = await Promise.all([repo.schedulesForEvent(event.id), repo.listUsers()])
  const time = effectiveTime(schedules.find((s) => s.roleId === role.id), cand.id)
  const emails = new Map(users.map((u) => [u.id, u.email]))
  return {
    interviewTime: time ? formatSlot(scheduleField(event), time) : '',
    interviewerEmails: role.interviewerIds.flatMap((id) => (emails.has(id) ? [emails.get(id)!] : [])),
  }
}

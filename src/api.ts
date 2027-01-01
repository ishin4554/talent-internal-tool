import type { AvailabilitySummary } from '../shared/availability.ts'
import type { InterviewOverview } from '../shared/interviewSchedule.ts'
import type { ReviewOverview } from '../shared/review.ts'
import type { AvailabilityConfig, Candidate, EventRole, OutboxEmail, RecruitEvent, Score, StageChange, User } from '../shared/types.ts'
import type { ScoreSummary } from '../shared/scoring.ts'
import type { EventInput } from '../shared/eventConfig.ts'

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message)
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const json = await res.json().catch(() => ({ success: false, error: `伺服器回應異常（${res.status}）` }))
  if (!json.success) throw new ApiError(res.status, json.error ?? '發生錯誤', json.details)
  return json.data as T
}

export type EventWithRole = RecruitEvent & { role: EventRole | null; candidateCount?: number }
export type CandidateRow = Candidate & { summary: ScoreSummary | null; scoredByMe: boolean }
export type CandidateDetail = {
  candidate: Candidate & { history: (StageChange & { byName: string | null })[] }
  scores: (Score & { userName: string })[]
  emails: OutboxEmail[]
  allowedTargets: string[]
}
/** Stats for one time question (可面試時段) on the application form. */
export type QuestionAvailability = { key: string; label: string; survey: AvailabilityConfig; summary: AvailabilitySummary }
export type AdminUser = User & { permissions: { eventId: string; role: EventRole }[] }
export type StaffUser = Pick<User, 'id' | 'name' | 'email'> & { role: EventRole | null; revoked: boolean }
export type { ReviewGroup, ReviewOverview, ReviewRow } from '../shared/review.ts'
export type { InterviewOverview, RoleInterview } from '../shared/interviewSchedule.ts'
export type PublicEvent = Pick<RecruitEvent, 'id' | 'title' | 'targetRole' | 'jd' | 'headcount' | 'formFields'>

export const api = {
  me: () => request<{ user: User; roles: Record<string, EventRole | null> }>('/me'),
  requestCode: (email: string) => request<{ message: string }>('/auth/request-code', { method: 'POST', body: { email } }),
  verify: (email: string, code: string) => request<User>('/auth/verify', { method: 'POST', body: { email, code } }),
  logout: () => request<null>('/auth/logout', { method: 'POST' }),

  events: () => request<EventWithRole[]>('/events'),
  event: (id: string) => request<EventWithRole>(`/events/${id}`),
  createEvent: (input: EventInput) => request<RecruitEvent>('/events', { method: 'POST', body: input }),
  saveEvent: (id: string, input: EventInput) => request<RecruitEvent>(`/events/${id}`, { method: 'PUT', body: input }),
  duplicateEvent: (id: string, copyMembers: boolean) =>
    request<RecruitEvent>(`/events/${id}/duplicate`, { method: 'POST', body: { copyMembers } }),
  candidates: (eventId: string) => request<CandidateRow[]>(`/events/${eventId}/candidates`),
  outbox: (eventId: string) => request<OutboxEmail[]>(`/events/${eventId}/outbox`),
  sendEmails: (ids: string[]) => request<{ emails: OutboxEmail[]; skipped: string[] }>('/outbox/send', { method: 'POST', body: { ids } }),
  editEmail: (id: string, body: { to: string; subject: string; body: string }) =>
    request<OutboxEmail>(`/outbox/${id}`, { method: 'PATCH', body }),
  cancelEmail: (id: string) => request<OutboxEmail>(`/outbox/${id}/cancel`, { method: 'POST' }),
  deleteEmail: (id: string) => request<null>(`/outbox/${id}`, { method: 'DELETE' }),

  candidate: (id: string) => request<CandidateDetail>(`/candidates/${id}`),
  move: (id: string, toStageId: string, expectedStageId: string) =>
    request<{ candidate: Candidate; emails: OutboxEmail[] }>(`/candidates/${id}/move`, { method: 'POST', body: { toStageId, expectedStageId } }),
  score: (id: string, body: { stageId: string; values: Record<string, number>; comment: string }) =>
    request<Score>(`/candidates/${id}/scores`, { method: 'PUT', body }),

  users: () => request<AdminUser[]>('/admin/users'),
  createUser: (body: { email: string; name: string; isAdmin: boolean }) => request<User>('/admin/users', { method: 'POST', body }),
  updateUser: (id: string, body: { name?: string; isAdmin?: boolean }) => request<User>(`/admin/users/${id}`, { method: 'PATCH', body }),
  deleteUser: (id: string) => request<null>(`/admin/users/${id}`, { method: 'DELETE' }),
  setPermission: (userId: string, eventId: string, role: EventRole | null) =>
    request(`/admin/users/${userId}/permissions`, { method: 'PUT', body: { eventId, role } }),

  assignRole: (eventId: string, candidateIds: string[], roleId: string | null) =>
    request<{ updated: number }>(`/events/${eventId}/assign-role`, { method: 'POST', body: { candidateIds, roleId } }),
  staff: (eventId: string) => request<StaffUser[]>(`/events/${eventId}/staff`),
  review: (eventId: string) => request<ReviewOverview>(`/events/${eventId}/review`),
  interviews: (eventId: string) => request<InterviewOverview>(`/events/${eventId}/interviews`),
  saveMySlots: (eventId: string, roleId: string, slots: string[]) =>
    request(`/events/${eventId}/roles/${roleId}/my-slots`, { method: 'PUT', body: { slots } }),
  confirmTime: (eventId: string, roleId: string, time: string | null) =>
    request(`/events/${eventId}/roles/${roleId}/schedule`, { method: 'PUT', body: { time } }),
  availability: (eventId: string) => request<QuestionAvailability[]>(`/events/${eventId}/availability`),

  publicEvent: (id: string) => request<PublicEvent>(`/public/events/${id}`),
  apply: (id: string, answers: Record<string, unknown>) =>
    request<null>(`/public/events/${id}/apply`, { method: 'POST', body: { answers } }),
}

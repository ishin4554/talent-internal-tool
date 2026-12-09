import type { Context } from 'hono'
import { canOperate, canScore, canView } from '../shared/permissions.ts'
import type { Candidate, EventRole, RecruitEvent } from '../shared/types.ts'
import { type Env, HttpError } from './http.ts'

type Need = 'view' | 'operate' | 'score'
const CHECK = { view: canView, operate: canOperate, score: canScore }

/** Load an event and assert the current user has the required level on it. */
export function eventFor(c: Context<Env>, eventId: string, need: Need): RecruitEvent {
  const repo = c.get('repo')
  const user = c.get('user')
  const event = repo.findEvent(eventId)
  // 404 (not 403) for events the user cannot see, so ids are not probeable.
  if (!event || !canView(user, eventId, repo.permissionsForUser(user.id))) throw new HttpError(404, '找不到招募事件')
  if (!CHECK[need](user, eventId, repo.permissionsForUser(user.id))) throw new HttpError(403, '沒有此操作的權限')
  return event
}

export function candidateFor(c: Context<Env>, candidateId: string, need: Need): { event: RecruitEvent; candidate: Candidate } {
  const candidate = c.get('repo').findCandidate(candidateId)
  if (!candidate) throw new HttpError(404, '找不到人選')
  return { event: eventFor(c, candidate.eventId, need), candidate }
}

/** Email templates (and recipients) are operator-only configuration. */
export function redactFor<E extends RecruitEvent>(event: E, role: EventRole | null): E {
  if (role === 'operator') return event
  return { ...event, transitions: event.transitions.map((t) => ({ ...t, actions: [] })) }
}

export function requireAdmin(c: Context<Env>) {
  if (!c.get('user').isAdmin) throw new HttpError(403, '僅限管理員')
}

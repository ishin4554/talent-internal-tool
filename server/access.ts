import type { Context } from 'hono'
import { canOperate, canScore, canView, roleFor } from '../shared/permissions.ts'
import { canSeeCandidate } from '../shared/roles.ts'
import type { Candidate, EventRole, OutboxEmail, RecruitEvent } from '../shared/types.ts'
import { type Env, HttpError } from './http.ts'

type Need = 'view' | 'operate' | 'score'
const CHECK = { view: canView, operate: canOperate, score: canScore }

/** Load an event with the current user's role on it, asserting the required level. */
export async function eventAccess(c: Context<Env>, eventId: string, need: Need): Promise<{ event: RecruitEvent; role: EventRole | null }> {
  const repo = c.get('repo')
  const user = c.get('user')
  const [event, perms] = await Promise.all([repo.findEvent(eventId), repo.permissionsForUser(user.id)])
  // 404 (not 403) for events the user cannot see, so ids are not probeable.
  if (!event || !canView(user, eventId, perms)) throw new HttpError(404, '找不到招募事件')
  if (!CHECK[need](user, eventId, perms)) throw new HttpError(403, '沒有此操作的權限')
  return { event, role: roleFor(user, eventId, perms) }
}

/** Load an event and assert the current user has the required level on it. */
export async function eventFor(c: Context<Env>, eventId: string, need: Need): Promise<RecruitEvent> {
  return (await eventAccess(c, eventId, need)).event
}

/** Scorers on an event with roles only reach applicants of the roles they interview (404 otherwise, like unknown ids). */
export async function candidateFor(c: Context<Env>, candidateId: string, need: Need): Promise<{ event: RecruitEvent; candidate: Candidate }> {
  const candidate = await c.get('repo').findCandidate(candidateId)
  if (!candidate) throw new HttpError(404, '找不到人選')
  const { event, role } = await eventAccess(c, candidate.eventId, need)
  if (!canSeeCandidate(event, role, c.get('user').id, candidate)) throw new HttpError(404, '找不到人選')
  return { event, candidate }
}

/** Email templates (and recipients) are operator-only configuration. */
export function redactFor<E extends RecruitEvent>(event: E, role: EventRole | null): E {
  if (role === 'operator') return event
  // undefined is dropped from the JSON response, so scorers never see apply email templates either.
  return { ...event, applyEmails: undefined, transitions: event.transitions.map((t) => ({ ...t, actions: [] })) }
}

export function requireAdmin(c: Context<Env>) {
  if (!c.get('user').isAdmin) throw new HttpError(403, '僅限管理員')
}

/** Outbox emails (bodies, recipients) are operator-only. */
export async function emailFor(c: Context<Env>, emailId: string): Promise<{ event: RecruitEvent; mail: OutboxEmail }> {
  const mail = await c.get('repo').findEmail(emailId)
  if (!mail) throw new HttpError(404, '找不到信件')
  return { event: await eventFor(c, mail.eventId, 'operate'), mail }
}

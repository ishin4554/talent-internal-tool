import type { EventInput } from '../shared/eventConfig.ts'
import { hasRoles, rolesOf, syncRoleField } from '../shared/roles.ts'
import type { Candidate, EventRole, RecruitEvent } from '../shared/types.ts'
import { HttpError } from './http.ts'
import type { Repo } from './repo.ts'

/**
 * Role settings on save (MIN-95): the role question follows the roles, interviewers must be existing users and a role
 * someone applied for cannot be removed. Returns the input to validate and store.
 */
export async function prepareRoles(repo: Repo, raw: EventInput, candidates: Candidate[] = [], eventId?: string): Promise<EventInput> {
  const revoked = new Set(eventId ? await repo.revokedInterviewers(eventId) : [])
  const cleaned = raw.roles ? { ...raw, roles: raw.roles.map((r) => ({ ...r, interviewerIds: r.interviewerIds.filter((id) => !revoked.has(id)) })) } : raw
  const input: EventInput = syncRoleField(cleaned)
  const roles = rolesOf(input)
  const wanted = [...new Set(roles.flatMap((r) => r.interviewerIds))]
  if (wanted.length > 0) {
    const known = new Set((await repo.listUsers()).map((u) => u.id))
    if (wanted.some((id) => !known.has(id))) throw new HttpError(400, '面試官裡有不存在的使用者，請重新整理後再選')
  }
  // Going back to no roles would let scorers appointed for one role see every applicant.
  if (roles.length === 0 && candidates.some((c) => c.roleId)) throw new HttpError(400, '已經有人依角色報名，不能把角色全部刪除')
  const kept = new Set(roles.map((r) => r.id))
  const orphan = candidates.find((c) => c.roleId && !kept.has(c.roleId))
  if (orphan) throw new HttpError(400, `仍有人報名要刪除的角色（${orphan.answers.appliedRole ?? orphan.roleId}），不能刪除`)
  return input
}

const interviewerIds = (e: Pick<RecruitEvent, 'roles'>) => new Set(rolesOf(e).flatMap((r) => r.interviewerIds))

/**
 * Removing every role makes an event role-less, where scorers see every applicant. Operators cannot grant that much
 * access, so only an admin may do it while the event has scorers.
 */
export async function checkRoleRemoval(repo: Repo, current: RecruitEvent, input: EventInput, isAdmin: boolean): Promise<void> {
  if (isAdmin || !hasRoles(current) || hasRoles(input)) return
  const scorers = (await repo.listPermissions()).some((p) => p.eventId === current.id && p.role === 'scorer')
  if (scorers) throw new HttpError(403, '刪除所有角色後，打分者會看到全部報名者；請管理員操作，或先請管理員調整打分者的權限')
}

/**
 * A newly appointed interviewer with no permission on the event gets scorer: enough to see and score their role's
 * applicants, not to change settings. Existing permissions (operator or scorer) and admins are left as they are.
 * Only interviewers not in `before` count as new, so a save never restores access an admin revoked.
 */
export async function grantInterviewers(repo: Repo, event: RecruitEvent, before?: Pick<RecruitEvent, 'roles'>): Promise<void> {
  const previous = before ? interviewerIds(before) : new Set<string>()
  const ids = [...interviewerIds(event)].filter((id) => !previous.has(id))
  if (ids.length === 0) return
  const admins = new Set((await repo.listUsers()).filter((u) => u.isAdmin).map((u) => u.id))
  // The repo checks "no permission and not revoked" and grants in one transaction, so a concurrent revoke always wins.
  await Promise.all(ids.filter((id) => !admins.has(id)).map((id) => repo.grantScorerUnlessRevoked(id, event.id)))
}

const withoutInterviewer = (e: RecruitEvent, userId: string): RecruitEvent =>
  e.roles ? { ...e, roles: e.roles.map((r) => ({ ...r, interviewerIds: r.interviewerIds.filter((id) => id !== userId) })) } : e

/** A deleted user stops interviewing everywhere (ids are never reused, so nothing to remember). */
export async function removeDeletedInterviewer(repo: Repo, userId: string): Promise<void> {
  const affected = (await repo.listEvents()).filter((e) => interviewerIds(e).has(userId))
  await Promise.all(affected.map((e) => repo.saveEvent(withoutInterviewer(e, userId))))
}

/**
 * An admin changed `userId`'s permission on the event. Revoking takes them off the interviewer lists and remembers it,
 * so a settings page loaded earlier cannot appoint (and re-grant) them again; granting any permission forgets that.
 */
export async function setEventAccess(repo: Repo, userId: string, eventId: string, role: EventRole | null): Promise<void> {
  if (role !== null) return repo.grantEventAccess(userId, eventId, role)
  await repo.revokeEventAccess(userId, eventId)
  const event = await repo.findEvent(eventId)
  if (event && interviewerIds(event).has(userId)) await repo.saveEvent(withoutInterviewer(event, userId))
}

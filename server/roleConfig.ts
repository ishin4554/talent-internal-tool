import type { EventInput } from '../shared/eventConfig.ts'
import { rolesOf, syncRoleField } from '../shared/roles.ts'
import type { Candidate, RecruitEvent } from '../shared/types.ts'
import { HttpError } from './http.ts'
import type { Repo } from './repo.ts'

/**
 * Role settings on save (MIN-95): the role question follows the roles, interviewers must be existing users and a role
 * someone applied for cannot be removed. Returns the input to validate and store.
 */
export async function prepareRoles(repo: Repo, raw: EventInput, candidates: Candidate[] = [], current?: RecruitEvent): Promise<EventInput> {
  // Never taken from the request: only admins change who is revoked.
  const { revokedInterviewerIds: _ignored, ...submitted } = raw
  const revoked = new Set(current?.revokedInterviewerIds ?? [])
  const cleaned = { ...submitted, roles: submitted.roles?.map((r) => ({ ...r, interviewerIds: r.interviewerIds.filter((id) => !revoked.has(id)) })) }
  const input: EventInput = syncRoleField(submitted.roles ? cleaned : submitted)
  const roles = rolesOf(input)
  const wanted = [...new Set(roles.flatMap((r) => r.interviewerIds))]
  if (wanted.length > 0) {
    const known = new Set((await repo.listUsers()).map((u) => u.id))
    if (wanted.some((id) => !known.has(id))) throw new HttpError(400, '面試官裡有不存在的使用者，請重新整理後再選')
  }
  const kept = new Set(roles.map((r) => r.id))
  const orphan = candidates.find((c) => c.roleId && !kept.has(c.roleId))
  if (orphan) throw new HttpError(400, `仍有人報名要刪除的角色（${orphan.answers.appliedRole ?? orphan.roleId}），不能刪除`)
  return current?.revokedInterviewerIds?.length ? { ...input, revokedInterviewerIds: current.revokedInterviewerIds } : input
}

const interviewerIds = (e: Pick<RecruitEvent, 'roles'>) => new Set(rolesOf(e).flatMap((r) => r.interviewerIds))

/**
 * A newly appointed interviewer with no permission on the event gets scorer: enough to see and score their role's
 * applicants, not to change settings. Existing permissions (operator or scorer) and admins are left as they are.
 * Only interviewers not in `before` count as new, so a save never restores access an admin revoked.
 */
export async function grantInterviewers(repo: Repo, event: RecruitEvent, before?: Pick<RecruitEvent, 'roles'>): Promise<void> {
  const previous = before ? interviewerIds(before) : new Set<string>()
  const ids = [...interviewerIds(event)].filter((id) => !previous.has(id))
  if (ids.length === 0) return
  // Re-read revocations just before granting, to keep the window for a concurrent admin revoke as small as possible.
  const [perms, users, fresh] = await Promise.all([repo.listPermissions(), repo.listUsers(), repo.findEvent(event.id)])
  const admins = new Set(users.filter((u) => u.isAdmin).map((u) => u.id))
  const member = new Set(perms.filter((p) => p.eventId === event.id).map((p) => p.userId))
  const revoked = new Set(fresh?.revokedInterviewerIds ?? [])
  await Promise.all(ids.filter((id) => !member.has(id) && !admins.has(id) && !revoked.has(id)).map((id) => repo.setPermission(id, event.id, 'scorer')))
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
export async function syncRevocation(repo: Repo, userId: string, eventId: string, revoked: boolean): Promise<void> {
  const event = await repo.findEvent(eventId)
  if (!event) return
  const others = (event.revokedInterviewerIds ?? []).filter((id) => id !== userId)
  const next = revoked ? { ...withoutInterviewer(event, userId), revokedInterviewerIds: [...others, userId] } : { ...event, revokedInterviewerIds: others }
  if (!revoked && others.length === (event.revokedInterviewerIds ?? []).length) return
  await repo.saveEvent(next)
}

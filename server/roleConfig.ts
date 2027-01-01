import type { EventInput } from '../shared/eventConfig.ts'
import { rolesOf, syncRoleField } from '../shared/roles.ts'
import type { Candidate, RecruitEvent } from '../shared/types.ts'
import { HttpError } from './http.ts'
import type { Repo } from './repo.ts'

/**
 * Role settings on save (MIN-95): the role question follows the roles, interviewers must be existing users and a role
 * someone applied for cannot be removed. Returns the input to validate and store.
 */
export async function prepareRoles(repo: Repo, raw: EventInput, candidates: Candidate[] = []): Promise<EventInput> {
  const input = syncRoleField(raw)
  const roles = rolesOf(input)
  const wanted = [...new Set(roles.flatMap((r) => r.interviewerIds))]
  if (wanted.length > 0) {
    const known = new Set((await repo.listUsers()).map((u) => u.id))
    if (wanted.some((id) => !known.has(id))) throw new HttpError(400, '面試官裡有不存在的使用者，請重新整理後再選')
  }
  const kept = new Set(roles.map((r) => r.id))
  const orphan = candidates.find((c) => c.roleId && !kept.has(c.roleId))
  if (orphan) throw new HttpError(400, `仍有人報名要刪除的角色（${orphan.answers.appliedRole ?? orphan.roleId}），不能刪除`)
  return input
}

/**
 * An interviewer with no permission on the event gets scorer: enough to see and score their role's applicants, not to
 * change settings. Existing permissions (operator or scorer) and admins are left as they are.
 */
export async function grantInterviewers(repo: Repo, event: RecruitEvent): Promise<void> {
  const ids = [...new Set(rolesOf(event).flatMap((r) => r.interviewerIds))]
  if (ids.length === 0) return
  const [perms, users] = await Promise.all([repo.listPermissions(), repo.listUsers()])
  const admins = new Set(users.filter((u) => u.isAdmin).map((u) => u.id))
  const member = new Set(perms.filter((p) => p.eventId === event.id).map((p) => p.userId))
  await Promise.all(ids.filter((id) => !member.has(id) && !admins.has(id)).map((id) => repo.setPermission(id, event.id, 'scorer')))
}

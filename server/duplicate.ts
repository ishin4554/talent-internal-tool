import { duplicateEventInput } from '../shared/duplicate.ts'
import type { RecruitEvent, User } from '../shared/types.ts'
import type { Repo } from './repo.ts'

export interface DuplicateOptions {
  actor: User
  /** Give everyone on the source event the same role on the copy. */
  copyMembers: boolean
}

/** Copy an event's config into a new event. Candidates, scores and mail stay with the source. */
export async function duplicateEvent(repo: Repo, source: RecruitEvent, { actor, copyMembers }: DuplicateOptions): Promise<RecruitEvent> {
  const copy = await repo.createEvent(duplicateEventInput(source))
  const members = copyMembers ? (await repo.listPermissions()).filter((p) => p.eventId === source.id) : []
  await Promise.all(members.map((p) => repo.setPermission(p.userId, copy.id, p.role)))
  // A non-admin operator must keep access to what they just created.
  if (!actor.isAdmin) await repo.setPermission(actor.id, copy.id, 'operator')
  return copy
}

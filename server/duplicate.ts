import { duplicateEventInput } from '../shared/duplicate.ts'
import type { RecruitEvent } from '../shared/types.ts'
import type { Repo } from './repo.ts'
import { grantInterviewers } from './roleConfig.ts'

export interface DuplicateOptions {
  /** Give everyone on the source event the same role on the copy. */
  copyMembers: boolean
}

/**
 * Copy an event's config into a new event. Candidates, scores and mail stay with the source.
 * Callers must be admins: this creates an event and may grant roles, both admin-only.
 */
export async function duplicateEvent(repo: Repo, source: RecruitEvent, { copyMembers }: DuplicateOptions): Promise<RecruitEvent> {
  // Interviewers are people on the event, so they follow the same "copy members" choice.
  const copy = await repo.createEvent(duplicateEventInput(source, { keepInterviewers: copyMembers }))
  const members = copyMembers ? (await repo.listPermissions()).filter((p) => p.eventId === source.id) : []
  await Promise.all(members.map((p) => repo.setPermission(p.userId, copy.id, p.role)))
  if (copyMembers) await grantInterviewers(repo, copy)
  return copy
}

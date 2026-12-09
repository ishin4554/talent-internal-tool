import type { EventPermission, EventRole, User } from './types.ts'

export function roleFor(user: User, eventId: string, perms: EventPermission[]): EventRole | null {
  if (user.isAdmin) return 'operator'
  return perms.find((p) => p.userId === user.id && p.eventId === eventId)?.role ?? null
}

export const canView = (user: User, eventId: string, perms: EventPermission[]) =>
  roleFor(user, eventId, perms) !== null

/** Operators manage config and move candidates. Admins are implicit operators everywhere. */
export const canOperate = (user: User, eventId: string, perms: EventPermission[]) =>
  roleFor(user, eventId, perms) === 'operator'

/** Both operators and scorers may fill scorecards. */
export const canScore = canView

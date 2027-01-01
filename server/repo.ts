import type { EventInput } from '../shared/eventConfig.ts'
import type { Candidate, EventPermission, EventRole, InterviewerSlots, OutboxEmail, OutboxStatus, RecruitEvent, RoleSchedule, Score, User } from '../shared/types.ts'
import { mergeGroupedEmail } from '../shared/workflow.ts'

export interface LoginCode {
  challengeHash: string
  email: string
  codeHash: string
  createdAt: string
  expiresAt: string
  attempts: number
}

export type NewUser = Omit<User, 'id' | 'isAdmin'> & { isAdmin?: boolean }
export type NewEmail = Omit<OutboxEmail, 'id' | 'createdAt' | 'status'>
export type EmailPatch = Partial<Pick<OutboxEmail, 'to' | 'subject' | 'body' | 'status'>>
export type ScoreInput = Omit<Score, 'id' | 'updatedAt'>
export type SlotsInput = Omit<InterviewerSlots, 'updatedAt'>
export type ScheduleChange = (current: RoleSchedule | null) => Pick<RoleSchedule, 'time'>
export interface RepoOptions {
  now?: () => string
}

export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000

export class EmailTakenError extends Error {
  constructor(email: string) {
    super(`Email already registered: ${email}`)
  }
}

/** Persistence port. Implemented by SQLite (local dev / E2E) and Firestore (production). */
export interface Repo {
  now: () => string

  // users & sessions
  listUsers(): Promise<User[]>
  findUserByEmail(email: string): Promise<User | null>
  findUser(id: string): Promise<User | null>
  /** Throws EmailTakenError when the (lower-cased) email already exists. */
  createUser(input: NewUser): Promise<User>
  updateUser(id: string, patch: { name?: string; isAdmin?: boolean }): Promise<User | null>
  /**
   * One-time per database: create `email` as admin unless it exists. Later calls do nothing, so a deleted
   * or demoted bootstrap admin is not resurrected by the next (cold) start. Returns true if it created the admin.
   */
  bootstrapAdmin(email: string): Promise<boolean>
  /** Also removes the user's sessions and permissions. */
  deleteUser(id: string): Promise<void>
  createSession(userId: string): Promise<string>
  userForSession(token: string): Promise<User | null>
  deleteSession(token: string): Promise<void>

  // login codes: one row per requesting browser (challenge), so another browser cannot burn your code
  findLoginCode(challengeHash: string): Promise<LoginCode | null>
  insertLoginCode(c: LoginCode): Promise<void>
  /** Atomically take one guess on a code; false once `maxAttempts` were taken (or the code is gone). */
  reserveLoginAttempt(challengeHash: string, maxAttempts: number): Promise<boolean>
  deleteLoginCode(challengeHash: string): Promise<void>
  deleteLoginCodesFor(email: string): Promise<void>
  addLoginEvent(email: string, kind: 'issue' | 'fail'): Promise<string>
  countLoginEvents(email: string, kind: 'issue' | 'fail', sinceIso: string): Promise<number>
  /** Atomically check the resend interval and hourly cap for an email and record the issue; false = throttled. */
  acquireIssueSlot(email: string, nowIso: string, resendMs: number, maxPerHour: number): Promise<boolean>
  purgeLoginData(nowIso: string, eventsBeforeIso: string): Promise<void>

  // permissions
  listPermissions(): Promise<EventPermission[]>
  permissionsForUser(userId: string): Promise<EventPermission[]>
  setPermission(userId: string, eventId: string, role: EventRole | null): Promise<void>

  // events
  listEvents(): Promise<RecruitEvent[]>
  findEvent(id: string): Promise<RecruitEvent | null>
  createEvent(input: EventInput): Promise<RecruitEvent>
  saveEvent(event: RecruitEvent): Promise<RecruitEvent>

  // candidates
  listCandidates(eventId: string): Promise<Candidate[]>
  countCandidates(eventId: string): Promise<number>
  findCandidate(id: string): Promise<Candidate | null>
  insertCandidate(c: Candidate): Promise<Candidate>
  saveCandidate(c: Candidate): Promise<Candidate>
  /**
   * Persist a stage change and queue its emails atomically, but only if the stored candidate is still in
   * `expectedStageId`. Returns null when someone else moved the candidate first. Emails with a `group` are merged
   * into a pending email of the same group and recipient when possible (see mergeGroupedEmail).
   */
  commitMove(next: Candidate, expectedStageId: string, emails: NewEmail[]): Promise<OutboxEmail[] | null>

  /**
   * Atomically set (or, with null, clear) the role of the given candidates of `eventId`; ids of other events or unknown
   * ids are skipped. Returns the updated candidates.
   */
  setCandidateRoles(eventId: string, candidateIds: string[], roleId: string | null): Promise<Candidate[]>

  /**
   * Atomically mark that the application emails for (event, applicant email) were sent; false if already marked.
   * Keeps a public form from mailing the same address twice, even for simultaneous submissions.
   */
  claimApplyMail(eventId: string, email: string): Promise<boolean>

  // scores
  scoresForCandidate(candidateId: string): Promise<Score[]>
  scoresForEvent(eventId: string): Promise<Score[]>
  upsertScore(input: ScoreInput): Promise<Score>

  // interview scheduling (MIN-95)
  interviewerSlotsForEvent(eventId: string): Promise<InterviewerSlots[]>
  /** Replaces one interviewer's slots for one role. */
  saveInterviewerSlots(input: SlotsInput): Promise<InterviewerSlots>
  schedulesForEvent(eventId: string): Promise<RoleSchedule[]>
  /** Atomically read-modify-write one role's schedule. */
  updateSchedule(eventId: string, roleId: string, change: ScheduleChange): Promise<RoleSchedule>

  /**
   * Users an admin removed from an event. Kept apart from the event so a settings save can never drop it: they cannot
   * be appointed interviewer there again until an admin grants them a permission on it.
   */
  revokedInterviewers(eventId: string): Promise<string[]>
  /** Atomically record the revocation and remove the user's permission on the event. */
  revokeEventAccess(userId: string, eventId: string): Promise<void>
  /** Atomically set a permission an admin granted and forget any revocation. */
  grantEventAccess(userId: string, eventId: string, role: EventRole): Promise<void>
  /** Atomically give scorer only if the user has no permission on the event and was not revoked there; true if granted. */
  grantScorerUnlessRevoked(userId: string, eventId: string): Promise<boolean>

  // outbox
  insertEmail(e: NewEmail): Promise<OutboxEmail>
  saveEmail(mail: OutboxEmail): Promise<OutboxEmail>
  findEmail(id: string): Promise<OutboxEmail | null>
  /** Atomically move a pending / failed email to `sending`; null if it is gone or in any other status (no double send). */
  claimEmail(id: string): Promise<OutboxEmail | null>
  /** Atomically apply `patch` only if the stored status is in `allowed`; null otherwise (stale writers never revert a sent mail). */
  updateEmailIf(id: string, allowed: readonly OutboxStatus[], patch: EmailPatch): Promise<OutboxEmail | null>
  /** Atomically delete only if the stored status is in `allowed`; false otherwise. */
  deleteEmailIf(id: string, allowed: readonly OutboxStatus[]): Promise<boolean>
  outboxForEvent(eventId: string): Promise<OutboxEmail[]>
  outboxForCandidate(candidateId: string): Promise<OutboxEmail[]>
}

export const isoNow = () => new Date().toISOString()
export const byAdminThenEmail = (a: User, b: User) => Number(b.isAdmin) - Number(a.isAdmin) || a.email.localeCompare(b.email)

/**
 * Split a move's emails into merges into `pending` (same-group interviewer emails) and new emails. Each merged
 * email absorbs every later email of its group and recipient, so a batch never produces two emails for one group.
 */
export function planQueue(pending: OutboxEmail[], emails: NewEmail[]): { merged: OutboxEmail[]; fresh: NewEmail[] } {
  const merged = new Map<string, OutboxEmail>()
  const fresh: NewEmail[] = []
  for (const e of emails) {
    const target = e.group ? [...merged.values(), ...pending].find((m) => mergeGroupedEmail(m, e) !== null) : undefined
    if (target) merged.set(target.id, mergeGroupedEmail(target, e)!)
    else fresh.push(e)
  }
  return { merged: [...merged.values()], fresh }
}

/** `c` with `roleId` set, or without the key when null (未指定). */
export function withRole(c: Candidate, roleId: string | null | undefined): Candidate {
  const { roleId: _old, ...rest } = c
  return roleId ? { ...rest, roleId } : rest
}

/**
 * A stored role schedule with only the fields this version knows. Versions before the MIN-95 revision also stored
 * individual times (`individual`); they are dropped on read, so they never reach mail or the UI.
 */
export function toSchedule(raw: RoleSchedule | null): RoleSchedule | null {
  if (!raw) return null
  return { eventId: raw.eventId, roleId: raw.roleId, time: typeof raw.time === 'string' ? raw.time : null, updatedAt: raw.updatedAt }
}

/** The stored schedule after `change`: always rebuilt from known fields, never carrying old ones along. */
export const nextSchedule = (eventId: string, roleId: string, current: RoleSchedule | null, change: ScheduleChange, at: string): RoleSchedule =>
  ({ eventId, roleId, time: change(current).time ?? null, updatedAt: at })

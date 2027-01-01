import type { AvailabilityInvite } from '../shared/availability.ts'
import type { EventInput } from '../shared/eventConfig.ts'
import type { Candidate, EventPermission, EventRole, OutboxEmail, OutboxStatus, RecruitEvent, Score, User } from '../shared/types.ts'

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
   * `expectedStageId`. Returns null when someone else moved the candidate first.
   */
  commitMove(next: Candidate, expectedStageId: string, emails: NewEmail[]): Promise<OutboxEmail[] | null>

  /**
   * Atomically mark that the application emails for (event, applicant email) were sent; false if already marked.
   * Keeps a public form from mailing the same address twice, even for simultaneous submissions.
   */
  claimApplyMail(eventId: string, email: string): Promise<boolean>

  // scores
  scoresForCandidate(candidateId: string): Promise<Score[]>
  scoresForEvent(eventId: string): Promise<Score[]>
  upsertScore(input: ScoreInput): Promise<Score>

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

  // time survey links (one per candidate × survey stage)
  /** Insert or replace the invite for (candidateId, stageId); the previous token stops resolving. */
  saveInvite(invite: AvailabilityInvite): Promise<AvailabilityInvite>
  findInviteByToken(token: string): Promise<AvailabilityInvite | null>
  /** Atomically store the applicant's picks, only while `token` is still the current one; null otherwise. */
  updateInviteSlots(token: string, slots: string[], submittedAt: string): Promise<AvailabilityInvite | null>
  invitesForEvent(eventId: string): Promise<AvailabilityInvite[]>
  invitesForCandidate(candidateId: string): Promise<AvailabilityInvite[]>
}

export const isoNow = () => new Date().toISOString()
export const byAdminThenEmail = (a: User, b: User) => Number(b.isAdmin) - Number(a.isAdmin) || a.email.localeCompare(b.email)

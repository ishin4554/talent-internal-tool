// Domain model shared by server and web.

export type EventRole = 'operator' | 'scorer'

export interface User {
  id: string
  email: string
  name: string
  isAdmin: boolean
}

export interface EventPermission {
  userId: string
  eventId: string
  role: EventRole
}

/**
 * select = dropdown (one value), radio = radio buttons (one value), checkbox = a single yes/no tick,
 * checkboxes = multi-select (string[]), section = a heading with text that collects no answer,
 * availability = pick interview time slots on a day × time grid (string[] of slot ids).
 */
export type FieldType = 'text' | 'textarea' | 'email' | 'url' | 'number' | 'select' | 'radio' | 'checkbox' | 'checkboxes' | 'section' | 'availability'

export const FIELD_TYPES: readonly FieldType[] = ['text', 'textarea', 'email', 'url', 'number', 'select', 'radio', 'checkbox', 'checkboxes', 'section', 'availability']

/** Field types that pick from `options`. */
export const OPTION_TYPES: readonly FieldType[] = ['select', 'radio', 'checkboxes']

export interface FormField {
  key: string
  label: string
  type: FieldType
  required: boolean
  options?: string[]
  /** Help text shown under the question (for a section: its body, basic formatting allowed). */
  description?: string
  /** checkboxes only: every option must be ticked (e.g. a confirmation list). */
  requireAll?: boolean
  /** System fields (name / email) cannot be removed from the form. */
  system?: boolean
  /** availability only: which days and times applicants can pick. */
  availability?: AvailabilityConfig
}

export interface ScoreCriterion {
  id: string
  label: string
  max: number
}

/**
 * Time question (可面試時段) settings. Dates are YYYY-MM-DD and times HH:MM, both Taiwan wall-clock time;
 * applicants pick from every `slotMinutes` slot between dayStart and dayEnd on each day of the range.
 */
export interface AvailabilityConfig {
  startDate: string
  endDate: string
  dayStart: string
  dayEnd: string
  slotMinutes: number
}

export interface Stage {
  id: string
  name: string
  /** Empty array = no scorecard for this stage. */
  criteria: ScoreCriterion[]
}

/** interviewers = the users assigned to the candidate's role (only events with roles). */
export type EmailRecipient = 'candidate' | 'custom' | 'interviewers'

export interface EmailAction {
  type: 'email'
  recipient: EmailRecipient
  /** Comma separated addresses, only for recipient === 'custom'. */
  customTo?: string
  subject: string
  body: string
}

export interface Transition {
  id: string
  from: string
  to: string
  actions: EmailAction[]
}

/** Emails sent as soon as an application is submitted (no operator review). Off unless enabled. */
export interface ApplyEmails {
  enabled: boolean
  actions: EmailAction[]
}

export type EventStatus = 'draft' | 'open' | 'closed'

/**
 * A role this event recruits for (MIN-95). Applicants of one role interview together; `interviewerIds` are the users
 * who interview (and score) them. Being an interviewer does not change the user's event permission level.
 */
export interface RecruitRole {
  id: string
  name: string
  interviewerIds: string[]
}

export interface RecruitEvent {
  id: string
  title: string
  targetRole: string
  jd: string
  headcount: number
  status: EventStatus
  formFields: FormField[]
  stages: Stage[]
  transitions: Transition[]
  /** Missing on events created before MIN-65 = off. */
  applyEmails?: ApplyEmails
  /** Missing / empty = an event without roles (everything works as before MIN-95). */
  roles?: RecruitRole[]
  /** Key of the 可面試時段 question used to schedule role interviews; with only one such question it is used automatically. */
  scheduleFieldKey?: string
  /**
   * Server-managed: users an admin removed from this event. They cannot be appointed interviewer again (a stale
   * settings page would otherwise hand their access back) until an admin grants them a permission on it.
   */
  revokedInterviewerIds?: string[]
  createdAt: string
}

export type AnswerValue = string | number | boolean | string[]
export type Answers = Record<string, AnswerValue>

export interface StageChange {
  from: string | null
  to: string
  byUserId: string | null
  at: string
}

export interface Candidate {
  id: string
  eventId: string
  stageId: string
  name: string
  email: string
  answers: Answers
  history: StageChange[]
  createdAt: string
  /** Same email already applied to this event; kept for operators to review. */
  duplicate?: boolean
  /** The role picked on the application form (events with roles only). */
  roleId?: string
}

export interface Score {
  id: string
  candidateId: string
  stageId: string
  userId: string
  values: Record<string, number>
  comment: string
  updatedAt: string
}

export interface OutboxEmail {
  id: string
  eventId: string
  candidateId: string
  to: string
  subject: string
  body: string
  createdAt: string
  /**
   * pending (待寄出, waits for an operator to confirm) → sending → sent | failed | logged.
   * logged = no mail service configured, only recorded here. pending / failed can be cancelled (kept as a record).
   */
  status: OutboxStatus
  error?: string
  /** Last time delivery was attempted. */
  attemptedAt?: string
  /** When the email was sent (or logged). */
  sentAt?: string
  /**
   * Interviewer emails of one transition, role and interview time are merged into one pending email per interviewer.
   * Present only on such emails; see mergeGroupedEmail.
   */
  group?: EmailGroup
}

export interface EmailGroup {
  key: string
  candidateIds: string[]
  candidateNames: string[]
  /** Template and variables it was rendered from, so another candidate can be merged in. */
  template: { subject: string; body: string }
  vars: Record<string, string>
  /** What the template rendered to last; an operator edit makes the mail differ and stops further merging. */
  rendered: { subject: string; body: string }
}

/** One interviewer's available slots for one role (MIN-95). */
export interface InterviewerSlots {
  eventId: string
  roleId: string
  userId: string
  slots: string[]
  updatedAt: string
}

/** The confirmed interview time of one role, plus individual times for applicants who cannot make it. */
export interface RoleSchedule {
  eventId: string
  roleId: string
  /** Slot id (e.g. 2027-01-18T19:00) of the schedule question; null = not confirmed yet. */
  time: string | null
  individual: Record<string, string>
  updatedAt: string
}

export type OutboxStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'logged' | 'cancelled'

/** Statuses an operator can still edit, send, cancel or delete. */
export const REVIEWABLE: readonly OutboxStatus[] = ['pending', 'failed']

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

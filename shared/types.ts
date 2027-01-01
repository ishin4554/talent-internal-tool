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
 * checkboxes = multi-select (string[]), section = a heading with text that collects no answer.
 */
export type FieldType = 'text' | 'textarea' | 'email' | 'url' | 'number' | 'select' | 'radio' | 'checkbox' | 'checkboxes' | 'section'

export const FIELD_TYPES: readonly FieldType[] = ['text', 'textarea', 'email', 'url', 'number', 'select', 'radio', 'checkbox', 'checkboxes', 'section']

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
}

export interface ScoreCriterion {
  id: string
  label: string
  max: number
}

/**
 * Time survey (時間調查) settings. Dates are YYYY-MM-DD and times HH:MM, both local (Taiwan) wall-clock time;
 * applicants pick from every `slotMinutes` slot between dayStart and dayEnd on each day of the range.
 */
export interface AvailabilityConfig {
  startDate: string
  endDate: string
  dayStart: string
  dayEnd: string
  slotMinutes: number
  /** A link stops working this many days after it was issued (resending issues a new one). */
  linkTtlDays: number
}

export interface Stage {
  id: string
  name: string
  /** Empty array = no scorecard for this stage. */
  criteria: ScoreCriterion[]
  /** Set = a time survey stage: no scorecard, candidates get a link to pick the times they can interview. */
  availability?: AvailabilityConfig
}

export type EmailRecipient = 'candidate' | 'custom'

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
}

export type OutboxStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'logged' | 'cancelled'

/** Statuses an operator can still edit, send, cancel or delete. */
export const REVIEWABLE: readonly OutboxStatus[] = ['pending', 'failed']

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

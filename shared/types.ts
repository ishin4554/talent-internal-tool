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

export type FieldType = 'text' | 'textarea' | 'email' | 'url' | 'number' | 'select' | 'checkbox'

export interface FormField {
  key: string
  label: string
  type: FieldType
  required: boolean
  options?: string[]
  /** System fields (name / email) cannot be removed from the form. */
  system?: boolean
}

export interface ScoreCriterion {
  id: string
  label: string
  max: number
}

export interface Stage {
  id: string
  name: string
  /** Empty array = no scorecard for this stage. */
  criteria: ScoreCriterion[]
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
  createdAt: string
}

export type Answers = Record<string, string | number | boolean>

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

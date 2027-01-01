import { formatFieldAnswer } from './answers.ts'
import { sanitizeApplicantName } from './mailSafety.ts'
import { roleNameOf } from './roles.ts'
import { renderTemplate } from './template.ts'
import type { Candidate, EmailAction, EmailGroup, OutboxEmail, RecruitEvent, Result, Stage } from './types.ts'

export interface OutgoingEmail {
  to: string
  subject: string
  body: string
  /** Interviewer emails only: lets the outbox merge candidates of one group into one email. */
  group?: EmailGroup
}

/** What a move needs beyond the event and candidate (MIN-95): looked up by the server. */
export interface MoveContext {
  /** The candidate's interview time, already formatted ("1/18（一）19:30–20:00"); empty when not scheduled. */
  interviewTime: string
  /** Addresses of the interviewers assigned to the candidate's role. */
  interviewerEmails: string[]
}

export interface MoveOutcome {
  candidate: Candidate
  emails: OutgoingEmail[]
}

export function allowedTargets(event: RecruitEvent, fromStageId: string): Stage[] {
  const targetIds = new Set(event.transitions.filter((t) => t.from === fromStageId).map((t) => t.to))
  return event.stages.filter((s) => targetIds.has(s.id))
}

/** A stage with no outgoing transition is an end state (e.g. 錄取／未錄取): once there, a candidate cannot move back. */
export function isFinalStage(event: Pick<RecruitEvent, 'transitions'>, stageId: string): boolean {
  return !event.transitions.some((t) => t.from === stageId)
}

const stageName = (event: RecruitEvent, id: string) => event.stages.find((s) => s.id === id)?.name ?? ''

export function templateVars(
  event: RecruitEvent,
  cand: Candidate,
  fromId: string,
  toId: string,
  extra: { interviewTime?: string } = {},
): Record<string, string> {
  const fields = new Map(event.formFields.map((f) => [f.key, f]))
  const answers = Object.fromEntries(
    Object.entries(cand.answers).map(([k, v]) => {
      const field = fields.get(k)
      // Time answers read as merged ranges; everything else keeps its raw text (e.g. true stays "true").
      if (field?.type === 'availability') return [k, formatFieldAnswer(field, v)]
      return [k, Array.isArray(v) ? v.join('、') : String(v)]
    }),
  )
  return {
    ...answers,
    name: cand.name,
    email: cand.email,
    event: event.title,
    role: roleNameOf(event, cand),
    interviewTime: extra.interviewTime ?? '',
    from: stageName(event, fromId),
    to: stageName(event, toId),
  }
}

/**
 * Variables for the automatic email to the applicant. Anyone can submit the public form with someone else's address,
 * so this email must not carry text they typed: only recruiter-set values, their own (validated) address and a cleaned
 * name. Form answer keys are left out, so they render empty.
 */
export function applicantVars(event: RecruitEvent, cand: Candidate, toId: string): Record<string, string> {
  return {
    name: sanitizeApplicantName(cand.name),
    email: cand.email,
    event: event.title,
    role: roleNameOf(event, cand),
    from: '',
    to: stageName(event, toId),
  }
}

/** Variables that {{…}} may use in an apply email's template, by who receives it (the settings page lists these). */
export const APPLICANT_SAFE_VARS = ['name', 'email', 'event', 'role', 'to'] as const

/** Applicant-controlled values must never introduce extra mail headers. */
const singleLine = (s: string) => s.replace(/[\r\n]+/g, ' ')

function recipients(action: EmailAction, cand: Candidate, interviewerEmails: string[] = []): string[] {
  if (action.recipient === 'candidate') return [cand.email]
  if (action.recipient === 'interviewers') return interviewerEmails
  return (action.customTo ?? '').split(',').map((s) => s.trim()).filter(Boolean)
}

type RenderedEmail = Omit<OutgoingEmail, 'to'>

function render(action: EmailAction, vars: Record<string, string>): RenderedEmail {
  return { subject: singleLine(renderTemplate(action.subject, vars)), body: renderTemplate(action.body, vars) }
}

function renderActions(actions: EmailAction[], cand: Candidate, varsFor: (a: EmailAction) => Record<string, string>): OutgoingEmail[] {
  return actions.flatMap((action) => {
    const mail = render(action, varsFor(action))
    return recipients(action, cand).map((to) => ({ to: singleLine(to), ...mail }))
  })
}

/** One apply email's subject and body: restricted variables when it goes to the applicant, all of them for staff. */
export function renderApplyAction(event: RecruitEvent, cand: Candidate, action: EmailAction): RenderedEmail {
  const vars = action.recipient === 'candidate' ? applicantVars(event, cand, cand.stageId) : templateVars(event, cand, '', cand.stageId)
  return render(action, vars)
}

/** Emails to send when `cand` has just applied; `{{to}}` is the first stage, `{{from}}` is empty. */
export function applyEmailsFor(event: RecruitEvent, cand: Candidate): OutgoingEmail[] {
  if (!event.applyEmails?.enabled) return []
  const staffVars = templateVars(event, cand, '', cand.stageId)
  const mineVars = applicantVars(event, cand, cand.stageId)
  return renderActions(event.applyEmails.actions, cand, (a) => (a.recipient === 'candidate' ? mineVars : staffVars))
}

export function moveCandidate(
  event: RecruitEvent,
  cand: Candidate,
  toStageId: string,
  byUserId: string,
  now: string,
  ctx: MoveContext = { interviewTime: '', interviewerEmails: [] },
): Result<MoveOutcome> {
  const transition = event.transitions.find((t) => t.from === cand.stageId && t.to === toStageId)
  if (!transition) return { ok: false, error: '此狀態切換未在招募流程中設定' }

  const base = templateVars(event, cand, cand.stageId, toStageId, { interviewTime: ctx.interviewTime })
  const plain = transition.actions.filter((a) => a.recipient !== 'interviewers')
  // One group per interviewer action, so two such emails on a transition never merge into each other.
  const groupKey = (i: number) => `${transition.id}|${i}|${cand.roleId ?? ''}|${ctx.interviewTime}`
  const emails = [
    ...renderActions(plain, cand, () => base),
    ...transition.actions.flatMap((action, i) =>
      action.recipient === 'interviewers' ? interviewerEmails(action, cand, base, groupKey(i), ctx.interviewerEmails) : [],
    ),
  ]
  const candidate: Candidate = {
    ...cand,
    stageId: toStageId,
    history: [...cand.history, { from: cand.stageId, to: toStageId, byUserId, at: now }],
  }
  return { ok: true, value: { candidate, emails } }
}

const SAFE = new Set<string>(APPLICANT_SAFE_VARS)

/**
 * Variables an interviewer email may use: it can cover several candidates, so per-candidate values ({{name}}, answers)
 * would show only the first one's.
 */
export const INTERVIEWER_VARS = ['event', 'role', 'interviewTime', 'candidates', 'from', 'to'] as const
const INTERVIEWER_SAFE = new Set<string>(INTERVIEWER_VARS)

/** Variables an interviewer email uses that it cannot fill correctly, in order of first use. */
export function blockedInterviewerVars(action: EmailAction): string[] {
  if (action.recipient !== 'interviewers') return []
  const used = [...`${action.subject}\n${action.body}`.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1])
  return [...new Set(used)].filter((k) => !INTERVIEWER_SAFE.has(k))
}

/** Variables an email to the applicant uses that will render empty (e.g. form answers), in order of first use. */
export function blockedApplicantVars(action: EmailAction): string[] {
  if (action.recipient !== 'candidate') return []
  const used = [...`${action.subject}\n${action.body}`.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1])
  return [...new Set(used)].filter((k) => !SAFE.has(k))
}

/** Interviewer mail lists the group's candidates in {{candidates}}. */
function renderGroup(template: EmailGroup['template'], vars: Record<string, string>, names: string[]): RenderedEmail {
  return render({ type: 'email', recipient: 'interviewers', ...template }, { ...vars, candidates: names.join('、') })
}

function interviewerEmails(action: EmailAction, cand: Candidate, vars: Record<string, string>, key: string, to: string[]): OutgoingEmail[] {
  const template = { subject: action.subject, body: action.body }
  const names = [cand.name]
  const rendered = renderGroup(template, vars, names)
  const group: EmailGroup = { key, candidateIds: [cand.id], candidateNames: names, template, vars, rendered }
  return to.map((addr) => ({ to: singleLine(addr), ...rendered, group }))
}

/**
 * Adds `incoming`'s candidate to a pending interviewer email of the same group and recipient, so interviewers get
 * one email per role and time instead of one per candidate. null when it cannot merge: another group or recipient,
 * no longer pending, or an operator edited it (then the edit is kept and the caller queues a separate email).
 */
export function mergeGroupedEmail(existing: OutboxEmail, incoming: OutgoingEmail): OutboxEmail | null {
  const g = existing.group
  const add = incoming.group
  if (!g || !add || g.key !== add.key || existing.to !== incoming.to || existing.status !== 'pending') return null
  if (g.template.subject !== add.template.subject || g.template.body !== add.template.body) return null
  if (existing.subject !== g.rendered.subject || existing.body !== g.rendered.body) return null
  if (add.candidateIds.every((id) => g.candidateIds.includes(id))) return existing
  const fresh = add.candidateIds.map((id, i) => ({ id, name: add.candidateNames[i] })).filter((c) => !g.candidateIds.includes(c.id))
  const candidateNames = [...g.candidateNames, ...fresh.map((c) => c.name)]
  const rendered = renderGroup(g.template, g.vars, candidateNames)
  return { ...existing, ...rendered, group: { ...g, candidateIds: [...g.candidateIds, ...fresh.map((c) => c.id)], candidateNames, rendered } }
}

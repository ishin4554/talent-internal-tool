import { renderTemplate } from './template.ts'
import type { Candidate, EmailAction, RecruitEvent, Result, Stage } from './types.ts'

export interface OutgoingEmail {
  to: string
  subject: string
  body: string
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

export function templateVars(event: RecruitEvent, cand: Candidate, fromId: string, toId: string): Record<string, string> {
  const stageName = (id: string) => event.stages.find((s) => s.id === id)?.name ?? ''
  const answers = Object.fromEntries(Object.entries(cand.answers).map(([k, v]) => [k, Array.isArray(v) ? v.join('、') : String(v)]))
  return {
    ...answers,
    name: cand.name,
    email: cand.email,
    event: event.title,
    role: event.targetRole,
    from: stageName(fromId),
    to: stageName(toId),
  }
}

/** Applicant-controlled values must never introduce extra mail headers. */
const singleLine = (s: string) => s.replace(/[\r\n]+/g, ' ')

function recipients(action: EmailAction, cand: Candidate): string[] {
  if (action.recipient === 'candidate') return [cand.email]
  return (action.customTo ?? '').split(',').map((s) => s.trim()).filter(Boolean)
}

function renderActions(actions: EmailAction[], cand: Candidate, vars: Record<string, string>): OutgoingEmail[] {
  return actions.flatMap((action) =>
    recipients(action, cand).map((to) => ({
      to: singleLine(to),
      subject: singleLine(renderTemplate(action.subject, vars)),
      body: renderTemplate(action.body, vars),
    })),
  )
}

/** Emails to send when `cand` has just applied; `{{to}}` is the first stage, `{{from}}` is empty. */
export function applyEmailsFor(event: RecruitEvent, cand: Candidate): OutgoingEmail[] {
  if (!event.applyEmails?.enabled) return []
  return renderActions(event.applyEmails.actions, cand, templateVars(event, cand, '', cand.stageId))
}

export function moveCandidate(
  event: RecruitEvent,
  cand: Candidate,
  toStageId: string,
  byUserId: string,
  now: string,
): Result<MoveOutcome> {
  const transition = event.transitions.find((t) => t.from === cand.stageId && t.to === toStageId)
  if (!transition) return { ok: false, error: '此狀態切換未在招募流程中設定' }

  const emails = renderActions(transition.actions, cand, templateVars(event, cand, cand.stageId, toStageId))
  const candidate: Candidate = {
    ...cand,
    stageId: toStageId,
    history: [...cand.history, { from: cand.stageId, to: toStageId, byUserId, at: now }],
  }
  return { ok: true, value: { candidate, emails } }
}

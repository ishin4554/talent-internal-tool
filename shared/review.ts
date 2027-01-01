import { hasRoles, interviewerRoles } from './roles.ts'
import { summarizeScores } from './scoring.ts'
import type { Candidate, RecruitEvent, Score } from './types.ts'

/** Scorer review page (MIN-98): the applicants of each role the user interviews, with where their scoring stands. */

export interface Person {
  id: string
  name: string
}

export interface ReviewRow {
  id: string
  name: string
  stageId: string
  stageName: string
  /** The current stage has a scorecard. */
  scorable: boolean
  /** Average of the current stage as a percentage; null when nobody scored (or nothing to score). */
  percent: number | null
  count: number
  scoredByMe: boolean
  /** Interviewers who have not scored the current stage yet (the user included). Empty when there is nothing to score. */
  missing: Person[]
}

export interface ReviewGroup {
  /** null = an event without roles (one group of every applicant). */
  role: Person | null
  interviewers: Person[]
  rows: ReviewRow[]
}

export interface ReviewOverview {
  groups: ReviewGroup[]
}

interface Input {
  event: Pick<RecruitEvent, 'roles' | 'stages'>
  candidates: Candidate[]
  scores: Score[]
  names: Map<string, string>
  userId: string
  /** Who scores on an event without roles (its scorers). */
  fallbackInterviewers: string[]
}

const DELETED = '已刪除使用者'

function rowFor(input: Input, cand: Candidate, interviewers: Person[]): ReviewRow {
  const stage = input.event.stages.find((s) => s.id === cand.stageId)
  const scores = input.scores.filter((s) => s.candidateId === cand.id && s.stageId === cand.stageId)
  const scorable = (stage?.criteria.length ?? 0) > 0
  const summary = stage && scorable ? summarizeScores(stage, scores) : null
  const scored = new Set(scores.map((s) => s.userId))
  return {
    id: cand.id,
    name: cand.name,
    stageId: cand.stageId,
    stageName: stage?.name ?? cand.stageId,
    scorable,
    percent: summary?.percent ?? null,
    count: summary?.count ?? 0,
    scoredByMe: scored.has(input.userId),
    missing: scorable ? interviewers.filter((p) => !scored.has(p.id)) : [],
  }
}

const waitingForMe = (r: ReviewRow) => r.scorable && !r.scoredByMe

function group(input: Input, role: Person | null, interviewerIds: string[], people: Candidate[]): ReviewGroup {
  const interviewers = interviewerIds.map((id) => ({ id, name: input.names.get(id) ?? DELETED }))
  const ordered = [...people].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const rows = ordered.map((c) => rowFor(input, c, interviewers))
  // Stable: applicants waiting for my score first, each part in application order.
  return { role, interviewers, rows: [...rows.filter(waitingForMe), ...rows.filter((r) => !waitingForMe(r))] }
}

export function reviewGroups(input: Input): ReviewGroup[] {
  if (!hasRoles(input.event)) return [group(input, null, input.fallbackInterviewers, input.candidates)]
  return interviewerRoles(input.event, input.userId).map((r) =>
    group(input, { id: r.id, name: r.name }, r.interviewerIds, input.candidates.filter((c) => c.roleId === r.id)),
  )
}

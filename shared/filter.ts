import { NO_ROLE } from './roles.ts'
import type { AnswerValue, Candidate } from './types.ts'

export interface CandidateFilter {
  q?: string
  stageId?: string
  /** field key → exact value (stringified compare) */
  fields?: Record<string, string>
  /** role id, or NO_ROLE for applicants without one; empty = all */
  roleId?: string
}

function haystack(c: Candidate): string {
  return [c.name, c.email, ...Object.values(c.answers).flat().map(String)].join(' ').toLowerCase()
}

/** Multi-select answers match when they contain the value; others compare as strings. */
const matches = (answer: AnswerValue | undefined, v: string) =>
  Array.isArray(answer) ? answer.includes(v) : String(answer ?? '') === v

export function filterCandidates<T extends Candidate>(list: T[], f: CandidateFilter): T[] {
  const q = f.q?.trim().toLowerCase()
  const fieldEntries = Object.entries(f.fields ?? {}).filter(([, v]) => v !== '')
  return list.filter(
    (c) =>
      (!q || haystack(c).includes(q)) &&
      (!f.stageId || c.stageId === f.stageId) &&
      (!f.roleId || (f.roleId === NO_ROLE ? !c.roleId : c.roleId === f.roleId)) &&
      fieldEntries.every(([k, v]) => matches(c.answers[k], v)),
  )
}

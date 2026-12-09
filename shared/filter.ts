import type { Candidate } from './types.ts'

export interface CandidateFilter {
  q?: string
  stageId?: string
  /** field key → exact value (stringified compare) */
  fields?: Record<string, string>
}

function haystack(c: Candidate): string {
  return [c.name, c.email, ...Object.values(c.answers).map(String)].join(' ').toLowerCase()
}

export function filterCandidates<T extends Candidate>(list: T[], f: CandidateFilter): T[] {
  const q = f.q?.trim().toLowerCase()
  const fieldEntries = Object.entries(f.fields ?? {}).filter(([, v]) => v !== '')
  return list.filter(
    (c) =>
      (!q || haystack(c).includes(q)) &&
      (!f.stageId || c.stageId === f.stageId) &&
      fieldEntries.every(([k, v]) => String(c.answers[k] ?? '') === v),
  )
}

import type { EventInput } from './eventConfig.ts'
import type { RecruitEvent } from './types.ts'

export const COPY_SUFFIX = '（複本）'
const TITLE_MAX = 120

/**
 * Config for a copy of `event`: same form, stages, scorecards, transitions and email templates, but a
 * draft (so it never takes applications alongside the source) with a marked title. Stage / criterion /
 * transition ids are kept: candidates, scores and mail are keyed by event and candidate, so ids that
 * repeat across events never mix data, and transitions keep pointing at the right stages.
 */
export function duplicateEventInput(event: RecruitEvent, { keepInterviewers = true } = {}): EventInput {
  const { id: _id, createdAt: _createdAt, revokedInterviewerIds: _revoked, ...config } = structuredClone(event)
  const title = `${event.title.slice(0, TITLE_MAX - COPY_SUFFIX.length)}${COPY_SUFFIX}`
  // Roles are config and always copied; who interviews them follows the "copy members" choice (MIN-95).
  const roles = config.roles && !keepInterviewers ? config.roles.map((r) => ({ ...r, interviewerIds: [] })) : config.roles
  return { ...config, ...(roles ? { roles } : {}), title, status: 'draft' }
}

import type { EventInput } from '../shared/eventConfig.ts'

/** Drafts are plain JSON built from the saved event, so a structural compare tells whether anything changed. */
export function isDraftDirty(draft: EventInput, saved: EventInput): boolean {
  return JSON.stringify(draft) !== JSON.stringify(saved)
}

import type { RecruitEvent, Stage } from './types.ts'

/**
 * Events saved before MIN-91 may carry a time survey on a stage (`stage.availability`, MIN-62). That stage type is
 * gone: drop the setting so the stage reads as a normal one. Returns a new event; the input is left untouched.
 */
export function normalizeEvent(event: RecruitEvent): RecruitEvent {
  const stages = event.stages.map((s) => {
    if (!('availability' in s)) return s
    const { availability: _legacy, ...rest } = s as Stage & { availability?: unknown }
    return rest
  })
  return { ...event, stages }
}

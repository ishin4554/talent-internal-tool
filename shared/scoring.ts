import type { RecruitEvent, Result, ScoreCriterion, Score, Stage } from './types.ts'

export function validateScore(stage: Stage, values: Record<string, number>): Result<Record<string, number>> {
  if (stage.criteria.length === 0) return { ok: false, error: '此階段沒有打分表' }
  const clean: Record<string, number> = {}
  for (const c of stage.criteria) {
    const v = values[c.id]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > c.max) {
      return { ok: false, error: `「${c.label}」需為 0–${c.max} 的整數` }
    }
    clean[c.id] = v
  }
  return { ok: true, value: clean }
}

export interface ScoreSummary {
  count: number
  perCriterion: Record<string, number>
  /** Average total as a percentage of the max total, rounded; null when nobody scored. */
  percent: number | null
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function summarizeScores(stage: Stage, scores: Score[]): ScoreSummary {
  const relevant = scores.filter((s) => s.stageId === stage.id)
  if (relevant.length === 0 || stage.criteria.length === 0) {
    return { count: relevant.length, perCriterion: {}, percent: null }
  }
  // Scorecards can be edited after scoring started: average each criterion only over scores that have it.
  const averaged = stage.criteria.flatMap((c) => {
    const vals = relevant.map((s) => s.values[c.id]).filter((v): v is number => typeof v === 'number')
    return vals.length ? [{ c, avg: round1(vals.reduce((a, b) => a + b, 0) / vals.length) }] : []
  })
  if (averaged.length === 0) return { count: relevant.length, perCriterion: {}, percent: null }
  const perCriterion = Object.fromEntries(averaged.map(({ c, avg }) => [c.id, avg]))
  const ratio = averaged.reduce((sum, { avg }) => sum + avg, 0) / averaged.reduce((sum, { c }) => sum + c.max, 0)
  return { count: relevant.length, perCriterion, percent: Math.min(100, Math.round(ratio * 100)) }
}

/** Criteria of the stage that have no value yet; the scorecard can be sent only when this is empty. */
export function unscoredCriteria(stage: Stage, values: Record<string, number>): ScoreCriterion[] {
  return stage.criteria.filter((c) => typeof values[c.id] !== 'number')
}

/** The candidate sits in a stage with a scorecard and the current user has not scored it yet. */
export function needsMyScore(c: { stageId: string; scoredByMe: boolean }, event: Pick<RecruitEvent, 'stages'>): boolean {
  const stage = event.stages.find((s) => s.id === c.stageId)
  return (stage?.criteria.length ?? 0) > 0 && !c.scoredByMe
}

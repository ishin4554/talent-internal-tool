import type { Result, Score, Stage } from './types.ts'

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
  const perCriterion = Object.fromEntries(
    stage.criteria.map((c) => [c.id, round1(relevant.reduce((sum, s) => sum + (s.values[c.id] ?? 0), 0) / relevant.length)]),
  )
  const maxTotal = stage.criteria.reduce((sum, c) => sum + c.max, 0)
  const avgTotal = stage.criteria.reduce((sum, c) => sum + perCriterion[c.id], 0)
  return { count: relevant.length, perCriterion, percent: Math.round((avgTotal / maxTotal) * 100) }
}

import { useState } from 'react'
import { summarizeScores, unscoredCriteria } from '../../shared/scoring.ts'
import type { Stage } from '../../shared/types.ts'
import { api, type CandidateDetail, type EventWithRole } from '../api.ts'
import { useSession } from '../auth.tsx'

interface Props {
  detail: CandidateDetail
  event: EventWithRole
  onSaved: () => Promise<void>
}

interface CardProps {
  stage: Stage
  detail: CandidateDetail
  onSaved: () => Promise<void>
}

/** The current stage's scorecard stays open; earlier stages collapse to a one-line summary that opens on click. */
export function ScorePanel({ detail, event, onSaved }: Props) {
  const reached = new Set(detail.candidate.history.map((h) => h.to))
  const stages = event.stages.filter((s) => s.criteria.length > 0 && reached.has(s.id))
  const current = stages.find((s) => s.id === detail.candidate.stageId)
  const earlier = stages.filter((s) => s !== current)
  if (stages.length === 0) return null
  return (
    <>
      {current && <CurrentScorecard key={current.id} stage={current} detail={detail} onSaved={onSaved} />}
      {earlier.map((s) => <PastScorecard key={s.id} stage={s} detail={detail} onSaved={onSaved} />)}
    </>
  )
}

function useStageScores(stage: Stage, detail: CandidateDetail) {
  const { user } = useSession()
  const scores = detail.scores.filter((s) => s.stageId === stage.id)
  return { scores, mine: scores.find((s) => s.userId === user.id), summary: summarizeScores(stage, scores) }
}

function CurrentScorecard({ stage, detail, onSaved }: CardProps) {
  const { summary } = useStageScores(stage, detail)
  return (
    <section className="panel-sec scorecard" aria-label={`${stage.name}打分表`} data-current>
      <h3>
        {stage.name}打分表
        {summary.percent != null && <span className="muted small">　平均 {summary.percent} 分，{summary.count} 人評</span>}
      </h3>
      <ScorecardForm stage={stage} detail={detail} onSaved={onSaved} />
    </section>
  )
}

function PastScorecard({ stage, detail, onSaved }: CardProps) {
  const { summary, mine } = useStageScores(stage, detail)
  const avg = summary.percent != null ? `平均 ${summary.percent} 分・${summary.count} 人評` : '還沒有人評分'
  return (
    <details className="panel-sec scorecard scorecard-past" aria-label={`${stage.name}打分表`}>
      <summary>
        {stage.name}打分表
        <span className="muted small">　{avg}・{mine ? '你已評分' : '你還沒評分'}</span>
      </summary>
      <ScorecardForm stage={stage} detail={detail} onSaved={onSaved} />
    </details>
  )
}

function ScorecardForm({ stage, detail, onSaved }: CardProps) {
  const { scores, mine, summary } = useStageScores(stage, detail)
  const [values, setValues] = useState<Record<string, number>>(mine?.values ?? {})
  const [comment, setComment] = useState(mine?.comment ?? '')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const missing = unscoredCriteria(stage, values).length
  const hintId = `score-hint-${stage.id}`

  async function save() {
    try {
      await api.score(detail.candidate.id, { stageId: stage.id, values, comment })
      setMsg({ kind: 'ok', text: '已儲存評分' })
      await onSaved()
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : '儲存失敗' })
    }
  }

  return (
    <>
      {stage.criteria.map((c) => (
        <fieldset key={c.id} className="criterion">
          <legend>{c.label}</legend>
          <div className="scale" role="radiogroup" aria-label={c.label}>
            {Array.from({ length: c.max + 1 }, (_, n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={values[c.id] === n}
                className={values[c.id] === n ? 'on' : ''}
                onClick={() => setValues({ ...values, [c.id]: n })}
              >
                {n}
              </button>
            ))}
          </div>
          {summary.perCriterion[c.id] !== undefined && <span className="muted small">平均 {summary.perCriterion[c.id]}</span>}
        </fieldset>
      ))}
      <label className="field">
        <span>評語</span>
        <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <div>
        <button className="btn primary" onClick={save} disabled={missing > 0} aria-describedby={missing > 0 ? hintId : undefined}>
          {mine ? '更新我的評分' : '送出評分'}
        </button>
        {missing > 0 && <span id={hintId} className="muted small score-hint">還有 {missing} 項沒打</span>}
      </div>
      {msg && <p className={msg.kind === 'ok' ? 'notice small' : 'error small'}>{msg.text}</p>}
      {scores.length > 0 && (
        <ul className="score-list">
          {scores.map((s) => (
            <li key={s.id}>
              <strong>{s.userName}</strong>
              <span>{stage.criteria.map((c) => `${c.label} ${s.values[c.id] ?? '—'}`).join('，')}</span>
              {s.comment && <q>{s.comment}</q>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

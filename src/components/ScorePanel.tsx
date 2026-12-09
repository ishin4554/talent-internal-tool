import { useState } from 'react'
import { summarizeScores } from '../../shared/scoring.ts'
import type { Stage } from '../../shared/types.ts'
import { api, type CandidateDetail, type EventWithRole } from '../api.ts'
import { useSession } from '../auth.tsx'

interface Props {
  detail: CandidateDetail
  event: EventWithRole
  onSaved: () => Promise<void>
}

/** Scorecards for every stage the candidate has reached; the current stage first. */
export function ScorePanel({ detail, event, onSaved }: Props) {
  const reached = new Set(detail.candidate.history.map((h) => h.to))
  const stages = event.stages
    .filter((s) => s.criteria.length > 0 && reached.has(s.id))
    .sort((a, b) => Number(b.id === detail.candidate.stageId) - Number(a.id === detail.candidate.stageId))
  if (stages.length === 0) return null
  return (
    <>
      {stages.map((s) => (
        <StageScorecard key={s.id} stage={s} detail={detail} onSaved={onSaved} current={s.id === detail.candidate.stageId} />
      ))}
    </>
  )
}

function StageScorecard({ stage, detail, onSaved, current }: { stage: Stage; detail: CandidateDetail; onSaved: () => Promise<void>; current: boolean }) {
  const { user } = useSession()
  const scores = detail.scores.filter((s) => s.stageId === stage.id)
  const mine = scores.find((s) => s.userId === user.id)
  const [values, setValues] = useState<Record<string, number>>(mine?.values ?? {})
  const [comment, setComment] = useState(mine?.comment ?? '')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const summary = summarizeScores(stage, scores)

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
    <section className="panel-sec scorecard" aria-label={`${stage.name}打分表`} data-current={current}>
      <h3>
        {stage.name}打分表
        {summary.percent != null && <span className="muted small">　平均 {summary.percent} 分，{summary.count} 人評</span>}
      </h3>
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
      <button className="btn primary" onClick={save}>{mine ? '更新我的評分' : '送出評分'}</button>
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
    </section>
  )
}

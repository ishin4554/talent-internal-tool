import { useEffect } from 'react'
import { answerFields } from '../../../shared/answers.ts'
import { findRole } from '../../../shared/roles.ts'
import { api, type EventWithRole } from '../../api.ts'
import { AnswerView } from '../../components/AnswerView.tsx'
import { ScorePanel } from '../../components/ScorePanel.tsx'
import { useAsync } from '../../useAsync.ts'

interface Props {
  candidateId: string
  event: EventWithRole
  onClose: () => void
  onChanged: () => Promise<void>
}

/** One applicant on the review page: my score and comment, everyone else's, and the application. No stage moves. */
export function ReviewPanel({ candidateId, event, onClose, onChanged }: Props) {
  const { data, error, reload } = useAsync(() => api.candidate(candidateId), [candidateId])
  const stageName = (id: string) => event.stages.find((s) => s.id === id)?.name ?? id

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const refreshAll = async () => {
    await Promise.all([reload(), onChanged()])
  }
  const role = data ? findRole(event, data.candidate.roleId) : undefined
  const scorable = data ? event.stages.some((s) => s.criteria.length > 0 && data.candidate.history.some((h) => h.to === s.id)) : false

  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className="panel" role="dialog" aria-label="報名者評分" onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" onClick={onClose} aria-label="關閉">×</button>
        {error && <p className="error">{error}</p>}
        {data && (
          <>
            <header className="panel-head">
              <h2>{data.candidate.name}</h2>
              <p className="muted">{data.candidate.email}</p>
              <p>
                目前在「<strong>{stageName(data.candidate.stageId)}</strong>」
                {role && <span className="tag">{role.name}</span>}
              </p>
            </header>
            <ScorePanel detail={data} event={event} onSaved={refreshAll} />
            {!scorable && <p className="panel-sec muted small">這位報名者還沒進到要打分的階段，招募組移到下一關後就能打分。</p>}
            <section className="panel-sec">
              <h3>報名資料</h3>
              <dl className="answers">
                {answerFields(event.formFields).map((f) => (
                  <div key={f.key}>
                    <dt>{f.label}</dt>
                    <dd>
                      <AnswerView field={f} value={data.candidate.answers[f.key]} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}
      </aside>
    </div>
  )
}

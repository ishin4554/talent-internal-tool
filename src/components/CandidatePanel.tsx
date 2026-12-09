import { useEffect } from 'react'
import { api, type EventWithRole } from '../api.ts'
import { useAsync } from '../useAsync.ts'
import { MoveActions } from './MoveActions.tsx'
import { ScorePanel } from './ScorePanel.tsx'

interface Props {
  candidateId: string
  event: EventWithRole
  canOperate: boolean
  onClose: () => void
  onChanged: () => Promise<void>
}

const fmt = (v: unknown) => (v === true ? '是' : v === false ? '否' : String(v ?? ''))

export function CandidatePanel({ candidateId, event, canOperate, onClose, onChanged }: Props) {
  const { data, error, reload } = useAsync(() => api.candidate(candidateId), [candidateId])
  const stageName = (id: string | null) => (id ? (event.stages.find((s) => s.id === id)?.name ?? id) : '')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const refreshAll = async () => {
    await Promise.all([reload(), onChanged()])
  }

  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className="panel" role="dialog" aria-label="人選詳細資料" onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" onClick={onClose} aria-label="關閉">×</button>
        {error && <p className="error">{error}</p>}
        {data && (
          <>
            <header className="panel-head">
              <h2>{data.candidate.name}</h2>
              <p className="muted">{data.candidate.email}</p>
              {data.candidate.duplicate && <p className="error small">這個 Email 先前已報名過，請確認是否為同一人或冒名。</p>}
              <p>目前狀態：<strong>{stageName(data.candidate.stageId)}</strong></p>
            </header>
            {canOperate && (
              <MoveActions candidate={data.candidate} event={event} targets={data.allowedTargets} onMoved={refreshAll} />
            )}
            <ScorePanel detail={data} event={event} onSaved={refreshAll} />
            <section className="panel-sec">
              <h3>報名資料</h3>
              <dl className="answers">
                {event.formFields.map((f) => (
                  <div key={f.key}>
                    <dt>{f.label}</dt>
                    <dd>
                      {f.type === 'url' && data.candidate.answers[f.key] ? (
                        <a href={String(data.candidate.answers[f.key])} target="_blank" rel="noreferrer">{fmt(data.candidate.answers[f.key])}</a>
                      ) : (
                        fmt(data.candidate.answers[f.key]) || <span className="muted">未填</span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="panel-sec">
              <h3>狀態紀錄</h3>
              <ol className="timeline">
                {[...data.candidate.history].reverse().map((h) => (
                  <li key={h.at + h.to}>
                    {h.from ? `${stageName(h.from)} → ${stageName(h.to)}` : `報名，進入「${stageName(h.to)}」`}
                    <span className="muted small"> {h.byName ?? ''} {new Date(h.at).toLocaleString('zh-TW')}</span>
                  </li>
                ))}
              </ol>
            </section>
            {data.emails.length > 0 && (
              <section className="panel-sec">
                <h3>已寄出的信</h3>
                {data.emails.map((m) => (
                  <details key={m.id} className="mail">
                    <summary>{m.subject}<span className="muted small">　寄給 {m.to}</span></summary>
                    <pre>{m.body}</pre>
                  </details>
                ))}
              </section>
            )}
          </>
        )}
      </aside>
    </div>
  )
}

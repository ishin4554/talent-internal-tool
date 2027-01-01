import { answerFields, formatAnswer } from '../../shared/answers.ts'
import { currentSlots, dayLabel, slotRanges } from '../../shared/availability.ts'
import type { AnswerValue, FormField } from '../../shared/types.ts'
import { useEffect, useState } from 'react'
import { api, type EventWithRole } from '../api.ts'
import { useAsync } from '../useAsync.ts'
import { MailItem } from './MailItem.tsx'
import { MoveActions } from './MoveActions.tsx'
import { findRole, hasRoles, rolesOf, UNASSIGNED } from '../../shared/roles.ts'
import { InterviewTimeCard } from './InterviewTimeCard.tsx'
import { ScorePanel } from './ScorePanel.tsx'

interface Props {
  candidateId: string
  event: EventWithRole
  canOperate: boolean
  onClose: () => void
  onChanged: () => Promise<void>
}


/** A time answer as merged ranges, one per line ("1/18（一）19:00–20:30"). */
function SlotsView({ field, value }: { field: FormField; value: string[] }) {
  const ranges = field.availability ? slotRanges(field.availability, currentSlots(field.availability, value)) : []
  if (ranges.length === 0) return <span className="muted">選的時段都不在目前的範圍內</span>
  return <ul className="answer-list">{ranges.map((r) => <li key={r.date + r.start}>{dayLabel(r.date)}{r.start}–{r.end}</li>)}</ul>
}

function AnswerView({ field, value }: { field: FormField; value: AnswerValue | undefined }) {
  if (field.type === 'availability' && Array.isArray(value)) return <SlotsView field={field} value={value} />
  if (Array.isArray(value)) return <ul className="answer-list">{value.map((o) => <li key={o}>{o}</li>)}</ul>
  const text = formatAnswer(value)
  if (!text) return <span className="muted">未填</span>
  return field.type === 'url' ? <a href={text} target="_blank" rel="noreferrer">{text}</a> : <>{text}</>
}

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
              <p>
                目前狀態：<strong>{stageName(data.candidate.stageId)}</strong>
                {!canOperate && findRole(event, data.candidate.roleId) && <span className="tag">{findRole(event, data.candidate.roleId)!.name}</span>}
              </p>
              {canOperate && hasRoles(event) && <RoleSelect event={event} candidateId={data.candidate.id} roleId={data.candidate.roleId} onChanged={refreshAll} />}
            </header>
            {canOperate && (
              <MoveActions candidate={data.candidate} event={event} targets={data.allowedTargets} onMoved={refreshAll} />
            )}
            <ScorePanel detail={data} event={event} onSaved={refreshAll} />
            <InterviewTimeCard event={event} candidate={data.candidate} />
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
                <h3>信件</h3>
                {data.emails.map((m) => <MailItem key={m.id} mail={m} />)}
              </section>
            )}
          </>
        )}
      </aside>
    </div>
  )
}

/** Operators set or change the applicant's role here (applicants from before the event had roles show 未指定). */
function RoleSelect({ event, candidateId, roleId, onChanged }: { event: EventWithRole; candidateId: string; roleId?: string; onChanged: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const current = findRole(event, roleId)?.id ?? ''
  async function change(next: string) {
    setError(null)
    try {
      await api.assignRole(event.id, [candidateId], next || null)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '指定失敗')
    }
  }
  return (
    <div className="panel-role">
      <label className="inline">
        角色
        <select aria-label="人選的角色" value={current} onChange={(e) => void change(e.target.value)}>
          <option value="">{UNASSIGNED}</option>
          {rolesOf(event).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      {!current && <span className="muted small">　指定角色後才會納入該角色的時段彙整和面試安排</span>}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

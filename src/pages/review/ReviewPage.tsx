import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, type EventWithRole, type ReviewGroup, type ReviewRow } from '../../api.ts'
import { useSession } from '../../auth.tsx'
import { RoleTimeCard } from '../../components/InterviewTimeCard.tsx'
import { useAsync } from '../../useAsync.ts'
import { ReviewPanel } from './ReviewPanel.tsx'

const waitingForMe = (r: ReviewRow) => r.scorable && !r.scoredByMe

/**
 * Interviewers' page (MIN-98): the applicants of the roles they interview, where scoring stands, and the role's
 * interview times. No board and no stage moves: operators move applicants and send mail.
 */
export function ReviewPage({ event }: { event: EventWithRole }) {
  const [params, setParams] = useSearchParams()
  const q = useAsync(() => api.review(event.id), [event.id])
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  if (q.error) return <p className="error">{q.error}</p>
  if (!q.data) return null
  const groups = q.data.groups
  if (groups.length === 0) return <p className="empty">你目前不是這場招募任何角色的面試官。需要的話請招募組到「設定」的招募角色指定你。</p>
  const group = groups.find((g) => g.role?.id === params.get('role')) ?? groups[0]
  const selected = params.get('c')

  return (
    <div className="review-page">
      {groups.length > 1 && (
        <nav className="role-switch" aria-label="切換角色">
          {groups.map((g) => (
            <button key={g.role!.id} type="button" aria-pressed={g === group} onClick={() => setParam('role', g.role!.id)}>
              {g.role!.name}
              <span className="tab-count" aria-label={`${g.rows.filter(waitingForMe).length} 位待你打分`}>{g.rows.filter(waitingForMe).length}</span>
            </button>
          ))}
        </nav>
      )}
      {group.role && <RoleTimeCard key={`time-${group.role.id}`} eventId={event.id} roleId={group.role.id} />}
      <ReviewList key={`list-${group.role?.id ?? 'all'}`} group={group} onSelect={(id) => setParam('c', id)} />
      {selected && (
        <ReviewPanel key={selected} candidateId={selected} event={event} onClose={() => setParam('c', null)} onChanged={q.reload} />
      )}
    </div>
  )
}

function ReviewList({ group, onSelect }: { group: ReviewGroup; onSelect: (id: string) => void }) {
  const [onlyTodo, setOnlyTodo] = useState(false)
  const todo = group.rows.filter(waitingForMe).length
  const rows = onlyTodo ? group.rows.filter(waitingForMe) : group.rows
  const title = group.role ? `${group.role.name}待 review 名單` : '待 review 名單'
  return (
    <section className="review-card" aria-label={title}>
      <header className="review-head">
        <div>
          <h2>{title}</h2>
          <p className="muted small">
            {group.rows.length} 位報名者・面試官：{group.interviewers.map((p) => p.name).join('、') || '還沒指定'}
          </p>
        </div>
        <label className="only-mine small">
          <input type="checkbox" checked={onlyTodo} onChange={(e) => setOnlyTodo(e.target.checked)} />
          只看我還沒打分的（{todo}）
        </label>
      </header>
      {group.rows.length === 0 && <p className="empty">這個角色還沒有報名者。</p>}
      {group.rows.length > 0 && rows.length === 0 && <p className="empty">你都打完分了。</p>}
      <ul className="review-list">
        {rows.map((r) => (
          <li key={r.id}>
            <Row row={r} onSelect={() => onSelect(r.id)} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Row({ row, onSelect }: { row: ReviewRow; onSelect: () => void }) {
  const { user } = useSession()
  const missing = row.missing.map((p) => (p.id === user.id ? '你' : p.name))
  const score = !row.scorable ? '這個階段不用打分' : row.percent != null ? `平均 ${row.percent} 分・${row.count} 人評` : '還沒有人評分'
  return (
    <button type="button" className="review-row" onClick={onSelect}>
      <span className="review-name">
        <strong>{row.name}</strong>
        <span className="tag">{row.stageName}</span>
        {waitingForMe(row) && <span className="tag tag-todo">待你打分</span>}
      </span>
      <span className="review-score">{score}</span>
      {row.scorable && (
        <span className={`review-missing small${missing.length ? '' : ' muted'}`}>
          {missing.length ? `還沒打：${missing.join('、')}` : '面試官都打完了'}
        </span>
      )}
    </button>
  )
}

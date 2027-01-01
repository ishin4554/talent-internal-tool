import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { defaultEventInput } from '../../shared/defaults.ts'
import { api } from '../api.ts'
import { useSession } from '../auth.tsx'
import { DuplicateEventButton } from '../components/DuplicateEventButton.tsx'
import { useAsync } from '../useAsync.ts'

const STATUS_LABEL = { draft: '草稿', open: '報名中', closed: '已結束' } as const

export function HomePage() {
  const { user, refresh } = useSession()
  const navigate = useNavigate()
  const { data: events, error } = useAsync(() => api.events(), [])
  const [creating, setCreating] = useState(false)

  async function create() {
    setCreating(true)
    try {
      const ev = await api.createEvent(defaultEventInput())
      await refresh()
      navigate(`/events/${ev.id}/settings`)
    } finally {
      setCreating(false)
    }
  }

  // Someone who only scores one event goes straight to its review page (MIN-98).
  const only = events?.length === 1 ? events[0] : undefined
  if (!user.isAdmin && only?.role === 'scorer') return <Navigate to={`/events/${only.id}`} replace />

  return (
    <section className="page">
      <header className="page-head">
        <h1>招募事件</h1>
        {user.isAdmin && (
          <button className="btn primary" onClick={create} disabled={creating}>新增招募事件</button>
        )}
      </header>
      {error && <p className="error">{error}</p>}
      {events?.length === 0 && (
        <p className="empty">{user.isAdmin ? '還沒有招募事件，按「新增招募事件」開始。' : '你目前沒有任何招募事件的權限，請聯絡管理員開通。'}</p>
      )}
      <ul className="event-list">
        {events?.map((e) => (
          <li key={e.id} className="event-item">
            <Link to={`/events/${e.id}`} className="event-row">
              <strong>{e.title}</strong>
              <span>{e.targetRole || '尚未設定招募對象'}</span>
              <span>目標 {e.headcount} 人</span>
              <span>{e.candidateCount ?? 0} 位報名</span>
              <span className={`status status-${e.status}`}>{STATUS_LABEL[e.status]}</span>
            </Link>
            {user.isAdmin && <DuplicateEventButton eventId={e.id} title={e.title} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

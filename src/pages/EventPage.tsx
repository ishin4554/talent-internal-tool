import { useState } from 'react'
import { NavLink, Route, Routes, useMatch, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.ts'
import { CandidatePanel } from '../components/CandidatePanel.tsx'
import { reviewQueue } from '../outboxReview.ts'
import { useSession } from '../auth.tsx'
import { useAsync } from '../useAsync.ts'
import { hasRoles, interviewerRoles, rolesOf } from '../../shared/roles.ts'
import { AvailabilityStatsPage } from './AvailabilityStats.tsx'
import { InterviewPlanPage } from './InterviewPlan.tsx'
import { CandidateList } from './CandidateList.tsx'
import { OutboxPage } from './Outbox.tsx'
import { PendingMailPage } from './PendingMail.tsx'
import { PipelineBoard } from './PipelineBoard.tsx'
import { ReviewPage } from './review/ReviewPage.tsx'
import { EventSettings } from './settings/EventSettings.tsx'

export function EventPage() {
  const { eventId = '' } = useParams()
  const { user } = useSession()
  const [params, setParams] = useSearchParams()
  const onReview = useMatch('/events/:eventId/review') !== null
  const eventQ = useAsync(() => api.event(eventId), [eventId])
  const isScorer = eventQ.data?.role === 'scorer'
  // Scorers never get the board (MIN-98), so they do not need the full candidate list either.
  const candQ = useAsync(() => (isScorer ? Promise.resolve([]) : api.candidates(eventId)), [eventId, isScorer])
  const event = eventQ.data
  const selected = params.get('c')
  // Scorers mostly come here to score: start them on the candidates waiting for them. null = follow the role default.
  const [onlyMineChoice, setOnlyMine] = useState<{ eventId: string; value: boolean } | null>(null)
  const isOperator = event?.role === 'operator'
  // Pending count for the tab badge; only operators may read the outbox.
  const outboxQ = useAsync(() => (isOperator ? api.outbox(eventId) : Promise.resolve([])), [eventId, isOperator])
  const waiting = outboxQ.data ? reviewQueue(outboxQ.data).items.length : 0
  const reloadCandidates = async () => {
    await Promise.all([candQ.reload(), outboxQ.reload()])
  }

  const select = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('c', id)
    else next.delete('c')
    setParams(next)
  }

  if (eventQ.error) return <p className="page error">{eventQ.error}</p>
  if (!event) return null
  const canOperate = event.role === 'operator'
  const hasSurvey = event.formFields.some((f) => f.type === 'availability')
  const withRoles = hasRoles(event)
  const target = withRoles ? rolesOf(event).map((r) => r.name).join('、') : event.targetRole
  const base = `/events/${event.id}`
  const applyUrl = `${window.location.origin}/apply/${event.id}`
  // A choice applies to the event it was made on; another event starts from its own role default.
  const onlyMine = onlyMineChoice?.eventId === event.id ? onlyMineChoice.value : event.role === 'scorer'
  // Operators who also interview a role fill its times and score on the same page scorers use.
  const interviews = canOperate && interviewerRoles(event, user.id).length > 0
  const shared = { event, candidates: candQ.data ?? [], onSelect: select, reload: reloadCandidates, canOperate, onlyMine, onOnlyMineChange: (value: boolean) => setOnlyMine({ eventId: event.id, value }) }

  return (
    <section className="page event-page">
      <header className="page-head">
        <div>
          <h1>{event.title}</h1>
          <p className="muted">
            招募 {target || '（未設定對象）'}，目標 {event.headcount} 人
            {!canOperate && <span className="tag">你只能打分</span>}
          </p>
        </div>
        {event.status === 'open' && (
          <a className="btn" href={applyUrl} target="_blank" rel="noreferrer">開啟報名表</a>
        )}
      </header>
      {isScorer ? <ReviewPage event={event} /> : (
      <>
      <nav className="tabs">
        <NavLink end to={base}>Pipeline</NavLink>
        <NavLink to={`${base}/list`}>名單</NavLink>
        {canOperate && hasSurvey && <NavLink to={`${base}/availability`}>時間調查</NavLink>}
        {canOperate && withRoles && <NavLink to={`${base}/interviews`}>面試安排</NavLink>}
        {canOperate && <NavLink to={`${base}/settings`}>設定</NavLink>}
        {canOperate && (
          <NavLink to={`${base}/pending`}>
            待寄信件{waiting > 0 && <span className="tab-count" aria-label={`${waiting} 封待處理`}>{waiting}</span>}
          </NavLink>
        )}
        {canOperate && <NavLink to={`${base}/outbox`}>寄信紀錄</NavLink>}
        {interviews && <NavLink to={`${base}/review`}>我的面試</NavLink>}
      </nav>
      <Routes>
        <Route index element={<PipelineBoard {...shared} />} />
        <Route path="list" element={<CandidateList {...shared} />} />
        {canOperate && (
          <Route path="settings" element={<EventSettings key={event.id} event={event} onSaved={eventQ.reload} candidates={candQ.data ?? []} />} />
        )}
        {canOperate && (
          <Route path="pending" element={<PendingMailPage event={event} candidates={candQ.data ?? []} onSelect={select} onChanged={outboxQ.reload} />} />
        )}
        {canOperate && <Route path="outbox" element={<OutboxPage eventId={event.id} />} />}
        {canOperate && <Route path="interviews" element={<InterviewPlanPage eventId={event.id} onSelect={select} refreshKey={candQ.data} />} />}
        {canOperate && <Route path="availability" element={<AvailabilityStatsPage eventId={event.id} onSelect={select} refreshKey={candQ.data} />} />}
        {interviews && <Route path="review" element={<ReviewPage event={event} />} />}
      </Routes>
      </>
      )}
      {selected && !isScorer && !onReview && (
        <CandidatePanel
          key={selected}
          candidateId={selected}
          event={event}
          canOperate={canOperate}
          onClose={() => select(null)}
          onChanged={reloadCandidates}
        />
      )}
    </section>
  )
}

import { useMemo, useState } from 'react'
import { answerFields, formatFieldAnswer } from '../../shared/answers.ts'
import { filterCandidates } from '../../shared/filter.ts'
import { needsMyScore } from '../../shared/scoring.ts'
import { findRole, hasRoles, NO_ROLE, ROLE_FIELD_KEY, rolesOf, UNASSIGNED } from '../../shared/roles.ts'
import { OPTION_TYPES } from '../../shared/types.ts'
import type { CandidateRow, EventWithRole } from '../api.ts'
import { OnlyMineToggle } from '../components/OnlyMineToggle.tsx'
import { RoleBulkBar } from '../components/RoleBulkBar.tsx'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  onlyMine: boolean
  onOnlyMineChange: (v: boolean) => void
  onSelect: (id: string) => void
  canOperate?: boolean
  reload?: () => Promise<void>
}


export function CandidateList({ event, candidates, onlyMine, onOnlyMineChange, onSelect, canOperate = false, reload }: Props) {
  const [q, setQ] = useState('')
  const [stageId, setStageId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const withRoles = hasRoles(event)
  const bulk = withRoles && canOperate
  // With roles, filter by the stored role (it also covers applicants assigned one later) instead of the raw answer.
  const filterable = event.formFields.filter((f) => OPTION_TYPES.includes(f.type) && !(withRoles && f.key === ROLE_FIELD_KEY))
  const columns = answerFields(event.formFields).filter((f) => !f.system && f.type !== 'textarea').slice(0, 5)
  const stageName = (id: string) => event.stages.find((s) => s.id === id)?.name ?? id

  const rows = useMemo(() => {
    const filtered = filterCandidates(candidates, { q, stageId, fields, roleId })
    return onlyMine ? filtered.filter((c) => needsMyScore(c, event)) : filtered
  }, [candidates, q, stageId, fields, roleId, onlyMine, event])
  const visiblePicked = rows.filter((c) => picked.has(c.id)).map((c) => c.id)
  const toggle = (id: string) => setPicked((cur) => {
    const next = new Set(cur)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const allPicked = rows.length > 0 && visiblePicked.length === rows.length

  return (
    <div className="list-view">
      <div className="filters" role="search">
        <input type="search" placeholder="搜尋姓名、Email 或報名內容" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜尋" />
        <select value={stageId} onChange={(e) => setStageId(e.target.value)} aria-label="狀態">
          <option value="">全部狀態</option>
          {event.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {withRoles && (
          <select value={roleId} onChange={(e) => setRoleId(e.target.value)} aria-label="角色">
            <option value="">全部角色</option>
            {rolesOf(event).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            <option value={NO_ROLE}>{UNASSIGNED}</option>
          </select>
        )}
        {filterable.map((f) => (
          <select
            key={f.key}
            aria-label={f.label}
            value={fields[f.key] ?? ''}
            onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
          >
            <option value="">{f.label}：全部</option>
            {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        ))}
        <OnlyMineToggle checked={onlyMine} onChange={onOnlyMineChange} />
        <span className="muted small">{rows.length} / {candidates.length} 人</span>
      </div>
      {bulk && (
        <RoleBulkBar
          event={event}
          candidateIds={visiblePicked}
          unassigned={candidates.filter((c) => !c.roleId).length}
          onShowUnassigned={() => setRoleId(NO_ROLE)}
          onDone={async () => {
            setPicked(new Set())
            await reload?.()
          }}
        />
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {bulk && (
                <th className="pick-col">
                  <input type="checkbox" aria-label="全選目前列出的人選" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((c) => c.id)))} />
                </th>
              )}
              <th>姓名</th>
              <th>Email</th>
              <th>狀態</th>
              {withRoles && <th>角色</th>}
              {columns.map((f) => <th key={f.key}>{f.label}</th>)}
              <th>本階段分數</th>
              <th>報名時間</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} onClick={() => onSelect(c.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onSelect(c.id)}>
                {bulk && (
                  <td className="pick-col" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`選取 ${c.name}`} checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                  </td>
                )}
                <td><strong>{c.name}</strong></td>
                <td>{c.email}</td>
                <td>{stageName(c.stageId)}</td>
                {withRoles && <td>{findRole(event, c.roleId)?.name ?? <span className="unassigned">{UNASSIGNED}</span>}</td>}
                {columns.map((f) => <td key={f.key}>{formatFieldAnswer(f, c.answers[f.key])}</td>)}
                <td className="num">{c.summary?.percent ?? '—'}</td>
                <td className="num">{new Date(c.createdAt).toLocaleDateString('zh-TW')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="empty">沒有符合條件的人選。</p>}
      </div>
    </div>
  )
}

import { useMemo, useState } from 'react'
import { answerFields, formatFieldAnswer } from '../../shared/answers.ts'
import { filterCandidates } from '../../shared/filter.ts'
import { needsMyScore } from '../../shared/scoring.ts'
import { OPTION_TYPES } from '../../shared/types.ts'
import type { CandidateRow, EventWithRole } from '../api.ts'
import { OnlyMineToggle } from '../components/OnlyMineToggle.tsx'

interface Props {
  event: EventWithRole
  candidates: CandidateRow[]
  onlyMine: boolean
  onOnlyMineChange: (v: boolean) => void
  onSelect: (id: string) => void
}


export function CandidateList({ event, candidates, onlyMine, onOnlyMineChange, onSelect }: Props) {
  const [q, setQ] = useState('')
  const [stageId, setStageId] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const filterable = event.formFields.filter((f) => OPTION_TYPES.includes(f.type))
  const columns = answerFields(event.formFields).filter((f) => !f.system && f.type !== 'textarea').slice(0, 5)
  const stageName = (id: string) => event.stages.find((s) => s.id === id)?.name ?? id

  const rows = useMemo(() => {
    const filtered = filterCandidates(candidates, { q, stageId, fields })
    return onlyMine ? filtered.filter((c) => needsMyScore(c, event)) : filtered
  }, [candidates, q, stageId, fields, onlyMine, event])

  return (
    <div className="list-view">
      <div className="filters" role="search">
        <input type="search" placeholder="搜尋姓名、Email 或報名內容" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜尋" />
        <select value={stageId} onChange={(e) => setStageId(e.target.value)} aria-label="狀態">
          <option value="">全部狀態</option>
          {event.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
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
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>姓名</th>
              <th>Email</th>
              <th>狀態</th>
              {columns.map((f) => <th key={f.key}>{f.label}</th>)}
              <th>本階段分數</th>
              <th>報名時間</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} onClick={() => onSelect(c.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onSelect(c.id)}>
                <td><strong>{c.name}</strong></td>
                <td>{c.email}</td>
                <td>{stageName(c.stageId)}</td>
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

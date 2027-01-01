import { answerFields, formatFieldAnswer } from '../../shared/answers.ts'
import { findRole, hasRoles, UNASSIGNED } from '../../shared/roles.ts'
import { needsMyScore } from '../../shared/scoring.ts'
import type { CandidateRow, EventWithRole } from '../api.ts'

interface Props {
  candidate: CandidateRow
  event: EventWithRole
  draggable: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onOpen: () => void
}

/** First two answered non-system fields give a quick read of the candidate on the card. */
function highlights(c: CandidateRow, e: EventWithRole): string[] {
  return answerFields(e.formFields)
    .filter((f) => !f.system && f.type !== 'textarea' && f.type !== 'checkbox' && f.type !== 'checkboxes' && f.type !== 'availability' && c.answers[f.key] !== undefined)
    .slice(0, 2)
    .map((f) => `${f.label}：${formatFieldAnswer(f, c.answers[f.key])}`)
}

export function CandidateCard({ candidate: c, event, draggable, onDragStart, onDragEnd, onOpen }: Props) {
  const needsScore = needsMyScore(c, event)
  return (
    <button
      type="button"
      className="card"
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onClick={onOpen}
    >
      <span className="card-name">{c.name}</span>
      {hasRoles(event) && (findRole(event, c.roleId)
        ? <span className="card-meta role-pill">{findRole(event, c.roleId)!.name}</span>
        : <span className="card-meta unassigned">角色：{UNASSIGNED}</span>)}
      {highlights(c, event).map((h) => (
        <span key={h} className="card-meta">{h}</span>
      ))}
      <span className="card-foot">
        {c.summary?.percent != null && <span className="score-pill">{c.summary.percent} 分（{c.summary.count} 人評）</span>}
        {c.duplicate && <span className="dup-pill">重複報名</span>}
        {needsScore && <span className="todo-pill">待你打分</span>}
      </span>
    </button>
  )
}

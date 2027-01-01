import type { EmailAction, Transition } from '../../../../shared/types.ts'
import { EmailActionsEditor } from './EmailActionsEditor.tsx'
import { removeTransition, type Flow } from './ops.ts'
import type { Selection } from './WorkflowCanvas.tsx'

interface Props {
  flow: Flow
  transition: Transition
  onChange: (next: Flow) => void
  onSelect: (s: Selection) => void
  /** The event has roles: interview time, role and interviewer emails are available (MIN-95). */
  hasRoles?: boolean
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))
const NEW_ACTION: EmailAction = { type: 'email', recipient: 'candidate', subject: '{{event}}｜', body: '{{name}} 你好，\n\n' }

export function TransitionDetail({ flow, transition: t, onChange, onSelect, hasRoles = false }: Props) {
  const index = flow.transitions.findIndex((x) => x.id === t.id)
  const setT = (next: Transition) => onChange({ ...flow, transitions: replaceAt(flow.transitions, index, next) })
  const name = new Map(flow.stages.map((s) => [s.id, s.name || '（未命名）']))
  const options = flow.stages.map((s) => <option key={s.id} value={s.id}>{name.get(s.id)}</option>)

  return (
    <div className="wf-detail" role="region" aria-label="切換設定">
      <h3>{name.get(t.from)} → {name.get(t.to)}</h3>
      <p className="muted small">看板上只能沿著設定好的切換移動人選。</p>
      <div className="row">
        <select aria-label="從" value={t.from} onChange={(e) => setT({ ...t, from: e.target.value })}>{options}</select>
        <span>到</span>
        <select aria-label="到" value={t.to} onChange={(e) => setT({ ...t, to: e.target.value })}>{options}</select>
      </div>
      <div className="row">
        <button className="link-btn" onClick={() => onSelect({ kind: 'stage', id: t.from })}>← 回到「{name.get(t.from)}」</button>
        <button
          className="link-btn danger"
          onClick={() => {
            onChange(removeTransition(flow, t.id))
            onSelect({ kind: 'stage', id: t.from })
          }}
        >
          刪除切換
        </button>
      </div>

      <h4>切換時寄信</h4>
      <p className="muted small">信件不會立即寄出，會先進「待寄信件」等你確認。</p>
      <p className="muted small">
        可用 {'{{name}}'}、{'{{email}}'}、{'{{event}}'}、{'{{role}}'}、{'{{from}}'}、{'{{to}}'}，或報名表欄位 key（例如 {'{{track}}'}）。
        {hasRoles && <> 依角色排面試時，{'{{interviewTime}}'} 帶入確認的面試時間（有個別時間的用個別時間），寄給面試官的信可以用 {'{{candidates}}'}。</>}
      </p>
      <EmailActionsEditor actions={t.actions} onChange={(actions) => setT({ ...t, actions })} newAction={NEW_ACTION} allowInterviewers={hasRoles} />
    </div>
  )
}

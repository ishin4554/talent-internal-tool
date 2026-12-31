import type { EmailAction, Transition } from '../../../../shared/types.ts'
import { removeTransition, type Flow } from './ops.ts'
import type { Selection } from './WorkflowCanvas.tsx'

interface Props {
  flow: Flow
  transition: Transition
  onChange: (next: Flow) => void
  onSelect: (s: Selection) => void
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))
const NEW_ACTION: EmailAction = { type: 'email', recipient: 'candidate', subject: '{{event}}｜', body: '{{name}} 你好，\n\n' }

export function TransitionDetail({ flow, transition: t, onChange, onSelect }: Props) {
  const index = flow.transitions.findIndex((x) => x.id === t.id)
  const setT = (next: Transition) => onChange({ ...flow, transitions: replaceAt(flow.transitions, index, next) })
  const setA = (ai: number, a: EmailAction) => setT({ ...t, actions: replaceAt(t.actions, ai, a) })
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
      </p>
      {t.actions.map((a, ai) => (
        <div key={ai} className="action">
          <div className="row">
            <span className="muted small">寄給</span>
            <select aria-label="收件人" value={a.recipient} onChange={(e) => setA(ai, { ...a, recipient: e.target.value as EmailAction['recipient'] })}>
              <option value="candidate">人選本人</option>
              <option value="custom">指定 Email</option>
            </select>
            {a.recipient === 'custom' && (
              <input aria-label="指定 Email" placeholder="a@x.org, b@x.org" value={a.customTo ?? ''} onChange={(e) => setA(ai, { ...a, customTo: e.target.value })} />
            )}
            <button className="link-btn danger" onClick={() => setT({ ...t, actions: t.actions.filter((_, j) => j !== ai) })}>移除</button>
          </div>
          <input aria-label="主旨" value={a.subject} onChange={(e) => setA(ai, { ...a, subject: e.target.value })} />
          <textarea aria-label="內文" rows={5} value={a.body} onChange={(e) => setA(ai, { ...a, body: e.target.value })} />
        </div>
      ))}
      <button className="link-btn" onClick={() => setT({ ...t, actions: [...t.actions, NEW_ACTION] })}>＋ 寄信動作</button>
    </div>
  )
}

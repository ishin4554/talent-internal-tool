import type { EventInput } from '../../../shared/eventConfig.ts'
import { uid } from '../../../shared/defaults.ts'
import type { EmailAction, Transition } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))
const NEW_ACTION: EmailAction = { type: 'email', recipient: 'candidate', subject: '{{event}}｜', body: '{{name}} 你好，\n\n' }

export function TransitionsEditor({ draft, patch }: { draft: EventInput; patch: Patch }) {
  const setT = (i: number, t: Transition) => patch({ transitions: replaceAt(draft.transitions, i, t) })
  const setA = (i: number, ai: number, a: EmailAction) => setT(i, { ...draft.transitions[i], actions: replaceAt(draft.transitions[i].actions, ai, a) })
  const first = draft.stages[0]?.id ?? ''
  const options = draft.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)

  return (
    <section className="settings-sec">
      <h2>狀態切換與寄信</h2>
      <p className="muted small">
        只有列在這裡的切換能在看板上執行。信件內容可用 {'{{name}}'}、{'{{email}}'}、{'{{event}}'}、{'{{role}}'}、{'{{from}}'}、{'{{to}}'}，或報名表欄位 key（例如 {'{{track}}'}）。
      </p>
      {draft.transitions.map((t, i) => (
        <div key={t.id} className="transition">
          <div className="row">
            <select aria-label="從" value={t.from} onChange={(e) => setT(i, { ...t, from: e.target.value })}>{options}</select>
            <span>到</span>
            <select aria-label="到" value={t.to} onChange={(e) => setT(i, { ...t, to: e.target.value })}>{options}</select>
            <button className="link-btn danger" onClick={() => patch({ transitions: draft.transitions.filter((x) => x.id !== t.id) })}>刪除切換</button>
          </div>
          {t.actions.map((a, ai) => (
            <div key={ai} className="action">
              <div className="row">
                <span className="muted small">寄信給</span>
                <select
                  aria-label="收件人"
                  value={a.recipient}
                  onChange={(e) => setA(i, ai, { ...a, recipient: e.target.value as EmailAction['recipient'] })}
                >
                  <option value="candidate">人選本人</option>
                  <option value="custom">指定 Email</option>
                </select>
                {a.recipient === 'custom' && (
                  <input aria-label="指定 Email" placeholder="a@x.org, b@x.org" value={a.customTo ?? ''} onChange={(e) => setA(i, ai, { ...a, customTo: e.target.value })} />
                )}
                <button className="link-btn danger" onClick={() => setT(i, { ...t, actions: t.actions.filter((_, j) => j !== ai) })}>移除</button>
              </div>
              <input aria-label="主旨" value={a.subject} onChange={(e) => setA(i, ai, { ...a, subject: e.target.value })} />
              <textarea aria-label="內文" rows={4} value={a.body} onChange={(e) => setA(i, ai, { ...a, body: e.target.value })} />
            </div>
          ))}
          <button className="link-btn" onClick={() => setT(i, { ...t, actions: [...t.actions, NEW_ACTION] })}>＋ 寄信動作</button>
        </div>
      ))}
      <button className="btn" disabled={draft.stages.length < 2} onClick={() => patch({ transitions: [...draft.transitions, { id: uid('t'), from: first, to: draft.stages[1]?.id ?? first, actions: [] }] })}>
        新增狀態切換
      </button>
    </section>
  )
}

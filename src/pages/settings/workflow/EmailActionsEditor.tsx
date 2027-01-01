import type { EmailAction } from '../../../../shared/types.ts'

interface Props {
  actions: EmailAction[]
  onChange: (next: EmailAction[]) => void
  /** Template for a newly added email. */
  newAction: EmailAction
  /** What 人選本人 is called here (e.g. 報名者本人). */
  candidateLabel?: string
  /** Optional warning under one email (e.g. variables that will render empty). */
  noteFor?: (action: EmailAction) => string | null
  /** Offer 該角色的面試官 as a recipient (transition emails; MIN-95). */
  allowInterviewers?: boolean
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))

/** Recipient / subject / body editor shared by transition emails and apply emails. */
export function EmailActionsEditor({ actions, onChange, newAction, candidateLabel = '人選本人', noteFor, allowInterviewers = false }: Props) {
  const setA = (ai: number, a: EmailAction) => onChange(replaceAt(actions, ai, a))
  return (
    <>
      {actions.map((a, ai) => (
        <div key={ai} className="action">
          <div className="row">
            <span className="muted small">寄給</span>
            <select aria-label="收件人" value={a.recipient} onChange={(e) => setA(ai, { ...a, recipient: e.target.value as EmailAction['recipient'] })}>
              <option value="candidate">{candidateLabel}</option>
              <option value="custom">指定 Email</option>
              {(allowInterviewers || a.recipient === 'interviewers') && <option value="interviewers">該角色的面試官</option>}
            </select>
            {a.recipient === 'custom' && (
              <input aria-label="指定 Email" placeholder="a@x.org, b@x.org" value={a.customTo ?? ''} onChange={(e) => setA(ai, { ...a, customTo: e.target.value })} />
            )}
            <button className="link-btn danger" onClick={() => onChange(actions.filter((_, j) => j !== ai))}>移除</button>
          </div>
          <input aria-label="主旨" value={a.subject} onChange={(e) => setA(ai, { ...a, subject: e.target.value })} />
          <textarea aria-label="內文" rows={5} value={a.body} onChange={(e) => setA(ai, { ...a, body: e.target.value })} />
          {a.recipient === 'interviewers' && (
            <p className="muted small" role="note">同一個角色、同一個面試時間的人選一起換關時，每位面試官只會收到一封信，{'{{candidates}}'} 會列出這些人選。這封信可以用 {'{{event}}'}、{'{{role}}'}、{'{{interviewTime}}'}、{'{{candidates}}'}、{'{{from}}'}、{'{{to}}'}。</p>
          )}
          {noteFor?.(a) && <p className="action-note small" role="note">{noteFor(a)}</p>}
        </div>
      ))}
      <button className="link-btn" onClick={() => onChange([...actions, newAction])}>＋ 寄信動作</button>
    </>
  )
}

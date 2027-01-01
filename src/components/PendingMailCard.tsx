import { useState } from 'react'
import type { OutboxEmail } from '../../shared/types.ts'
import { api } from '../api.ts'
import { STATUS_LABEL } from './MailItem.tsx'

interface Props {
  mail: OutboxEmail
  candidateName: string
  eventTitle: string
  checked: boolean
  busy: boolean
  onToggle: () => void
  onOpenCandidate: () => void
  onSend: () => Promise<void>
  onChanged: () => Promise<void>
}

type Draft = Pick<OutboxEmail, 'to' | 'subject' | 'body'>

export function PendingMailCard({ mail, candidateName, eventTitle, checked, busy, onToggle, onOpenCandidate, onSend, onChanged }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const disabled = busy || saving

  async function run(work: () => Promise<unknown>) {
    setSaving(true)
    setError(null)
    try {
      await work()
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗')
    } finally {
      setSaving(false)
    }
  }

  const save = () => run(async () => {
    await api.editEmail(mail.id, draft!)
    setDraft(null)
  })
  const cancel = () => run(() => api.cancelEmail(mail.id))
  const remove = () => {
    if (window.confirm(`確定刪除「${mail.subject}」？刪除後無法復原。`)) void run(() => api.deleteEmail(mail.id))
  }

  return (
    <article className={`pending-mail${mail.status === 'failed' ? ' is-failed' : ''}`} aria-label={`信件：${mail.subject}`}>
      <header className="pending-head">
        <input type="checkbox" checked={checked} disabled={disabled || draft !== null} onChange={onToggle} aria-label={`選取「${mail.subject}」`} />
        <strong>{mail.subject}</strong>
        <span className={`mail-status mail-${mail.status}`}>{STATUS_LABEL[mail.status]}</span>
      </header>
      <dl className="pending-meta small">
        <dt>收件人</dt><dd>{mail.to}</dd>
        {mail.group && mail.group.candidateNames.length > 1 ? (
          <><dt>人選</dt><dd>{mail.group.candidateNames.join('、')}（寄給面試官，{mail.group.candidateNames.length} 位同一時段）</dd></>
        ) : (
          <><dt>人選</dt><dd><button className="link-btn inline-link" onClick={onOpenCandidate}>{candidateName}</button></dd></>
        )}
        <dt>招募事件</dt><dd>{eventTitle}</dd>
        <dt>產生時間</dt><dd>{new Date(mail.createdAt).toLocaleString('zh-TW')}</dd>
        {mail.attemptedAt && <><dt>上次嘗試</dt><dd>{new Date(mail.attemptedAt).toLocaleString('zh-TW')}</dd></>}
      </dl>
      {mail.error && <p className="error small">寄送失敗：{mail.error}</p>}
      {draft ? (
        <div className="pending-edit">
          <label>收件人（多個用逗號分隔）<input value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
          <label>主旨<input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></label>
          <label>內文<textarea rows={8} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
          <div className="pending-actions">
            <button className="btn primary" disabled={disabled} onClick={save}>儲存修改</button>
            <button className="link-btn" disabled={disabled} onClick={() => setDraft(null)}>放棄修改</button>
          </div>
        </div>
      ) : (
        <>
          <pre className="pending-body">{mail.body}</pre>
          <div className="pending-actions">
            <button className="btn primary" disabled={disabled} onClick={onSend}>{mail.status === 'failed' ? '重寄' : '確認寄出'}</button>
            <button className="btn" disabled={disabled} onClick={() => setDraft({ to: mail.to, subject: mail.subject, body: mail.body })}>編輯</button>
            <button className="link-btn" disabled={disabled} onClick={cancel}>取消寄送</button>
            <button className="link-btn danger" disabled={disabled} onClick={remove}>刪除</button>
          </div>
        </>
      )}
      {error && <p className="error small">{error}</p>}
    </article>
  )
}

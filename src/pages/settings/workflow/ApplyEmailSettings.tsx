import type { EventInput } from '../../../../shared/eventConfig.ts'
import type { ApplyEmails, EmailAction } from '../../../../shared/types.ts'
import type { Patch } from '../EventSettings.tsx'
import { previewApplyEmails } from './applyPreview.ts'
import { EmailActionsEditor } from './EmailActionsEditor.tsx'

interface Props {
  draft: EventInput
  patch: Patch
  hasError?: boolean
}

const CONFIRM_TEMPLATE: EmailAction = {
  type: 'email',
  recipient: 'candidate',
  subject: '{{event}}｜已收到你的報名',
  body: '{{name}} 你好，\n\n謝謝你報名{{event}}，我們已經收到你的資料。後續結果會再用 Email 通知你。\n\n招募組',
}
const NEW_ACTION: EmailAction = { type: 'email', recipient: 'custom', customTo: '', subject: '{{event}}｜新報名：{{name}}', body: '{{name}}（{{email}}）剛送出報名。' }
const OFF: ApplyEmails = { enabled: false, actions: [] }

/** Emails sent automatically right after someone submits the public application form. */
export function ApplyEmailSettings({ draft, patch, hasError = false }: Props) {
  const current = draft.applyEmails ?? OFF
  const set = (next: ApplyEmails) => patch({ applyEmails: next })
  // First switch-on starts from a ready-made confirmation email; switching off keeps the emails for later.
  const toggle = (enabled: boolean) =>
    set({ enabled, actions: enabled && current.actions.length === 0 ? [CONFIRM_TEMPLATE] : current.actions })
  const previews = current.enabled ? previewApplyEmails(draft) : []

  return (
    <div className={`apply-mail${hasError ? ' has-error' : ''}`} role="region" aria-label="報名送出時寄信">
      <div className="row apply-mail-head">
        <div>
          <h3>報名送出時寄信</h3>
          <p className="muted small">開啟後，報名者送出報名表就會立刻寄出，不會進「待寄信件」等你確認。同一個 Email 重複報名不會再寄。</p>
        </div>
        <label className="fb-switch">
          <span>{current.enabled ? '已開啟' : '已關閉'}</span>
          <input type="checkbox" role="switch" aria-label="報名送出時自動寄信" checked={current.enabled} onChange={(e) => toggle(e.target.checked)} />
        </label>
      </div>
      {current.enabled && (
        <div className="apply-mail-body">
          <div className="apply-mail-edit">
            <p className="muted small">
              可用 {'{{name}}'}、{'{{email}}'}、{'{{event}}'}、{'{{role}}'}、{'{{to}}'}（第一個狀態），或報名表欄位 key（例如 {'{{track}}'}）。
            </p>
            <EmailActionsEditor
              actions={current.actions}
              onChange={(actions) => set({ ...current, actions })}
              newAction={NEW_ACTION}
              candidateLabel="報名者本人"
            />
          </div>
          <div className="apply-mail-preview" aria-label="信件預覽">
            <h4>信件預覽</h4>
            <p className="muted small">用範例報名者「王小明」顯示，其他欄位以「題目」代替。</p>
            {previews.length === 0 && <p className="muted small">還沒有要寄的信。</p>}
            {previews.map((m, i) => (
              <article key={i} className="mail-preview">
                <dl className="small">
                  <dt>寄給</dt><dd>{m.to || '（尚未填收件人）'}</dd>
                  <dt>主旨</dt><dd>{m.subject}</dd>
                </dl>
                <pre>{m.body}</pre>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

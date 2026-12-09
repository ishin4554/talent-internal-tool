import type { OutboxEmail } from '../../shared/types.ts'

const STATUS_LABEL: Record<OutboxEmail['status'], string> = {
  pending: '寄送中',
  sent: '已寄出',
  failed: '寄送失敗',
  logged: '僅記錄（未設定寄信服務）',
}

export function MailItem({ mail, showTime = false }: { mail: OutboxEmail; showTime?: boolean }) {
  // Older rows (before delivery existed) have no status: treat as logged.
  const status = mail.status ?? 'logged'
  return (
    <details className="mail">
      <summary>
        {mail.subject}
        <span className="muted small">　寄給 {mail.to}{showTime && `，${new Date(mail.createdAt).toLocaleString('zh-TW')}`}</span>
        <span className={`mail-status mail-${status}`}>{STATUS_LABEL[status]}</span>
      </summary>
      {mail.error && <p className="error small">{mail.error}</p>}
      <pre>{mail.body}</pre>
    </details>
  )
}

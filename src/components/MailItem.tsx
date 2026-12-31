import type { OutboxEmail } from '../../shared/types.ts'

export const STATUS_LABEL: Record<OutboxEmail['status'], string> = {
  pending: '待寄出',
  sending: '寄送中',
  sent: '已寄出',
  failed: '寄送失敗',
  logged: '僅記錄（未設定寄信服務）',
  cancelled: '已取消',
}

const time = (iso: string) => new Date(iso).toLocaleString('zh-TW')

export function MailItem({ mail, showTime = false }: { mail: OutboxEmail; showTime?: boolean }) {
  // Older rows (before delivery existed) have no status: treat as logged.
  const status = mail.status ?? 'logged'
  return (
    <details className="mail">
      <summary>
        {mail.subject}
        <span className="muted small">　寄給 {mail.to}{showTime && `，${time(mail.createdAt)}`}</span>
        <span className={`mail-status mail-${status}`}>{STATUS_LABEL[status]}</span>
      </summary>
      {mail.sentAt && <p className="muted small">寄出時間：{time(mail.sentAt)}</p>}
      {mail.error && <p className="error small">{mail.error}</p>}
      <pre>{mail.body}</pre>
    </details>
  )
}

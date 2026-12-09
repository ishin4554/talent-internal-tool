import { api } from '../api.ts'
import { MailItem } from '../components/MailItem.tsx'
import { useAsync } from '../useAsync.ts'

export function OutboxPage({ eventId }: { eventId: string }) {
  const { data, error } = useAsync(() => api.outbox(eventId), [eventId])
  if (error) return <p className="error">{error}</p>
  return (
    <div className="outbox">
      <p className="muted small">狀態切換時自動寄出的信件。伺服器沒有設定寄信服務時，信件只會記錄在這裡。</p>
      {data?.length === 0 && <p className="empty">還沒有任何信件。在設定頁的「狀態切換」加上寄信動作後，移動人選就會產生信件。</p>}
      {data?.map((m) => <MailItem key={m.id} mail={m} showTime />)}
    </div>
  )
}

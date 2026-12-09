import { api } from '../api.ts'
import { useAsync } from '../useAsync.ts'

export function OutboxPage({ eventId }: { eventId: string }) {
  const { data, error } = useAsync(() => api.outbox(eventId), [eventId])
  if (error) return <p className="error">{error}</p>
  return (
    <div className="outbox">
      <p className="muted small">狀態切換時自動產生的信件。目前寄送管道為「寄件匣」模式：信件只記錄在這裡，尚未接上真正的寄信服務。</p>
      {data?.length === 0 && <p className="empty">還沒有任何信件。在設定頁的「狀態切換」加上寄信動作後，移動人選就會產生信件。</p>}
      {data?.map((m) => (
        <details key={m.id} className="mail">
          <summary>
            {m.subject}
            <span className="muted small">　寄給 {m.to}，{new Date(m.createdAt).toLocaleString('zh-TW')}</span>
          </summary>
          <pre>{m.body}</pre>
        </details>
      ))}
    </div>
  )
}

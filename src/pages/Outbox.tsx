import { api } from '../api.ts'
import { MailItem } from '../components/MailItem.tsx'
import { useAsync } from '../useAsync.ts'

export function OutboxPage({ eventId }: { eventId: string }) {
  const { data, error } = useAsync(() => api.outbox(eventId), [eventId])
  if (error) return <p className="error">{error}</p>
  return (
    <div className="outbox">
      <p className="muted small">所有信件（含待寄出、已寄出、失敗與已取消）。待寄出的信要到「待寄信件」確認後才會寄出；伺服器沒有設定寄信服務時，寄出的信只會記錄在這裡。</p>
      {data?.length === 0 && <p className="empty">還沒有任何信件。在設定頁的「狀態切換」加上寄信動作後，移動人選就會產生待寄出的信件；開啟「報名送出時寄信」後，報名送出就會直接寄出。</p>}
      {data?.map((m) => <MailItem key={m.id} mail={m} showTime />)}
    </div>
  )
}

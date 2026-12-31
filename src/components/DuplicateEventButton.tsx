import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.ts'
import { useSession } from '../auth.tsx'
import { ConfirmDialog } from './ConfirmDialog.tsx'

interface Props {
  eventId: string
  title: string
  className?: string
  /** Extra warning shown in the dialog (e.g. unsaved edits are not copied). */
  note?: string
}

/** 「複製」: copies an event's settings (not its candidates or mail) and opens the copy's settings. */
export function DuplicateEventButton({ eventId, title, className = 'btn', note }: Props) {
  const { refresh } = useSession()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [copyMembers, setCopyMembers] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setOpen(false)
    setError(null)
  }

  async function duplicate() {
    setBusy(true)
    setError(null)
    try {
      const copy = await api.duplicateEvent(eventId, copyMembers)
      await refresh()
      setOpen(false)
      navigate(`/events/${copy.id}/settings`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '複製失敗，請再試一次')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-label={`複製「${title}」`}>複製</button>
      {open && (
        <ConfirmDialog
          message={`複製「${title}」成一個新的招募？`}
          confirmLabel={busy ? '複製中…' : '複製招募'}
          confirmDisabled={busy}
          onConfirm={duplicate}
          onCancel={close}
        >
          <ul className="confirm-details">
            <li>會複製：基本資料、報名表欄位、狀態與打分表、流程與寄信設定</li>
            <li>不會複製：報名名單、打分、待寄信件和寄信紀錄</li>
            <li>新的招募會是草稿，標題加上「（複本）」，複製完會打開它的設定頁</li>
          </ul>
          {note && <p className="dirty-note">{note}</p>}
          <label className="confirm-option">
            <input type="checkbox" checked={copyMembers} onChange={(e) => setCopyMembers(e.target.checked)} />
            一併複製成員與角色
          </label>
          {error && <p className="error" role="alert">{error}</p>}
        </ConfirmDialog>
      )}
    </>
  )
}

import { useState } from 'react'
import { NO_ROLE, rolesOf, UNASSIGNED } from '../../shared/roles.ts'
import { api, type EventWithRole } from '../api.ts'

interface Props {
  event: EventWithRole
  /** Picked rows that are currently listed. */
  candidateIds: string[]
  /** How many applicants have no role yet. */
  unassigned: number
  onShowUnassigned: () => void
  onDone: () => Promise<void>
}

/** Give several applicants a role at once, e.g. everyone who applied before the event had roles (未指定). */
export function RoleBulkBar({ event, candidateIds, unassigned, onShowUnassigned, onDone }: Props) {
  const [roleId, setRoleId] = useState('')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const roles = rolesOf(event)
  const label = roleId === NO_ROLE ? UNASSIGNED : roles.find((r) => r.id === roleId)?.name

  async function apply() {
    setMsg(null)
    try {
      const { updated } = await api.assignRole(event.id, candidateIds, roleId === NO_ROLE ? null : roleId)
      setMsg({ kind: 'ok', text: `已把 ${updated} 人設為「${label}」` })
      setRoleId('')
      await onDone()
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : '指定失敗' })
    }
  }

  return (
    <div className="role-bulk" role="region" aria-label="批次指定角色">
      {unassigned > 0 && (
        <span className="small">
          有 <strong>{unassigned}</strong> 人還沒有角色（{UNASSIGNED}），指定後才會納入該角色的時段彙整和面試安排。
          <button type="button" className="link-btn inline-link" onClick={onShowUnassigned}>只看{UNASSIGNED}</button>
        </span>
      )}
      <span className="role-bulk-actions">
        <span className="muted small">已選 {candidateIds.length} 人</span>
        <select aria-label="要指定的角色" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
          <option value="">指定角色⋯</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          <option value={NO_ROLE}>改回{UNASSIGNED}</option>
        </select>
        <button type="button" className="btn" disabled={!roleId || candidateIds.length === 0} onClick={apply}>
          套用到 {candidateIds.length} 人
        </button>
      </span>
      {msg && <p className={msg.kind === 'ok' ? 'notice small' : 'error small'} role="status">{msg.text}</p>}
    </div>
  )
}

import { type FormEvent, useEffect, useState } from 'react'
import type { EventRole } from '../../shared/types.ts'
import { api, type AdminUser } from '../api.ts'
import { useSession } from '../auth.tsx'
import { useConfirm } from '../components/ConfirmDialog.tsx'
import { useAsync } from '../useAsync.ts'

export function AdminPage() {
  const { user: me, refresh } = useSession()
  const users = useAsync(() => api.users(), [])
  const events = useAsync(() => api.events(), [])
  const [error, setError] = useState<string | null>(null)
  /** Row that just saved, so its "已更新" note can fade after a moment. */
  const [savedRow, setSavedRow] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()

  useEffect(() => {
    if (!savedRow) return
    const timer = setTimeout(() => setSavedRow(null), 2500)
    return () => clearTimeout(timer)
  }, [savedRow])

  async function run(action: () => Promise<unknown>, rowId?: string) {
    try {
      await action()
      setError(null)
      await Promise.all([users.reload(), refresh()])
      if (rowId) setSavedRow(rowId)
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗')
    }
  }

  async function setAdmin(u: AdminUser, isAdmin: boolean) {
    if (isAdmin) {
      const ok = await confirm({
        message: `把「${u.name}」設成管理員？管理員可以看到並修改所有招募事件，也能管理成員權限。`,
        confirmLabel: '設成管理員',
      })
      if (!ok) return
    }
    await run(() => api.updateUser(u.id, { isAdmin }), u.id)
  }

  const roleOf = (u: AdminUser, eventId: string) => u.permissions.find((p) => p.eventId === eventId)?.role ?? ''

  return (
    <section className="page">
      <header className="page-head">
        <h1>權限管理</h1>
      </header>
      <p className="muted">報名者不需要帳號。這裡管理招募組、面試官等內部成員：「可操作」能改設定、移動人選、看寄信紀錄；「只能打分」只能看人選與打分。管理員可看所有招募。</p>
      <NewUserForm onCreate={(body) => run(() => api.createUser(body))} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="table-wrap">
        <table className="table perm-table">
          <thead>
            <tr>
              <th>成員</th>
              <th>管理員</th>
              {events.data?.map((e) => <th key={e.id}>{e.title}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.name}</strong>
                  <span className="row-saved small" role="status">{savedRow === u.id ? '已更新' : ''}</span>
                  <div className="muted small">{u.email}</div>
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${u.name} 是管理員`}
                    checked={u.isAdmin}
                    disabled={u.id === me.id}
                    onChange={(e) => void setAdmin(u, e.target.checked)}
                  />
                </td>
                {events.data?.map((e) => (
                  <td key={e.id}>
                    {u.isAdmin ? (
                      <span className="muted small">全部權限</span>
                    ) : (
                      <select
                        aria-label={`${u.name} 在 ${e.title} 的權限`}
                        value={roleOf(u, e.id)}
                        onChange={(ev) => run(() => api.setPermission(u.id, e.id, (ev.target.value || null) as EventRole | null), u.id)}
                      >
                        <option value="">無權限</option>
                        <option value="operator">可操作</option>
                        <option value="scorer">只能打分</option>
                      </select>
                    )}
                  </td>
                ))}
                <td>
                  {u.id !== me.id && (
                    <button className="link-btn danger" onClick={() => window.confirm(`移除 ${u.name}？`) && run(() => api.deleteUser(u.id))}>移除</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog}
    </section>
  )
}

function NewUserForm({ onCreate }: { onCreate: (b: { email: string; name: string; isAdmin: boolean }) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    await onCreate({ email, name, isAdmin: false })
    setEmail('')
    setName('')
  }
  return (
    <form className="row new-user" onSubmit={submit}>
      <input aria-label="姓名" placeholder="姓名" value={name} onChange={(e) => setName(e.target.value)} required />
      <input aria-label="Email" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <button className="btn primary" type="submit">新增成員</button>
    </form>
  )
}

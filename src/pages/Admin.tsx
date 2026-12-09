import { type FormEvent, useState } from 'react'
import type { EventRole } from '../../shared/types.ts'
import { api, type AdminUser } from '../api.ts'
import { useSession } from '../auth.tsx'
import { useAsync } from '../useAsync.ts'

export function AdminPage() {
  const { user: me, refresh } = useSession()
  const users = useAsync(() => api.users(), [])
  const events = useAsync(() => api.events(), [])
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<unknown>) {
    try {
      await action()
      setError(null)
      await Promise.all([users.reload(), refresh()])
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗')
    }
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
                  <div className="muted small">{u.email}</div>
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${u.name} 是管理員`}
                    checked={u.isAdmin}
                    disabled={u.id === me.id}
                    onChange={(e) => run(() => api.updateUser(u.id, { isAdmin: e.target.checked }))}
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
                        onChange={(ev) => run(() => api.setPermission(u.id, e.id, (ev.target.value || null) as EventRole | null))}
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

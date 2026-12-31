import { type ReactNode, useEffect, useRef } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api.ts'
import { useSession } from '../auth.tsx'
import { useAsync } from '../useAsync.ts'

export function Shell({ children }: { children: ReactNode }) {
  const { user, refresh } = useSession()
  const navigate = useNavigate()
  const { data: events, reload } = useAsync(() => api.events(), [])
  const { pathname } = useLocation()
  // Reload (without clearing) on navigation, so a new / copied / renamed event shows up in the rail.
  const mounted = useRef(false)
  useEffect(() => {
    if (mounted.current) void reload()
    mounted.current = true
  }, [pathname, reload])

  async function logout() {
    await api.logout()
    await refresh()
    navigate('/')
  }

  return (
    <div className="shell">
      <aside className="rail">
        <NavLink to="/" className="brand">曼陀號招募台</NavLink>
        <nav className="rail-events" aria-label="招募事件">
          {(events ?? []).map((e) => (
            <NavLink key={e.id} to={`/events/${e.id}`} className="rail-link">
              <span>{e.title}</span>
              <small>{e.role === 'scorer' ? '打分' : e.status === 'open' ? '報名中' : e.status === 'draft' ? '草稿' : '已結束'}</small>
            </NavLink>
          ))}
        </nav>
        <div className="rail-foot">
          {user.isAdmin && <NavLink to="/admin" className="rail-link">權限管理</NavLink>}
          <div className="whoami">
            <span>{user.name}</span>
            <button type="button" className="link-btn" onClick={logout}>登出</button>
          </div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  )
}

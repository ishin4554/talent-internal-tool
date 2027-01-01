import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { api } from './api.ts'
import { type Session, SessionContext } from './auth.tsx'
import { Shell } from './components/Shell.tsx'
import { AdminPage } from './pages/Admin.tsx'
import { ApplyPage } from './pages/Apply.tsx'
import { AvailabilityFormPage } from './pages/AvailabilityForm.tsx'
import { EventPage } from './pages/EventPage.tsx'
import { HomePage } from './pages/Home.tsx'
import { LoginPage } from './pages/Login.tsx'

export function App() {
  const [session, setSession] = useState<Omit<Session, 'refresh'> | null | undefined>(undefined)

  const refresh = useCallback(async () => {
    try {
      setSession(await api.me())
    } catch {
      setSession(null)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <Routes>
      <Route path="/apply/:eventId" element={<ApplyPage />} />
      <Route path="/availability/:token" element={<AvailabilityFormPage />} />
      <Route
        path="*"
        element={
          session === undefined ? null : session === null ? (
            <LoginPage onLogin={refresh} />
          ) : (
            <SessionContext.Provider value={{ ...session, refresh }}>
              <Shell>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/events/:eventId/*" element={<EventPage />} />
                  <Route path="/admin" element={session.user.isAdmin ? <AdminPage /> : <Navigate to="/" />} />
                  <Route path="*" element={<Navigate to="/" />} />
                </Routes>
              </Shell>
            </SessionContext.Provider>
          )
        }
      />
    </Routes>
  )
}

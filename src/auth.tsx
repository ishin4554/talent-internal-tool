import { createContext, useContext } from 'react'
import type { EventRole, User } from '../shared/types.ts'

export interface Session {
  user: User
  roles: Record<string, EventRole | null>
  refresh: () => Promise<void>
}

export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const s = useContext(SessionContext)
  if (!s) throw new Error('useSession must be used inside SessionContext')
  return s
}

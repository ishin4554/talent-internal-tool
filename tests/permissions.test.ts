import { describe, expect, it } from 'vitest'
import { canOperate, canScore, canView, roleFor } from '../shared/permissions.ts'
import type { EventPermission } from '../shared/types.ts'
import { admin, op, outsider, scorer } from './fixtures.ts'

const perms: EventPermission[] = [
  { userId: op.id, eventId: 'e1', role: 'operator' },
  { userId: scorer.id, eventId: 'e1', role: 'scorer' },
]

describe('permissions', () => {
  it('admin can do everything on any event', () => {
    expect(canView(admin, 'e9', perms)).toBe(true)
    expect(canOperate(admin, 'e9', perms)).toBe(true)
    expect(canScore(admin, 'e9', perms)).toBe(true)
  })

  it('operator can view, operate and score only its event', () => {
    expect(canOperate(op, 'e1', perms)).toBe(true)
    expect(canScore(op, 'e1', perms)).toBe(true)
    expect(canView(op, 'e2', perms)).toBe(false)
  })

  it('scorer can view and score but not operate', () => {
    expect(canView(scorer, 'e1', perms)).toBe(true)
    expect(canScore(scorer, 'e1', perms)).toBe(true)
    expect(canOperate(scorer, 'e1', perms)).toBe(false)
  })

  it('user without permission sees nothing', () => {
    expect(canView(outsider, 'e1', perms)).toBe(false)
    expect(roleFor(outsider, 'e1', perms)).toBeNull()
  })
})

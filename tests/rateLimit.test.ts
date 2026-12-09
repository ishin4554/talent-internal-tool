import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../server/rateLimit.ts'

describe('createRateLimiter', () => {
  it('allows up to limit within window, then blocks, then resets', () => {
    let t = 0
    const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t })
    expect(rl.hit('ip')).toBe(true)
    expect(rl.hit('ip')).toBe(true)
    expect(rl.hit('ip')).toBe(false)
    expect(rl.hit('other')).toBe(true)
    t = 1001
    expect(rl.hit('ip')).toBe(true)
  })

  it('evicts expired windows so memory stays bounded', () => {
    let t = 0
    const rl = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t, maxKeys: 2 })
    rl.hit('a')
    rl.hit('b')
    t = 2000
    rl.hit('c')
    expect(rl.size()).toBe(1)
  })
})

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
})

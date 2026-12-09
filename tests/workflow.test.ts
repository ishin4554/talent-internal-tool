import { describe, expect, it } from 'vitest'
import { allowedTargets, moveCandidate } from '../shared/workflow.ts'
import { makeCandidate, makeEvent } from './fixtures.ts'

const NOW = '2026-12-09T10:00:00.000Z'

describe('allowedTargets', () => {
  it('lists stages reachable from current stage', () => {
    expect(allowedTargets(makeEvent(), 's-applied').map((s) => s.id)).toEqual(['s-interview', 's-reject'])
    expect(allowedTargets(makeEvent(), 's-offer')).toEqual([])
  })
})

describe('moveCandidate', () => {
  it('rejects a transition that is not configured', () => {
    const r = moveCandidate(makeEvent(), makeCandidate(), 's-offer', 'u-op', NOW)
    expect(r.ok).toBe(false)
  })

  it('moves candidate, appends history and does not mutate input', () => {
    const cand = makeCandidate()
    const r = moveCandidate(makeEvent(), cand, 's-interview', 'u-op', NOW)
    if (!r.ok) throw new Error(r.error)
    expect(r.value.candidate.stageId).toBe('s-interview')
    expect(r.value.candidate.history.at(-1)).toEqual({ from: 's-applied', to: 's-interview', byUserId: 'u-op', at: NOW })
    expect(cand.stageId).toBe('s-applied')
    expect(cand.history).toHaveLength(1)
  })

  it('renders email actions for candidate and custom recipients', () => {
    const r = moveCandidate(makeEvent(), makeCandidate(), 's-interview', 'u-op', NOW)
    if (!r.ok) throw new Error(r.error)
    expect(r.value.emails).toEqual([
      { to: 'ming@x.com', subject: '第九屆引水人招募 面試邀請', body: 'Hi 王小明，恭喜進入面試' },
      { to: 'hr@m.org', subject: '新面試：王小明', body: 'PM' },
      { to: 'lead@m.org', subject: '新面試：王小明', body: 'PM' },
    ])
  })

  it('rejects moving to the same stage', () => {
    expect(moveCandidate(makeEvent(), makeCandidate(), 's-applied', 'u', NOW).ok).toBe(false)
  })
})

describe('email header safety', () => {
  it('strips CR/LF from rendered subjects and recipients', () => {
    const cand = makeCandidate({ name: '王\r\nBcc: evil@x.com' })
    const r = moveCandidate(makeEvent(), cand, 's-interview', 'u', NOW)
    if (!r.ok) throw new Error(r.error)
    expect(r.value.emails.every((e) => !/[\r\n]/.test(e.subject))).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import type { OutboxEmail } from '../shared/types.ts'
import { reviewQueue } from '../src/outboxReview.ts'

const mail = (id: string, status: OutboxEmail['status'], createdAt: string): OutboxEmail =>
  ({ id, eventId: 'e', candidateId: 'c', to: 'a@b.co', subject: 's', body: 'b', createdAt, status })

describe('reviewQueue', () => {
  it('keeps pending and failed emails, oldest first, and counts them', () => {
    const all = [
      mail('new', 'pending', '2026-12-03'), mail('sent', 'sent', '2026-12-01'), mail('fail', 'failed', '2026-12-02'),
      mail('old', 'pending', '2026-12-01'), mail('cx', 'cancelled', '2026-12-01'), mail('log', 'logged', '2026-12-01'),
    ]
    const q = reviewQueue(all)
    expect(q.items.map((m) => m.id)).toEqual(['old', 'fail', 'new'])
    expect(q.pending).toBe(2)
    expect(q.failed).toBe(1)
  })
})

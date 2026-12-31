import { type OutboxEmail, REVIEWABLE } from '../shared/types.ts'

/** Emails waiting in the review area (pending + failed), oldest first so the queue is handled in order. */
export function reviewQueue(emails: OutboxEmail[]): { items: OutboxEmail[]; pending: number; failed: number } {
  const items = emails.filter((m) => REVIEWABLE.includes(m.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return {
    items,
    pending: items.filter((m) => m.status === 'pending').length,
    failed: items.filter((m) => m.status === 'failed').length,
  }
}

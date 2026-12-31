import type { OutboxEmail } from '../shared/types.ts'
import type { Mailer } from './mailer.ts'
import { isoNow } from './repo.ts'

/** Send claimed outbox emails one by one and persist each outcome (sent time, or the error for a later resend). */
export async function deliver(
  mailer: Mailer,
  queued: OutboxEmail[],
  save: (m: OutboxEmail) => Promise<OutboxEmail>,
  now: () => string = isoNow,
): Promise<OutboxEmail[]> {
  const results: OutboxEmail[] = []
  for (const { error: _previous, ...mail } of queued) {
    const attemptedAt = now()
    try {
      await mailer.send({ to: mail.to, subject: mail.subject, text: mail.body })
      results.push(await save({ ...mail, status: mailer.delivers ? 'sent' : 'logged', attemptedAt, sentAt: attemptedAt }))
    } catch (err) {
      console.error('Failed to send outbox email:', err)
      results.push(await save({ ...mail, status: 'failed', attemptedAt, error: err instanceof Error ? err.message : String(err) }))
    }
  }
  return results
}

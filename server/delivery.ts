import type { OutboxEmail } from '../shared/types.ts'
import type { Mailer } from './mailer.ts'
import { isoNow } from './repo.ts'

type Save = (m: OutboxEmail) => Promise<OutboxEmail>

/**
 * Persist a send outcome, retrying once. If it still fails the stored row stays `sending`, which blocks resends:
 * an email that actually went out is never recorded as failed (that would invite a duplicate resend).
 */
async function record(save: Save, outcome: OutboxEmail): Promise<OutboxEmail> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await save(outcome)
    } catch (err) {
      console.error(`Failed to record outbox outcome (attempt ${attempt}):`, err)
    }
  }
  return outcome
}

/** Send claimed outbox emails one by one and persist each outcome (sent time, or the error for a later resend). */
export async function deliver(mailer: Mailer, queued: OutboxEmail[], save: Save, now: () => string = isoNow): Promise<OutboxEmail[]> {
  const results: OutboxEmail[] = []
  for (const { error: _previous, ...mail } of queued) {
    const attemptedAt = now()
    let outcome: OutboxEmail
    try {
      await mailer.send({ to: mail.to, subject: mail.subject, text: mail.body })
      outcome = { ...mail, status: mailer.delivers ? 'sent' : 'logged', attemptedAt, sentAt: attemptedAt }
    } catch (err) {
      console.error('Failed to send outbox email:', err)
      outcome = { ...mail, status: 'failed', attemptedAt, error: err instanceof Error ? err.message : String(err) }
    }
    results.push(await record(save, outcome))
  }
  return results
}

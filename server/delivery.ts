import type { OutboxEmail } from '../shared/types.ts'
import type { Mailer } from './mailer.ts'

/** Send queued outbox emails one by one and persist each outcome. */
export async function deliver(mailer: Mailer, queued: OutboxEmail[], save: (m: OutboxEmail) => Promise<OutboxEmail>): Promise<OutboxEmail[]> {
  const results: OutboxEmail[] = []
  for (const mail of queued) {
    try {
      await mailer.send({ to: mail.to, subject: mail.subject, text: mail.body })
      results.push(await save({ ...mail, status: mailer.delivers ? 'sent' : 'logged' }))
    } catch (err) {
      console.error('Failed to send transition email:', err)
      results.push(await save({ ...mail, status: 'failed', error: err instanceof Error ? err.message : String(err) }))
    }
  }
  return results
}

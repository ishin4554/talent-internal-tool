import type { Candidate, OutboxEmail } from '../shared/types.ts'
import type { OutgoingEmail } from '../shared/workflow.ts'
import { deliver } from './delivery.ts'
import type { Mailer } from './mailer.ts'
import type { Repo } from './repo.ts'

/**
 * Send an applicant's confirmation emails right away (no operator review). Runs in the background, after the
 * application is saved. Each email is recorded in the outbox; a failed one stays `failed` so an operator can resend it.
 * Only the first application per (event, email) gets mail: the public form must not become a way to spam an address.
 */
export async function sendApplyEmails(repo: Repo, mailer: Mailer, candidate: Candidate, emails: OutgoingEmail[]): Promise<OutboxEmail[]> {
  if (emails.length === 0 || !(await repo.claimApplyMail(candidate.eventId, candidate.email))) return []
  const queued: OutboxEmail[] = []
  for (const e of emails) queued.push(await repo.insertEmail({ ...e, eventId: candidate.eventId, candidateId: candidate.id }))
  // Claim like a manual send does, so an operator pressing 寄出 in the review area at the same moment cannot double send.
  const claimed = (await Promise.all(queued.map((m) => repo.claimEmail(m.id)))).filter((m): m is OutboxEmail => m !== null)
  return deliver(mailer, claimed, repo.saveEmail, repo.now)
}

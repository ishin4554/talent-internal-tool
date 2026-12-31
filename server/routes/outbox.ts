import { REVIEWABLE, type OutboxEmail } from '../../shared/types.ts'
import { emailFor } from '../access.ts'
import { deliver } from '../delivery.ts'
import { body, fail, ok, router } from '../http.ts'
import { outboxEditSchema, outboxSendSchema } from '../schemas.ts'

const LOCKED = '這封信已寄出或已取消，無法再變更'
const DELETABLE: readonly OutboxEmail['status'][] = [...REVIEWABLE, 'cancelled']

/** Review area for queued emails: nothing leaves the server until an operator confirms it here. */
export const outboxRoutes = router()
  .post('/send', async (c) => {
    const { ids } = await body(c, outboxSendSchema)
    const repo = c.get('repo')
    const claimed: OutboxEmail[] = []
    const skipped: string[] = []
    const unique = [...new Set(ids)]
    // Check every id before sending anything: an email the user may not operate aborts the whole batch (404/403).
    // Ids already deleted by someone else are just skipped.
    const existing = (await Promise.all(unique.map((id) => repo.findEmail(id)))).filter((m) => m !== null)
    await Promise.all(existing.map((m) => emailFor(c, m.id)))
    const existingIds = new Set(existing.map((m) => m.id))
    for (const id of unique) {
      // Atomic claim: two operators confirming the same email never both send it.
      const mail = existingIds.has(id) ? await repo.claimEmail(id) : null
      if (mail) claimed.push(mail)
      else skipped.push(id)
    }
    const emails = await deliver(c.get('mailer'), claimed, repo.saveEmail, repo.now)
    return ok(c, { emails, skipped })
  })
  .patch('/:id', async (c) => {
    const edit = await body(c, outboxEditSchema)
    const { mail } = await emailFor(c, c.req.param('id'))
    // Conditional write: a send that claimed the mail after we read it wins, the edit gets 409.
    const saved = await c.get('repo').updateEmailIf(mail.id, REVIEWABLE, edit)
    return saved ? ok(c, saved) : fail(c, 409, LOCKED)
  })
  .post('/:id/cancel', async (c) => {
    const { mail } = await emailFor(c, c.req.param('id'))
    const saved = await c.get('repo').updateEmailIf(mail.id, REVIEWABLE, { status: 'cancelled' })
    return saved ? ok(c, saved) : fail(c, 409, LOCKED)
  })
  .delete('/:id', async (c) => {
    const { mail } = await emailFor(c, c.req.param('id'))
    const deleted = await c.get('repo').deleteEmailIf(mail.id, DELETABLE)
    return deleted ? ok(c, null) : fail(c, 409, '已寄出的信件要保留紀錄，無法刪除')
  })

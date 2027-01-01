import { randomUUID } from 'node:crypto'
import { validateSubmission } from '../../shared/form.ts'
import { ROLE_FIELD_KEY, roleIdForAnswer, rolesOf } from '../../shared/roles.ts'
import type { Candidate } from '../../shared/types.ts'
import { applyEmailsFor } from '../../shared/workflow.ts'
import { sendApplyEmails } from '../applyMail.ts'
import { body, fail, ok, router } from '../http.ts'
import { applySchema } from '../schemas.ts'

/** Unauthenticated endpoints used by applicants. Only `open` events are exposed. */
export const publicRoutes = router()
  .get('/events/:id', async (c) => {
    const event = await c.get('repo').findEvent(c.req.param('id'))
    if (!event || event.status !== 'open') return fail(c, 404, '此招募目前未開放報名')
    const { id, title, targetRole, jd, headcount, formFields } = event
    return ok(c, { id, title, targetRole, jd, headcount, formFields })
  })
  .post('/events/:id/apply', async (c) => {
    const repo = c.get('repo')
    const event = await repo.findEvent(c.req.param('id'))
    if (!event || event.status !== 'open') return fail(c, 404, '此招募目前未開放報名')
    const { answers: raw } = await body(c, applySchema)
    const result = validateSubmission(event.formFields, raw)
    if (!result.ok) return fail(c, 400, '報名表有欄位需要修正', result.errors)
    const email = String(result.answers.email)
    // Same response for duplicates so the form cannot probe who applied; flag instead of dropping,
    // so someone squatting a victim's email cannot silently block the real applicant.
    const duplicate = (await repo.listCandidates(event.id)).some((x) => x.email === email)
    const firstStage = event.stages[0]
    const now = repo.now()
    const roleId = roleIdForAnswer(rolesOf(event), result.answers[ROLE_FIELD_KEY])
    const candidate: Candidate = {
      id: randomUUID(),
      eventId: event.id,
      stageId: firstStage.id,
      name: String(result.answers.name),
      email,
      answers: result.answers,
      history: [{ from: null, to: firstStage.id, byUserId: null, at: now }],
      createdAt: now,
      ...(duplicate ? { duplicate: true } : {}),
      ...(roleId ? { roleId } : {}),
    }
    await repo.insertCandidate(candidate)
    // Sent after responding: a slow or failing mail service never fails or delays the application.
    const emails = duplicate ? [] : applyEmailsFor(event, candidate)
    if (emails.length > 0) c.get('background')(sendApplyEmails(repo, c.get('mailer'), candidate, emails))
    return ok(c, null, 201)
  })

import { inviteState } from '../../shared/availability.ts'
import { canOperate } from '../../shared/permissions.ts'
import { validateScore } from '../../shared/scoring.ts'
import { renderTemplate } from '../../shared/template.ts'
import { allowedTargets, moveCandidate, templateVars } from '../../shared/workflow.ts'
import { candidateFor } from '../access.ts'
import { appOrigin, availabilityLink, cancelStaleLinkMails, isSurvey, prepareInvite, RESEND_MAIL } from '../availability.ts'
import { body, fail, ok, router } from '../http.ts'
import { moveSchema, scoreSchema } from '../schemas.ts'

const STALE = '人選狀態已被其他人更新，請重新整理'

export const candidateRoutes = router()
  .get('/:id', async (c) => {
    const { event, candidate } = await candidateFor(c, c.req.param('id'), 'view')
    const repo = c.get('repo')
    const [users, rawScores, perms, invites] = await Promise.all([
      repo.listUsers(), repo.scoresForCandidate(candidate.id), repo.permissionsForUser(c.get('user').id), repo.invitesForCandidate(candidate.id),
    ])
    const operator = canOperate(c.get('user'), event.id, perms)
    const origin = appOrigin(c)
    // The link is a credential: only operators (who resend it) see it.
    const availability = invites
      .filter((i) => isSurvey(event.stages.find((s) => s.id === i.stageId)))
      .map(({ token, ...i }) => ({
        stageId: i.stageId, slots: i.slots, submittedAt: i.submittedAt ?? null, expiresAt: i.expiresAt,
        state: inviteState({ ...i, token }, candidate, repo.now()),
        ...(operator ? { link: availabilityLink(origin, token) } : {}),
      }))
    const userNames = Object.fromEntries(users.map((u) => [u.id, u.name]))
    const scores = rawScores.map((s) => ({ ...s, userName: userNames[s.userId] ?? '已刪除使用者' }))
    const history = candidate.history.map((h) => ({ ...h, byName: h.byUserId ? (userNames[h.byUserId] ?? '已刪除使用者') : null }))
    return ok(c, {
      candidate: { ...candidate, history },
      scores,
      emails: operator ? await repo.outboxForCandidate(candidate.id) : [],
      availability,
      allowedTargets: allowedTargets(event, candidate.stageId).map((s) => s.id),
    })
  })
  .post('/:id/move', async (c) => {
    const { toStageId, expectedStageId } = await body(c, moveSchema)
    const { event, candidate } = await candidateFor(c, c.req.param('id'), 'operate')
    if (expectedStageId && expectedStageId !== candidate.stageId) return fail(c, 409, STALE)
    const repo = c.get('repo')
    // Entering a time survey stage issues a fresh link the transition emails can include ({{availabilityLink}}).
    const target = event.stages.find((s) => s.id === toStageId)
    const prev = isSurvey(target) ? (await repo.invitesForCandidate(candidate.id)).find((i) => i.stageId === target.id) : undefined
    const prepared = isSurvey(target) ? prepareInvite(target, candidate, prev, appOrigin(c), repo.now()) : null
    const result = moveCandidate(event, candidate, toStageId, c.get('user').id, repo.now(), prepared?.vars)
    if (!result.ok) return fail(c, 400, result.error)
    // Stage change and its emails are persisted atomically, and only if nobody moved the candidate since we read it.
    const queued = await repo.commitMove(
      result.value.candidate,
      candidate.stageId,
      result.value.emails.map((e) => ({ ...e, eventId: event.id, candidateId: candidate.id })),
    )
    if (!queued) return fail(c, 409, STALE)
    // Saved only after the move committed, so a lost race never replaces the link someone already has.
    if (prepared) {
      await repo.saveInvite(prepared.invite)
      await cancelStaleLinkMails(repo, candidate.id, prev?.token)
    }
    // Nothing is sent here: emails wait as pending until an operator confirms them in the review area (/api/outbox).
    return ok(c, { candidate: result.value.candidate, emails: queued })
  })
  .post('/:id/availability/resend', async (c) => {
    const { event, candidate } = await candidateFor(c, c.req.param('id'), 'operate')
    const stage = event.stages.find((s) => s.id === candidate.stageId)
    if (!isSurvey(stage)) return fail(c, 400, '人選目前不在時間調查階段')
    const repo = c.get('repo')
    const prev = (await repo.invitesForCandidate(candidate.id)).find((i) => i.stageId === stage.id)
    const { invite, vars } = prepareInvite(stage, candidate, prev, appOrigin(c), repo.now())
    await repo.saveInvite(invite)
    await cancelStaleLinkMails(repo, candidate.id, prev?.token)
    const all = { ...templateVars(event, candidate, stage.id, stage.id), ...vars }
    // Like transition emails, it waits in 待寄信件 for an operator to review and send.
    const email = await repo.insertEmail({
      eventId: event.id,
      candidateId: candidate.id,
      to: candidate.email.replace(/[\r\n]+/g, ' '),
      subject: renderTemplate(RESEND_MAIL.subject, all).replace(/[\r\n]+/g, ' '),
      body: renderTemplate(RESEND_MAIL.body, all),
    })
    return ok(c, { email, expiresAt: invite.expiresAt, link: vars.availabilityLink })
  })
  .put('/:id/scores', async (c) => {
    const input = await body(c, scoreSchema)
    const { event, candidate } = await candidateFor(c, c.req.param('id'), 'score')
    const stage = event.stages.find((s) => s.id === input.stageId)
    if (!stage) return fail(c, 400, '找不到此階段')
    const reached = candidate.history.some((h) => h.to === stage.id)
    if (!reached) return fail(c, 400, '人選尚未進入此階段')
    const values = validateScore(stage, input.values)
    if (!values.ok) return fail(c, 400, values.error)
    const score = await c.get('repo').upsertScore({
      candidateId: candidate.id, stageId: stage.id, userId: c.get('user').id, values: values.value, comment: input.comment,
    })
    return ok(c, score)
  })

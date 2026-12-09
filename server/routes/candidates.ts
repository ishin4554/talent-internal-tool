import { canOperate } from '../../shared/permissions.ts'
import { validateScore } from '../../shared/scoring.ts'
import { allowedTargets, moveCandidate } from '../../shared/workflow.ts'
import { candidateFor } from '../access.ts'
import { deliver } from '../delivery.ts'
import { body, fail, ok, router } from '../http.ts'
import { moveSchema, scoreSchema } from '../schemas.ts'

export const candidateRoutes = router()
  .get('/:id', (c) => {
    const { event, candidate } = candidateFor(c, c.req.param('id'), 'view')
    const repo = c.get('repo')
    const userNames = Object.fromEntries(repo.listUsers().map((u) => [u.id, u.name]))
    const scores = repo.scoresForCandidate(candidate.id).map((s) => ({ ...s, userName: userNames[s.userId] ?? '已刪除使用者' }))
    const history = candidate.history.map((h) => ({ ...h, byName: h.byUserId ? (userNames[h.byUserId] ?? '已刪除使用者') : null }))
    return ok(c, {
      candidate: { ...candidate, history },
      scores,
      emails: canOperate(c.get('user'), event.id, repo.permissionsForUser(c.get('user').id)) ? repo.outboxForCandidate(candidate.id) : [],
      allowedTargets: allowedTargets(event, candidate.stageId).map((s) => s.id),
    })
  })
  .post('/:id/move', async (c) => {
    // Parse the body before loading state: everything after this await is synchronous (node:sqlite),
    // so no other request can interleave between the stage check and the save.
    const { toStageId, expectedStageId } = await body(c, moveSchema)
    const { event, candidate } = candidateFor(c, c.req.param('id'), 'operate')
    if (expectedStageId && expectedStageId !== candidate.stageId) return fail(c, 409, '人選狀態已被其他人更新，請重新整理')
    const repo = c.get('repo')
    const result = moveCandidate(event, candidate, toStageId, c.get('user').id, repo.now())
    if (!result.ok) return fail(c, 400, result.error)
    // Stage change and its emails are persisted atomically.
    const queued = repo.tx(() => {
      repo.saveCandidate(result.value.candidate)
      return result.value.emails.map((e) => repo.insertEmail({ ...e, eventId: event.id, candidateId: candidate.id }))
    })
    // Delivery happens after commit: a mail failure never rolls back the stage change, it is recorded instead.
    const emails = await deliver(c.get('mailer'), queued, repo.saveEmail)
    return ok(c, { candidate: result.value.candidate, emails })
  })
  .put('/:id/scores', async (c) => {
    const input = await body(c, scoreSchema)
    const { event, candidate } = candidateFor(c, c.req.param('id'), 'score')
    const stage = event.stages.find((s) => s.id === input.stageId)
    if (!stage) return fail(c, 400, '找不到此階段')
    const reached = candidate.history.some((h) => h.to === stage.id)
    if (!reached) return fail(c, 400, '人選尚未進入此階段')
    const values = validateScore(stage, input.values)
    if (!values.ok) return fail(c, 400, values.error)
    const score = c.get('repo').upsertScore({
      candidateId: candidate.id, stageId: stage.id, userId: c.get('user').id, values: values.value, comment: input.comment,
    })
    return ok(c, score)
  })

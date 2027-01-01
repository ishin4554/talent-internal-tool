import { canOperate } from '../../shared/permissions.ts'
import { validateScore } from '../../shared/scoring.ts'
import { allowedTargets, moveCandidate } from '../../shared/workflow.ts'
import { candidateFor } from '../access.ts'
import { moveContext } from '../interviews.ts'
import { body, fail, ok, router } from '../http.ts'
import { moveSchema, scoreSchema } from '../schemas.ts'

const STALE = '人選狀態已被其他人更新，請重新整理'

export const candidateRoutes = router()
  .get('/:id', async (c) => {
    const { event, candidate } = await candidateFor(c, c.req.param('id'), 'view')
    const repo = c.get('repo')
    const [users, rawScores, perms] = await Promise.all([
      repo.listUsers(), repo.scoresForCandidate(candidate.id), repo.permissionsForUser(c.get('user').id),
    ])
    const operator = canOperate(c.get('user'), event.id, perms)
    const userNames = Object.fromEntries(users.map((u) => [u.id, u.name]))
    const scores = rawScores.map((s) => ({ ...s, userName: userNames[s.userId] ?? '已刪除使用者' }))
    const history = candidate.history.map((h) => ({ ...h, byName: h.byUserId ? (userNames[h.byUserId] ?? '已刪除使用者') : null }))
    return ok(c, {
      candidate: { ...candidate, history },
      scores,
      emails: operator ? await repo.outboxForCandidate(candidate.id) : [],
      allowedTargets: allowedTargets(event, candidate.stageId).map((s) => s.id),
    })
  })
  .post('/:id/move', async (c) => {
    const { toStageId, expectedStageId } = await body(c, moveSchema)
    const { event, candidate } = await candidateFor(c, c.req.param('id'), 'operate')
    if (expectedStageId && expectedStageId !== candidate.stageId) return fail(c, 409, STALE)
    const repo = c.get('repo')
    const result = moveCandidate(event, candidate, toStageId, c.get('user').id, repo.now(), await moveContext(repo, event, candidate))
    if (!result.ok) return fail(c, 400, result.error)
    // Stage change and its emails are persisted atomically, and only if nobody moved the candidate since we read it.
    const queued = await repo.commitMove(
      result.value.candidate,
      candidate.stageId,
      result.value.emails.map((e) => ({ ...e, eventId: event.id, candidateId: candidate.id })),
    )
    if (!queued) return fail(c, 409, STALE)
    // Nothing is sent here: emails wait as pending until an operator confirms them in the review area (/api/outbox).
    return ok(c, { candidate: result.value.candidate, emails: queued })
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

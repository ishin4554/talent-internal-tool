import { validateEventConfig } from '../../shared/eventConfig.ts'
import { roleFor } from '../../shared/permissions.ts'
import { summarizeScores } from '../../shared/scoring.ts'
import { eventFor, redactFor, requireAdmin } from '../access.ts'
import { body, fail, ok, router } from '../http.ts'
import { eventSchema } from '../schemas.ts'

export const eventRoutes = router()
  .get('/', (c) => {
    const user = c.get('user')
    const repo = c.get('repo')
    const perms = repo.permissionsForUser(user.id)
    const visible = repo
      .listEvents()
      .map((e) => {
        const role = roleFor(user, e.id, perms)
        return { ...redactFor(e, role), role, candidateCount: repo.listCandidates(e.id).length }
      })
      .filter((e) => e.role !== null)
    return ok(c, visible)
  })
  .post('/', async (c) => {
    requireAdmin(c)
    const input = await body(c, eventSchema)
    const errors = validateEventConfig(input)
    if (errors.length > 0) return fail(c, 400, errors[0], errors)
    return ok(c, c.get('repo').createEvent(input), 201)
  })
  .get('/:id', (c) => {
    const event = eventFor(c, c.req.param('id'), 'view')
    const role = roleFor(c.get('user'), event.id, c.get('repo').permissionsForUser(c.get('user').id))
    return ok(c, { ...redactFor(event, role), role })
  })
  .put('/:id', async (c) => {
    const current = eventFor(c, c.req.param('id'), 'operate')
    const input = await body(c, eventSchema)
    const errors = validateEventConfig(input)
    if (errors.length > 0) return fail(c, 400, errors[0], errors)
    const repo = c.get('repo')
    const stageIds = new Set(input.stages.map((s) => s.id))
    if (repo.listCandidates(current.id).some((cand) => !stageIds.has(cand.stageId))) {
      return fail(c, 400, '仍有人選位於要刪除的狀態，請先移走人選')
    }
    return ok(c, repo.saveEvent({ ...input, id: current.id, createdAt: current.createdAt }))
  })
  .get('/:id/candidates', (c) => {
    const event = eventFor(c, c.req.param('id'), 'view')
    const repo = c.get('repo')
    const scores = repo.scoresForEvent(event.id)
    const userId = c.get('user').id
    const list = repo.listCandidates(event.id).map((cand) => {
      const stage = event.stages.find((s) => s.id === cand.stageId)
      const mine = scores.filter((s) => s.candidateId === cand.id)
      const summary = stage ? summarizeScores(stage, mine) : null
      const scoredByMe = mine.some((s) => s.stageId === cand.stageId && s.userId === userId)
      return { ...cand, summary, scoredByMe }
    })
    return ok(c, list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  })
  .get('/:id/outbox', (c) => {
    const event = eventFor(c, c.req.param('id'), 'operate')
    return ok(c, c.get('repo').outboxForEvent(event.id))
  })

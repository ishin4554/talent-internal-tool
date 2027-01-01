import { summarizeAvailability } from '../../shared/availability.ts'
import { validateEventConfig } from '../../shared/eventConfig.ts'
import { roleFor } from '../../shared/permissions.ts'
import { summarizeScores } from '../../shared/scoring.ts'
import { eventFor, redactFor, requireAdmin } from '../access.ts'
import { body, fail, ok, router } from '../http.ts'
import { duplicateEvent } from '../duplicate.ts'
import { duplicateSchema, eventSchema } from '../schemas.ts'

export const eventRoutes = router()
  .get('/', async (c) => {
    const user = c.get('user')
    const repo = c.get('repo')
    const [perms, events] = await Promise.all([repo.permissionsForUser(user.id), repo.listEvents()])
    const visible = await Promise.all(
      events
        .map((e) => ({ e, role: roleFor(user, e.id, perms) }))
        .filter(({ role }) => role !== null)
        .map(async ({ e, role }) => ({ ...redactFor(e, role), role, candidateCount: await repo.countCandidates(e.id) })),
    )
    return ok(c, visible)
  })
  .post('/', async (c) => {
    requireAdmin(c)
    const input = await body(c, eventSchema)
    const errors = validateEventConfig(input)
    if (errors.length > 0) return fail(c, 400, errors[0], errors)
    return ok(c, await c.get('repo').createEvent(input), 201)
  })
  .get('/:id', async (c) => {
    const event = await eventFor(c, c.req.param('id'), 'view')
    const role = roleFor(c.get('user'), event.id, await c.get('repo').permissionsForUser(c.get('user').id))
    return ok(c, { ...redactFor(event, role), role })
  })
  .put('/:id', async (c) => {
    const current = await eventFor(c, c.req.param('id'), 'operate')
    const input = await body(c, eventSchema)
    const errors = validateEventConfig(input)
    if (errors.length > 0) return fail(c, 400, errors[0], errors)
    const repo = c.get('repo')
    const stageIds = new Set(input.stages.map((s) => s.id))
    if ((await repo.listCandidates(current.id)).some((cand) => !stageIds.has(cand.stageId))) {
      return fail(c, 400, '仍有人選位於要刪除的狀態，請先移走人選')
    }
    return ok(c, await repo.saveEvent({ ...input, id: current.id, createdAt: current.createdAt }))
  })
  .post('/:id/duplicate', async (c) => {
    // Admin-only, like creating events and granting roles (MIN-57 decision).
    requireAdmin(c)
    const source = await eventFor(c, c.req.param('id'), 'operate')
    const { copyMembers } = await body(c, duplicateSchema)
    return ok(c, await duplicateEvent(c.get('repo'), source, { copyMembers }), 201)
  })
  .get('/:id/candidates', async (c) => {
    const event = await eventFor(c, c.req.param('id'), 'view')
    const repo = c.get('repo')
    const [scores, candidates] = await Promise.all([repo.scoresForEvent(event.id), repo.listCandidates(event.id)])
    const userId = c.get('user').id
    const list = candidates.map((cand) => {
      const stage = event.stages.find((s) => s.id === cand.stageId)
      const mine = scores.filter((s) => s.candidateId === cand.id)
      const summary = stage ? summarizeScores(stage, mine) : null
      const scoredByMe = mine.some((s) => s.stageId === cand.stageId && s.userId === userId)
      return { ...cand, summary, scoredByMe }
    })
    return ok(c, list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  })
  .get('/:id/availability', async (c) => {
    // Interview scheduling is operator work; scorers see a candidate's answer in the detail panel.
    const event = await eventFor(c, c.req.param('id'), 'operate')
    const repo = c.get('repo')
    const [candidates, invites] = await Promise.all([repo.listCandidates(event.id), repo.invitesForEvent(event.id)])
    const people = [...candidates].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    return ok(
      c,
      event.stages
        .filter((s) => s.availability)
        .map((s) => ({ stageId: s.id, name: s.name, survey: s.availability, summary: summarizeAvailability(s, people, invites, repo.now()) })),
    )
  })
  .get('/:id/outbox', async (c) => {
    const event = await eventFor(c, c.req.param('id'), 'operate')
    return ok(c, await c.get('repo').outboxForEvent(event.id))
  })

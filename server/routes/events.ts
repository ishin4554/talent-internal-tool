import { summarizeAvailability } from '../../shared/availability.ts'
import { validateEventConfig } from '../../shared/eventConfig.ts'
import { roleFor } from '../../shared/permissions.ts'
import { canSeeCandidate } from '../../shared/roles.ts'
import { summarizeScores } from '../../shared/scoring.ts'
import { eventAccess, eventFor, redactFor, requireAdmin } from '../access.ts'
import { checkRoleRemoval, grantInterviewers, prepareRoles } from '../roleConfig.ts'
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
    const repo = c.get('repo')
    const input = await prepareRoles(repo, await body(c, eventSchema))
    const errors = validateEventConfig(input)
    if (errors.length > 0) return fail(c, 400, errors[0], errors)
    const event = await repo.createEvent(input)
    await grantInterviewers(repo, event)
    return ok(c, event, 201)
  })
  .get('/:id', async (c) => {
    const event = await eventFor(c, c.req.param('id'), 'view')
    const role = roleFor(c.get('user'), event.id, await c.get('repo').permissionsForUser(c.get('user').id))
    return ok(c, { ...redactFor(event, role), role })
  })
  .put('/:id', async (c) => {
    const current = await eventFor(c, c.req.param('id'), 'operate')
    const repo = c.get('repo')
    const raw = await body(c, eventSchema)
    const candidates = await repo.listCandidates(current.id)
    const input = await prepareRoles(repo, raw, candidates, current.id)
    await checkRoleRemoval(repo, current, input, c.get('user').isAdmin)
    const errors = validateEventConfig(input)
    if (errors.length > 0) return fail(c, 400, errors[0], errors)
    const stageIds = new Set(input.stages.map((s) => s.id))
    if (candidates.some((cand) => !stageIds.has(cand.stageId))) {
      return fail(c, 400, '仍有人選位於要刪除的狀態，請先移走人選')
    }
    const saved = await repo.saveEvent({ ...input, id: current.id, createdAt: current.createdAt })
    // Operators may appoint interviewers; that grants at most scorer, never more (MIN-95).
    await grantInterviewers(repo, saved, current)
    return ok(c, saved)
  })
  .post('/:id/duplicate', async (c) => {
    // Admin-only, like creating events and granting roles (MIN-57 decision).
    requireAdmin(c)
    const source = await eventFor(c, c.req.param('id'), 'operate')
    const { copyMembers } = await body(c, duplicateSchema)
    return ok(c, await duplicateEvent(c.get('repo'), source, { copyMembers }), 201)
  })
  .get('/:id/staff', async (c) => {
    // Who an operator can appoint as interviewer: every user, with only what is needed to pick them.
    const event = await eventFor(c, c.req.param('id'), 'operate')
    const repo = c.get('repo')
    const [users, perms] = await Promise.all([repo.listUsers(), repo.listPermissions()])
    // role = their current permission here, so the settings page can say who will be granted scorer on save.
    const revoked = new Set(await repo.revokedInterviewers(event.id))
    return ok(c, users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: roleFor(u, event.id, perms), revoked: revoked.has(u.id) })))
  })
  .get('/:id/candidates', async (c) => {
    const { event, role } = await eventAccess(c, c.req.param('id'), 'view')
    const repo = c.get('repo')
    const [scores, candidates] = await Promise.all([repo.scoresForEvent(event.id), repo.listCandidates(event.id)])
    const userId = c.get('user').id
    const list = candidates.filter((cand) => canSeeCandidate(event, role, userId, cand)).map((cand) => {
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
    const people = [...(await repo.listCandidates(event.id))].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    return ok(
      c,
      event.formFields
        .filter((f) => f.type === 'availability' && f.availability)
        .map((f) => ({ key: f.key, label: f.label, survey: f.availability, summary: summarizeAvailability(f, people) })),
    )
  })
  .get('/:id/outbox', async (c) => {
    const event = await eventFor(c, c.req.param('id'), 'operate')
    return ok(c, await c.get('repo').outboxForEvent(event.id))
  })

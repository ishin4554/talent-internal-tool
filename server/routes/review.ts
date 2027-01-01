import { canSeeCandidate } from '../../shared/roles.ts'
import { type ReviewOverview, reviewGroups } from '../../shared/review.ts'
import { eventAccess } from '../access.ts'
import { ok, router } from '../http.ts'

/** Scorer review page (MIN-98), mounted under /api/events: applicants of the roles the user interviews. */
export const reviewRoutes = router().get('/:id/review', async (c) => {
  const { event, role } = await eventAccess(c, c.req.param('id'), 'view')
  const repo = c.get('repo')
  const userId = c.get('user').id
  const [candidates, scores, users, perms] = await Promise.all([
    repo.listCandidates(event.id), repo.scoresForEvent(event.id), repo.listUsers(), repo.listPermissions(),
  ])
  // Belt and braces: reviewGroups already scopes by role, but never hand out anyone the user may not open.
  const visible = candidates.filter((cand) => canSeeCandidate(event, role, userId, cand))
  const fallbackInterviewers = perms.filter((p) => p.eventId === event.id && p.role === 'scorer').map((p) => p.userId)
  const names = new Map(users.map((u) => [u.id, u.name]))
  const overview: ReviewOverview = { groups: reviewGroups({ event, candidates: visible, scores, names, userId, fallbackInterviewers }) }
  return ok(c, overview)
})

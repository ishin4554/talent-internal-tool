import type { Context } from 'hono'
import { z } from 'zod'
import { currentSlots, inviteState, sanitizeSlots } from '../../shared/availability.ts'
import { body, type Env, fail, HttpError, ok, router } from '../http.ts'

const slotsSchema = z.object({ slots: z.array(z.string().max(20)).max(3000) })
const TOKEN = /^[\w-]{20,100}$/

/** Resolve a link to its survey; 404 for unknown links, 410 once it expired or the candidate left the stage. */
async function openInvite(c: Context<Env>, token: string) {
  const repo = c.get('repo')
  const invite = TOKEN.test(token) ? await repo.findInviteByToken(token) : null
  if (!invite) throw new HttpError(404, '這個連結無效，請確認網址是否完整')
  const [event, candidate] = await Promise.all([repo.findEvent(invite.eventId), repo.findCandidate(invite.candidateId)])
  const stage = event?.stages.find((s) => s.id === invite.stageId)
  if (!event || !candidate || !stage?.availability) throw new HttpError(404, '這個連結無效，請確認網址是否完整')
  const state = inviteState(invite, candidate, repo.now())
  if (state === 'expired') throw new HttpError(410, '這個連結已過期，需要的話請聯絡招募組重新寄送')
  if (state === 'closed') throw new HttpError(410, '這個階段的時間調查已經結束，不能再修改')
  return { invite, event, candidate, stage, survey: stage.availability }
}

/** Unauthenticated: the private link (token) is the credential, and it only ever reaches its own invite. */
export const availabilityPublicRoutes = router()
  .get('/:token', async (c) => {
    const { invite, event, candidate, stage, survey } = await openInvite(c, c.req.param('token'))
    return ok(c, {
      event: event.title,
      stage: stage.name,
      name: candidate.name,
      survey,
      // Picks the survey no longer offers would be invisible in the grid (and could never be unticked).
      slots: currentSlots(survey, invite.slots),
      submittedAt: invite.submittedAt ?? null,
      expiresAt: invite.expiresAt,
    })
  })
  .put('/:token', async (c) => {
    const token = c.req.param('token')
    const { slots } = await body(c, slotsSchema)
    const { survey } = await openInvite(c, token)
    const clean = sanitizeSlots(survey, slots)
    if (!clean.ok) return fail(c, 400, clean.error)
    const repo = c.get('repo')
    const saved = await repo.updateInviteSlots(token, clean.value, repo.now())
    // The link was replaced (resent) between reading and writing.
    if (!saved) return fail(c, 404, '這個連結已經換新，請改用最新收到的連結')
    return ok(c, { slots: saved.slots, submittedAt: saved.submittedAt })
  })

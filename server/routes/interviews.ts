import { sanitizeSlots } from '../../shared/availability.ts'
import { isSlotOf } from '../../shared/interviewSchedule.ts'
import { findRole, scheduleField } from '../../shared/roles.ts'
import type { RecruitEvent } from '../../shared/types.ts'
import { eventAccess } from '../access.ts'
import { body, HttpError, ok, router } from '../http.ts'
import { interviewOverview } from '../interviews.ts'
import { assignRoleSchema, mySlotsSchema, scheduleTimeSchema } from '../schemas.ts'

function roleOf(event: RecruitEvent, roleId: string) {
  const role = findRole(event, roleId)
  if (!role) throw new HttpError(404, '找不到角色')
  return role
}

function fieldOf(event: RecruitEvent) {
  const field = scheduleField(event)
  if (!field?.availability) throw new HttpError(400, '還沒有設定排面試時間用的「可面試時段」題')
  return field
}

function checkSlot(event: RecruitEvent, time: string | null) {
  if (time !== null && !isSlotOf(fieldOf(event), time)) throw new HttpError(400, '這個時段不在可面試時段的範圍內')
}

/** Role interview scheduling (MIN-95), mounted under /api/events. */
export const interviewRoutes = router()
  .get('/:id/interviews', async (c) => {
    const { event, role } = await eventAccess(c, c.req.param('id'), 'view')
    return ok(c, await interviewOverview(c.get('repo'), event, role, c.get('user').id))
  })
  .post('/:id/assign-role', async (c) => {
    // Applicants from before the event had roles (未指定) get one here; also used to correct a role.
    const { candidateIds, roleId } = await body(c, assignRoleSchema)
    const { event } = await eventAccess(c, c.req.param('id'), 'operate')
    if (roleId !== null) roleOf(event, roleId)
    const updated = await c.get('repo').setCandidateRoles(event.id, candidateIds, roleId)
    return ok(c, { updated: updated.length })
  })
  .put('/:id/roles/:roleId/my-slots', async (c) => {
    const { slots } = await body(c, mySlotsSchema)
    const { event } = await eventAccess(c, c.req.param('id'), 'score')
    const role = roleOf(event, c.req.param('roleId'))
    const userId = c.get('user').id
    // Only the role's own interviewers fill its times; an operator must appoint themselves first.
    if (!role.interviewerIds.includes(userId)) throw new HttpError(403, '你不是這個角色的面試官')
    const clean = sanitizeSlots(fieldOf(event).availability!, slots)
    if (!clean.ok) throw new HttpError(400, clean.error)
    return ok(c, await c.get('repo').saveInterviewerSlots({ eventId: event.id, roleId: role.id, userId, slots: clean.value }))
  })
  .put('/:id/roles/:roleId/schedule', async (c) => {
    const { time } = await body(c, scheduleTimeSchema)
    const { event } = await eventAccess(c, c.req.param('id'), 'operate')
    const role = roleOf(event, c.req.param('roleId'))
    checkSlot(event, time)
    return ok(c, await c.get('repo').updateSchedule(event.id, role.id, (cur) => ({ time, individual: cur?.individual ?? {} })))
  })
  .put('/:id/roles/:roleId/individual/:candidateId', async (c) => {
    const { time } = await body(c, scheduleTimeSchema)
    const { event } = await eventAccess(c, c.req.param('id'), 'operate')
    const role = roleOf(event, c.req.param('roleId'))
    const repo = c.get('repo')
    const cand = await repo.findCandidate(c.req.param('candidateId'))
    if (!cand || cand.eventId !== event.id || cand.roleId !== role.id) throw new HttpError(404, '找不到這個角色的人選')
    checkSlot(event, time)
    return ok(
      c,
      await repo.updateSchedule(event.id, role.id, (cur) => {
        const { [cand.id]: _old, ...rest } = cur?.individual ?? {}
        return { time: cur?.time ?? null, individual: time === null ? rest : { ...rest, [cand.id]: time } }
      }),
    )
  })

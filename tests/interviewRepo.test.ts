import { describe, expect, it } from 'vitest'
import type { Repo } from '../server/repo.ts'
import type { EmailGroup } from '../shared/types.ts'
import { makeEvent } from './fixtures.ts'
import { makeRepo, STORE } from './store.ts'

const { id: _id, createdAt: _c, ...eventInput } = makeEvent()
let clock = Date.parse('2027-01-05T00:00:00Z')
const tick = () => new Date((clock += 1000)).toISOString()

async function candidate(repo: Repo, eventId: string, id: string) {
  return repo.insertCandidate({
    id, eventId, stageId: 's-applied', name: id, email: `${id}@x.com`, roleId: 'r1',
    answers: {}, history: [{ from: null, to: 's-applied', byUserId: null, at: tick() }], createdAt: tick(),
  })
}

const group = (candidateId: string, name: string, key = 'k1'): EmailGroup => ({
  key, candidateIds: [candidateId], candidateNames: [name],
  template: { subject: 'S', body: '候選人：{{candidates}}' }, vars: {}, rendered: { subject: 'S', body: `候選人：${name}` },
})

describe(`interview repo (${STORE})`, () => {
  it('keeps one slot list per interviewer and role, replaced on save', async () => {
    const repo = makeRepo(tick)
    const event = await repo.createEvent(eventInput)
    await repo.saveInterviewerSlots({ eventId: event.id, roleId: 'r1', userId: 'u1', slots: ['a'] })
    await repo.saveInterviewerSlots({ eventId: event.id, roleId: 'r1', userId: 'u2', slots: ['b'] })
    await repo.saveInterviewerSlots({ eventId: event.id, roleId: 'r1', userId: 'u1', slots: ['c', 'd'] })
    await repo.saveInterviewerSlots({ eventId: event.id, roleId: 'r2', userId: 'u1', slots: ['e'] })
    const other = await repo.createEvent(eventInput)
    await repo.saveInterviewerSlots({ eventId: other.id, roleId: 'r1', userId: 'u1', slots: ['x'] })
    const list = (await repo.interviewerSlotsForEvent(event.id)).map(({ roleId, userId, slots }) => ({ roleId, userId, slots }))
    expect(list.sort((a, b) => `${a.roleId}${a.userId}`.localeCompare(`${b.roleId}${b.userId}`))).toEqual([
      { roleId: 'r1', userId: 'u1', slots: ['c', 'd'] },
      { roleId: 'r1', userId: 'u2', slots: ['b'] },
      { roleId: 'r2', userId: 'u1', slots: ['e'] },
    ])
  })

  it('updates a role schedule from its current value', async () => {
    const repo = makeRepo(tick)
    const event = await repo.createEvent(eventInput)
    expect(await repo.schedulesForEvent(event.id)).toEqual([])
    await repo.updateSchedule(event.id, 'r1', () => ({ time: 't1' }))
    const saved = await repo.updateSchedule(event.id, 'r1', (cur) => ({ time: cur?.time === 't1' ? 't2' : null }))
    expect(saved).toEqual({ eventId: event.id, roleId: 'r1', time: 't2', updatedAt: expect.any(String) })
    expect(await repo.schedulesForEvent(event.id)).toEqual([saved])
  })

  it('ignores individual times stored by an older version', async () => {
    const repo = makeRepo(tick)
    const event = await repo.createEvent(eventInput)
    await repo.updateSchedule(event.id, 'r1', () => ({ time: 't1', individual: { c1: 't9' } }) as never)
    const [read] = await repo.schedulesForEvent(event.id)
    expect(read).toEqual({ eventId: event.id, roleId: 'r1', time: 't1', updatedAt: expect.any(String) })
    const next = await repo.updateSchedule(event.id, 'r1', (cur) => {
      expect(cur).not.toHaveProperty('individual')
      return { time: null }
    })
    expect(next).not.toHaveProperty('individual')
  })

  it('remembers revoked interviewers per event until cleared', async () => {
    const repo = makeRepo(tick)
    const event = await repo.createEvent(eventInput)
    const other = await repo.createEvent(eventInput)
    const u1 = (await repo.createUser({ email: 'u1@x.org', name: 'U1' })).id
    const u2 = (await repo.createUser({ email: 'u2@x.org', name: 'U2' })).id
    await repo.setPermission(u1, event.id, 'operator')
    await repo.revokeEventAccess(u1, event.id)
    await repo.revokeEventAccess(u1, event.id)
    await repo.revokeEventAccess(u2, other.id)
    expect(await repo.revokedInterviewers(event.id)).toEqual([u1])
    expect(await repo.permissionsForUser(u1)).toEqual([])
    await repo.saveEvent({ ...event, headcount: 9 })
    expect(await repo.revokedInterviewers(event.id)).toEqual([u1])
    expect(await repo.grantScorerUnlessRevoked(u1, event.id)).toBe(false)
    expect(await repo.grantScorerUnlessRevoked(u2, event.id)).toBe(true)
    expect(await repo.grantScorerUnlessRevoked(u2, event.id)).toBe(false)
    await repo.grantEventAccess(u1, event.id, 'scorer')
    expect(await repo.revokedInterviewers(event.id)).toEqual([])
    expect((await repo.permissionsForUser(u1)).map((p) => p.role)).toEqual(['scorer'])
  })

  it('assigns a role to several candidates of the event; a later move keeps it', async () => {
    const repo = makeRepo(tick)
    const event = await repo.createEvent(eventInput)
    const other = await repo.createEvent(eventInput)
    const a = await candidate(repo, event.id, 'ra')
    await candidate(repo, event.id, 'rb')
    const x = await candidate(repo, other.id, 'rx')
    const changed = await repo.setCandidateRoles(event.id, ['ra', 'rb', 'rx', 'nope'], 'r9')
    expect(changed.map((c) => c.id).sort()).toEqual(['ra', 'rb'])
    expect((await repo.findCandidate('rx'))?.roleId).toBe(x.roleId)
    // A mover that read the candidate before the assignment must not undo it.
    await repo.commitMove({ ...a, stageId: 's-interview' }, 's-applied', [])
    expect(await repo.findCandidate('ra')).toMatchObject({ stageId: 's-interview', roleId: 'r9' })
  })

  it('commitMove merges interviewer emails of one group into the pending email per recipient', async () => {
    const repo = makeRepo(tick)
    const event = await repo.createEvent(eventInput)
    const a = await candidate(repo, event.id, 'ca')
    const b = await candidate(repo, event.id, 'cb')
    const mail = (c: string, name: string, to: string, key?: string) => ({ eventId: event.id, candidateId: c, to, subject: 'S', body: `候選人：${name}`, group: group(c, name, key) })
    await repo.commitMove({ ...a, stageId: 's-interview' }, 's-applied', [
      { eventId: event.id, candidateId: a.id, to: 'ca@x.com', subject: 'hi', body: 'x' },
      mail(a.id, 'ca', 'i1@m.org'),
    ])
    const queued = await repo.commitMove({ ...b, stageId: 's-interview' }, 's-applied', [mail(b.id, 'cb', 'i1@m.org'), mail(b.id, 'cb', 'i2@m.org'), mail(b.id, 'cb', 'i1@m.org', 'k2')])
    expect(queued?.map((m) => m.body)).toEqual(['候選人：ca、cb', '候選人：cb', '候選人：cb'])
    const outbox = await repo.outboxForEvent(event.id)
    expect(outbox).toHaveLength(4)
    expect(outbox.filter((m) => m.to === 'i1@m.org').map((m) => m.body).sort()).toEqual(['候選人：ca、cb', '候選人：cb'])
  })
})

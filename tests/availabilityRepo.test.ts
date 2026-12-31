import { describe, expect, it } from 'vitest'
import type { AvailabilityInvite } from '../shared/availability.ts'
import { makeRepo, STORE } from './store.ts'

const invite = (over: Partial<AvailabilityInvite> = {}): AvailabilityInvite => ({
  candidateId: 'c1', eventId: 'e1', stageId: 's-time', token: 'tok-1', slots: [],
  createdAt: '2027-01-10T00:00:00.000Z', expiresAt: '2027-01-17T00:00:00.000Z', ...over,
})

describe(`availability invites (${STORE})`, () => {
  it('saves one invite per candidate and stage; a new token replaces the old one', async () => {
    const repo = makeRepo()
    await repo.saveInvite(invite())
    await repo.saveInvite(invite({ stageId: 's-other', token: 'tok-other' }))
    expect(await repo.findInviteByToken('tok-1')).toEqual(invite())
    await repo.saveInvite(invite({ token: 'tok-2', slots: ['2027-01-18T19:00'] }))
    expect(await repo.findInviteByToken('tok-1')).toBeNull()
    expect((await repo.findInviteByToken('tok-2'))?.slots).toEqual(['2027-01-18T19:00'])
    expect((await repo.invitesForCandidate('c1')).map((i) => i.token).sort()).toEqual(['tok-2', 'tok-other'])
  })

  it('lists invites per event', async () => {
    const repo = makeRepo()
    await repo.saveInvite(invite())
    await repo.saveInvite(invite({ candidateId: 'c2', token: 'tok-c2' }))
    await repo.saveInvite(invite({ candidateId: 'c3', eventId: 'e2', token: 'tok-c3' }))
    expect((await repo.invitesForEvent('e1')).map((i) => i.candidateId).sort()).toEqual(['c1', 'c2'])
  })

  it('updates slots only through the current token', async () => {
    const repo = makeRepo()
    await repo.saveInvite(invite())
    const saved = await repo.updateInviteSlots('tok-1', ['2027-01-18T19:00'], '2027-01-11T00:00:00.000Z')
    expect(saved).toEqual(invite({ slots: ['2027-01-18T19:00'], submittedAt: '2027-01-11T00:00:00.000Z' }))
    await repo.saveInvite(invite({ token: 'tok-new', slots: saved!.slots, submittedAt: saved!.submittedAt }))
    expect(await repo.updateInviteSlots('tok-1', [], '2027-01-12T00:00:00.000Z')).toBeNull()
    expect((await repo.findInviteByToken('tok-new'))?.slots).toEqual(['2027-01-18T19:00'])
  })

  it('treats unknown or malformed tokens as not found', async () => {
    const repo = makeRepo()
    expect(await repo.findInviteByToken('nope')).toBeNull()
    expect(await repo.findInviteByToken('a/b')).toBeNull()
    expect(await repo.updateInviteSlots('nope', [], '2027-01-12T00:00:00.000Z')).toBeNull()
  })
})

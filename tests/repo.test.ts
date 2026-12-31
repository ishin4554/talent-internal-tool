import { describe, expect, it } from 'vitest'
import { EmailTakenError, type Repo } from '../server/repo.ts'
import { makeEvent } from './fixtures.ts'
import { makeRepo, STORE } from './store.ts'

const { id: _id, createdAt: _c, ...eventInput } = makeEvent()
let clock = Date.parse('2026-12-10T00:00:00Z')
const tick = () => new Date((clock += 1000)).toISOString()

async function withCandidate(repo: Repo) {
  const event = await repo.createEvent(eventInput)
  const candidate = await repo.insertCandidate({
    id: crypto.randomUUID(), eventId: event.id, stageId: 's-applied', name: '王小明', email: 'ming@x.com',
    answers: { name: '王小明' }, history: [{ from: null, to: 's-applied', byUserId: null, at: tick() }], createdAt: tick(),
  })
  return { event, candidate }
}

describe(`repo contract (${STORE})`, () => {
  it('users: email is unique and case-insensitive; lookups by id and email', async () => {
    const repo = makeRepo(tick)
    const u = await repo.createUser({ email: 'Mixed@Case.org', name: 'M' })
    expect(u.email).toBe('mixed@case.org')
    await expect(repo.createUser({ email: 'MIXED@case.org', name: 'dup' })).rejects.toBeInstanceOf(EmailTakenError)
    expect((await repo.findUserByEmail('mixed@CASE.org'))?.id).toBe(u.id)
    expect((await repo.findUser(u.id))?.email).toBe('mixed@case.org')
    expect(await repo.findUser('nope')).toBeNull()
  })

  it('users: listed admins first then by email; update keeps email', async () => {
    const repo = makeRepo(tick)
    await repo.createUser({ email: 'b@x.org', name: 'B' })
    const a = await repo.createUser({ email: 'a@x.org', name: 'A' })
    await repo.createUser({ email: 'z@x.org', name: 'Z', isAdmin: true })
    expect((await repo.listUsers()).map((u) => u.email)).toEqual(['z@x.org', 'a@x.org', 'b@x.org'])
    expect(await repo.updateUser(a.id, { isAdmin: true, name: 'A2' })).toEqual({ ...a, isAdmin: true, name: 'A2' })
    expect(await repo.updateUser('nope', { name: 'x' })).toBeNull()
  })

  it('deleting a user removes their sessions and permissions', async () => {
    const repo = makeRepo(tick)
    const u = await repo.createUser({ email: 'u@x.org', name: 'U' })
    const keep = await repo.createUser({ email: 'k@x.org', name: 'K' })
    const event = await repo.createEvent(eventInput)
    const token = await repo.createSession(u.id)
    await repo.setPermission(u.id, event.id, 'operator')
    await repo.setPermission(keep.id, event.id, 'scorer')
    await repo.deleteUser(u.id)
    expect(await repo.findUser(u.id)).toBeNull()
    expect(await repo.findUserByEmail('u@x.org')).toBeNull()
    expect(await repo.userForSession(token)).toBeNull()
    expect(await repo.listPermissions()).toEqual([{ userId: keep.id, eventId: event.id, role: 'scorer' }])
    // the email can be re-invited afterwards
    await expect(repo.createUser({ email: 'u@x.org', name: 'U again' })).resolves.toMatchObject({ email: 'u@x.org' })
  })

  it('sessions expire after 14 days', async () => {
    let t = Date.parse('2026-12-01T00:00:00Z')
    const repo = makeRepo(() => new Date(t).toISOString())
    const u = await repo.createUser({ email: 'u@x.org', name: 'U' })
    const token = await repo.createSession(u.id)
    expect((await repo.userForSession(token))?.id).toBe(u.id)
    t += 15 * 24 * 3600 * 1000
    expect(await repo.userForSession(token)).toBeNull()
    await repo.deleteSession(token)
  })

  it('login codes: insert, reserve attempts, delete per email', async () => {
    const repo = makeRepo(tick)
    const code = { challengeHash: 'h1', email: 'u@x.org', codeHash: 'c', createdAt: tick(), expiresAt: tick(), attempts: 0 }
    await repo.insertLoginCode(code)
    await repo.insertLoginCode({ ...code, challengeHash: 'h2' })
    expect(await repo.reserveLoginAttempt('h1', 5)).toBe(true)
    expect(await repo.reserveLoginAttempt('h1', 5)).toBe(true)
    expect(await repo.reserveLoginAttempt('missing', 5)).toBe(false)
    expect(await repo.findLoginCode('h1')).toEqual({ ...code, attempts: 2 })
    await repo.deleteLoginCode('h1')
    expect(await repo.findLoginCode('h1')).toBeNull()
    await repo.deleteLoginCodesFor('u@x.org')
    expect(await repo.findLoginCode('h2')).toBeNull()
  })

  it('concurrent guesses can never reserve more attempts than allowed', async () => {
    const repo = makeRepo(tick)
    await repo.insertLoginCode({ challengeHash: 'h', email: 'u@x.org', codeHash: 'c', createdAt: tick(), expiresAt: tick(), attempts: 0 })
    const results = await Promise.all(Array.from({ length: 12 }, () => repo.reserveLoginAttempt('h', 5)))
    expect(results.filter(Boolean)).toHaveLength(5)
    expect((await repo.findLoginCode('h'))?.attempts).toBe(5)
  })

  it('issue slots: one per resend window, capped per hour, atomic under concurrency', async () => {
    let t = Date.parse('2026-12-10T00:00:00Z')
    const repo = makeRepo(() => new Date(t).toISOString())
    const acquire = () => repo.acquireIssueSlot('u@x.org', new Date(t).toISOString(), 60_000, 3)
    expect((await Promise.all(Array.from({ length: 8 }, acquire))).filter(Boolean)).toHaveLength(1)
    t += 30_000
    expect(await acquire()).toBe(false)
    t += 31_000
    expect(await acquire()).toBe(true)
    t += 61_000
    expect(await acquire()).toBe(true)
    t += 61_000
    expect(await acquire()).toBe(false) // 3 per hour
    t += 3600_000
    expect(await acquire()).toBe(true)
    expect(await repo.acquireIssueSlot('other@x.org', new Date(t).toISOString(), 60_000, 3)).toBe(true)
  })

  it('bootstrapAdmin runs once per database: never recreates a deleted admin or re-promotes a demoted one', async () => {
    const repo = makeRepo(tick)
    expect(await repo.bootstrapAdmin('boss@x.org')).toBe(true)
    const boss = (await repo.findUserByEmail('boss@x.org'))!
    expect(boss.isAdmin).toBe(true)
    await repo.deleteUser(boss.id)
    expect(await repo.bootstrapAdmin('boss@x.org')).toBe(false)
    expect(await repo.findUserByEmail('boss@x.org')).toBeNull()
  })

  it('bootstrapAdmin leaves an existing user as is', async () => {
    const repo = makeRepo(tick)
    await repo.createUser({ email: 'boss@x.org', name: 'Boss' })
    await repo.bootstrapAdmin('boss@x.org')
    expect((await repo.findUserByEmail('boss@x.org'))?.isAdmin).toBe(false)
  })

  it('login events: count since, purge old ones', async () => {
    let t = Date.parse('2026-12-10T00:00:00Z')
    const repo = makeRepo(() => new Date(t).toISOString())
    const iso = (ms: number) => new Date(ms).toISOString()
    const start = t
    for (let i = 0; i < 3; i += 1) {
      await repo.addLoginEvent('u@x.org', 'issue')
      t += 60_000
    }
    await repo.addLoginEvent('u@x.org', 'fail')
    await repo.addLoginEvent('other@x.org', 'issue')
    expect(await repo.countLoginEvents('u@x.org', 'issue', iso(start))).toBe(2)
    expect(await repo.countLoginEvents('u@x.org', 'issue', iso(start - 1))).toBe(3)
    await repo.purgeLoginData(iso(t), iso(start + 60_000))
    expect(await repo.countLoginEvents('u@x.org', 'issue', iso(0))).toBe(1)
  })

  it('login codes past expiry are purged', async () => {
    const repo = makeRepo(tick)
    await repo.insertLoginCode({ challengeHash: 'old', email: 'u@x.org', codeHash: 'c', createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-01T00:10:00.000Z', attempts: 0 })
    await repo.insertLoginCode({ challengeHash: 'live', email: 'u@x.org', codeHash: 'c', createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z', attempts: 0 })
    await repo.purgeLoginData('2026-06-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
    expect(await repo.findLoginCode('old')).toBeNull()
    expect(await repo.findLoginCode('live')).not.toBeNull()
  })

  it('permissions: one role per user and event, null revokes', async () => {
    const repo = makeRepo(tick)
    const u = await repo.createUser({ email: 'u@x.org', name: 'U' })
    const event = await repo.createEvent(eventInput)
    await repo.setPermission(u.id, event.id, 'scorer')
    await repo.setPermission(u.id, event.id, 'operator')
    expect(await repo.permissionsForUser(u.id)).toEqual([{ userId: u.id, eventId: event.id, role: 'operator' }])
    await repo.setPermission(u.id, event.id, null)
    expect(await repo.permissionsForUser(u.id)).toEqual([])
  })

  it('events: newest first, saved config round-trips', async () => {
    const repo = makeRepo(tick)
    const first = await repo.createEvent(eventInput)
    const second = await repo.createEvent({ ...eventInput, title: '第二場' })
    expect((await repo.listEvents()).map((e) => e.id)).toEqual([second.id, first.id])
    await repo.saveEvent({ ...first, headcount: 9 })
    expect(await repo.findEvent(first.id)).toEqual({ ...first, headcount: 9 })
  })

  it('candidates: per event list and count', async () => {
    const repo = makeRepo(tick)
    const { event, candidate } = await withCandidate(repo)
    const other = await repo.createEvent(eventInput)
    expect(await repo.listCandidates(event.id)).toEqual([candidate])
    expect(await repo.countCandidates(event.id)).toBe(1)
    expect(await repo.countCandidates(other.id)).toBe(0)
    await repo.saveCandidate({ ...candidate, name: '改名' })
    expect((await repo.findCandidate(candidate.id))?.name).toBe('改名')
  })

  it('scores: one per candidate/stage/user, upsert keeps id; listed per event', async () => {
    const repo = makeRepo(tick)
    const { event, candidate } = await withCandidate(repo)
    const base = { candidateId: candidate.id, stageId: 's-interview', userId: 'u1', values: { a: 1 }, comment: '' }
    const s1 = await repo.upsertScore(base)
    const s2 = await repo.upsertScore({ ...base, values: { a: 5 } })
    await repo.upsertScore({ ...base, userId: 'u2' })
    expect(s2.id).toBe(s1.id)
    expect((await repo.scoresForCandidate(candidate.id)).map((s) => s.values.a).sort()).toEqual([1, 5])
    expect(await repo.scoresForEvent(event.id)).toHaveLength(2)
    expect(await repo.scoresForEvent('other')).toEqual([])
  })

  it('outbox: newest first per event and per candidate; status saved', async () => {
    const repo = makeRepo(tick)
    const { event, candidate } = await withCandidate(repo)
    const mail = { eventId: event.id, candidateId: candidate.id, to: 'a@x.org', subject: 's', body: 'b' }
    const m1 = await repo.insertEmail(mail)
    const m2 = await repo.insertEmail({ ...mail, to: 'b@x.org' })
    await repo.saveEmail({ ...m1, status: 'failed', error: 'down' })
    expect((await repo.outboxForEvent(event.id)).map((m) => m.id)).toEqual([m2.id, m1.id])
    expect((await repo.outboxForCandidate(candidate.id))[1]).toMatchObject({ status: 'failed', error: 'down' })
  })

  it('commitMove saves the stage change and its emails atomically, only if the stage is unchanged', async () => {
    const repo = makeRepo(tick)
    const { event, candidate } = await withCandidate(repo)
    const moved = { ...candidate, stageId: 's-interview' }
    const mail = { eventId: event.id, candidateId: candidate.id, to: 'a@x.org', subject: 's', body: 'b' }
    const queued = await repo.commitMove(moved, 's-applied', [mail])
    expect(queued?.map((m) => m.status)).toEqual(['pending'])
    // a concurrent mover that still believes the candidate is in s-applied loses
    expect(await repo.commitMove({ ...candidate, stageId: 's-reject' }, 's-applied', [mail])).toBeNull()
    expect((await repo.findCandidate(candidate.id))?.stageId).toBe('s-interview')
    expect(await repo.outboxForCandidate(candidate.id)).toHaveLength(1)
  })

  it('outbox: find, claim for sending (only pending/failed, once), delete', async () => {
    const repo = makeRepo(tick)
    const { event, candidate } = await withCandidate(repo)
    const mail = await repo.insertEmail({ eventId: event.id, candidateId: candidate.id, to: 'a@x.org', subject: 's', body: 'b' })
    expect(await repo.findEmail(mail.id)).toMatchObject({ id: mail.id, status: 'pending' })
    expect(await repo.findEmail('nope')).toBeNull()
    expect(await repo.findEmail('a/b')).toBeNull()
    const claimed = await repo.claimEmail(mail.id)
    expect(claimed?.status).toBe('sending')
    // a second sender loses: the mail is no longer pending
    expect(await repo.claimEmail(mail.id)).toBeNull()
    expect((await repo.findEmail(mail.id))?.status).toBe('sending')
    await repo.saveEmail({ ...claimed!, status: 'failed', error: 'down' })
    expect((await repo.claimEmail(mail.id))?.status).toBe('sending')
    await repo.saveEmail({ ...claimed!, status: 'sent' })
    expect(await repo.claimEmail(mail.id)).toBeNull()
    await repo.saveEmail({ ...claimed!, status: 'cancelled' })
    expect(await repo.claimEmail(mail.id)).toBeNull()
    expect(await repo.claimEmail('nope')).toBeNull()
    await repo.saveEmail({ ...claimed!, status: 'failed' })
    expect(await repo.deleteEmailIf(mail.id, ['failed'])).toBe(true)
    expect(await repo.findEmail(mail.id)).toBeNull()
    expect(await repo.outboxForEvent(event.id)).toEqual([])
  })

  it('outbox: conditional update / delete only apply while the stored status allows it', async () => {
    const repo = makeRepo(tick)
    const { event, candidate } = await withCandidate(repo)
    const mail = await repo.insertEmail({ eventId: event.id, candidateId: candidate.id, to: 'a@x.org', subject: 's', body: 'b' })
    expect(await repo.updateEmailIf(mail.id, ['pending'], { subject: 'new' })).toMatchObject({ subject: 'new', status: 'pending' })
    await repo.claimEmail(mail.id)
    // a stale editor that still believes the mail is pending must not revert it
    expect(await repo.updateEmailIf(mail.id, ['pending', 'failed'], { subject: 'stale' })).toBeNull()
    expect(await repo.findEmail(mail.id)).toMatchObject({ subject: 'new', status: 'sending' })
    expect(await repo.deleteEmailIf(mail.id, ['pending', 'failed', 'cancelled'])).toBe(false)
    expect(await repo.findEmail(mail.id)).not.toBeNull()
    await repo.saveEmail({ ...mail, status: 'cancelled' })
    expect(await repo.deleteEmailIf(mail.id, ['pending', 'failed', 'cancelled'])).toBe(true)
    expect(await repo.findEmail(mail.id)).toBeNull()
    expect(await repo.updateEmailIf('nope', ['pending'], {})).toBeNull()
    expect(await repo.deleteEmailIf('a/b', ['pending'])).toBe(false)
  })

  it('ids that are not valid document ids are simply not found', async () => {
    const repo = makeRepo(tick)
    for (const bad of ['a/b', '.', '..', '__x__', '']) {
      expect(await repo.findEvent(bad)).toBeNull()
      expect(await repo.findCandidate(bad)).toBeNull()
      expect(await repo.findUser(bad)).toBeNull()
      expect(await repo.userForSession(bad)).toBeNull()
      expect(await repo.findLoginCode(bad)).toBeNull()
    }
  })
})

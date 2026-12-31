import { describe, expect, it } from 'vitest'
import type { Repo } from '../server/repo.ts'
import { duplicateEvent } from '../server/duplicate.ts'
import { COPY_SUFFIX } from '../shared/duplicate.ts'
import type { User } from '../shared/types.ts'
import { makeEvent } from './fixtures.ts'
import { makeRepo, STORE } from './store.ts'

const { id: _id, createdAt: _c, ...eventInput } = makeEvent()

async function seeded(repo: Repo) {
  const admin = await repo.createUser({ email: 'admin@m.org', name: 'Admin', isAdmin: true })
  const op = await repo.createUser({ email: 'op@m.org', name: 'Op' })
  const sc = await repo.createUser({ email: 'sc@m.org', name: 'Sc' })
  const source = await repo.createEvent(eventInput)
  await repo.setPermission(op.id, source.id, 'operator')
  await repo.setPermission(sc.id, source.id, 'scorer')
  const candidate = await repo.insertCandidate({
    id: crypto.randomUUID(), eventId: source.id, stageId: 's-applied', name: '王小明', email: 'ming@x.com',
    answers: { name: '王小明' }, history: [], createdAt: repo.now(),
  })
  await repo.upsertScore({ candidateId: candidate.id, stageId: 's-applied', userId: sc.id, values: {}, comment: '' })
  await repo.insertEmail({ eventId: source.id, candidateId: candidate.id, to: 'ming@x.com', subject: 's', body: 'b' })
  return { admin, op, sc, source, candidate }
}

const permsOf = async (repo: Repo, eventId: string) =>
  (await repo.listPermissions()).filter((p) => p.eventId === eventId).map(({ userId, role }) => ({ userId, role })).sort((a, b) => a.userId.localeCompare(b.userId))

describe(`duplicateEvent (${STORE})`, () => {
  it('creates a new draft event with identical config and no candidates or mail', async () => {
    const repo = makeRepo()
    const { admin, source } = await seeded(repo)
    const copy = await duplicateEvent(repo, source, { actor: admin, copyMembers: true })
    expect(copy.id).not.toBe(source.id)
    const stored = await repo.findEvent(copy.id)
    const { id: _a, createdAt: _b, title, status, ...config } = stored!
    const { id: _x, createdAt: _y, title: srcTitle, status: _s, ...srcConfig } = source
    expect(config).toEqual(srcConfig)
    expect(title).toBe(`${srcTitle}${COPY_SUFFIX}`)
    expect(status).toBe('draft')
    expect(await repo.listCandidates(copy.id)).toEqual([])
    expect(await repo.scoresForEvent(copy.id)).toEqual([])
    expect(await repo.outboxForEvent(copy.id)).toEqual([])
    // the source keeps its data
    expect(await repo.listCandidates(source.id)).toHaveLength(1)
    expect(await repo.outboxForEvent(source.id)).toHaveLength(1)
  })

  it('source and copy are independent in both directions', async () => {
    const repo = makeRepo()
    const { admin, source } = await seeded(repo)
    const copy = await duplicateEvent(repo, source, { actor: admin, copyMembers: true })
    await repo.saveEvent({ ...copy, title: '改過的複本', stages: copy.stages.slice(0, 2) })
    expect(await repo.findEvent(source.id)).toEqual(source)
    await repo.saveEvent({ ...source, headcount: 99 })
    expect((await repo.findEvent(copy.id))!.headcount).toBe(source.headcount)
    await repo.insertCandidate({
      id: crypto.randomUUID(), eventId: copy.id, stageId: 's-applied', name: '新人', email: 'new@x.com',
      answers: {}, history: [], createdAt: repo.now(),
    })
    expect((await repo.listCandidates(source.id)).map((c) => c.email)).toEqual(['ming@x.com'])
    expect((await repo.listCandidates(copy.id)).map((c) => c.email)).toEqual(['new@x.com'])
  })

  it('copies members and roles when asked', async () => {
    const repo = makeRepo()
    const { admin, source } = await seeded(repo)
    const copy = await duplicateEvent(repo, source, { actor: admin, copyMembers: true })
    expect(await permsOf(repo, copy.id)).toEqual(await permsOf(repo, source.id))
  })

  it('without members, only a non-admin actor is added as operator', async () => {
    const repo = makeRepo()
    const { admin, op, source } = await seeded(repo)
    const byAdmin = await duplicateEvent(repo, source, { actor: admin, copyMembers: false })
    expect(await permsOf(repo, byAdmin.id)).toEqual([])
    const byOp = await duplicateEvent(repo, source, { actor: op as User, copyMembers: false })
    expect(await permsOf(repo, byOp.id)).toEqual([{ userId: op.id, role: 'operator' }])
  })
})

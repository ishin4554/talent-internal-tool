import { randomUUID } from 'node:crypto'
import { normalizeEvent } from '../shared/normalize.ts'
import { type CollectionReference, type DocumentData, FieldValue, type Firestore, type Query } from '@google-cloud/firestore'
import { type Candidate, type EventPermission, type EventRole, type InterviewerSlots, type OutboxEmail, type OutboxStatus, type RecruitEvent, REVIEWABLE, type RoleSchedule, type Score, type User } from '../shared/types.ts'
import {
  byAdminThenEmail, type EmailPatch, EmailTakenError, isoNow, type LoginCode, type NewEmail, nextSchedule, planQueue, type Repo, toSchedule, withRole, type RepoOptions, SESSION_TTL_MS,
} from './repo.ts'

export interface FirestoreRepoOptions extends RepoOptions {
  /** Collection name prefix; lets tests share one emulator without colliding. */
  prefix?: string
}

const ALREADY_EXISTS = 6
const PURGE_BATCH = 300
const grpcCode = (err: unknown) => (err as { code?: unknown } | null)?.code

/** Firestore rejects ids with '/', '.', '..', `__x__` or over 1500 bytes; such ids can never exist, so treat them as not found. */
export const isValidDocId = (id: string) =>
  id.length > 0 && Buffer.byteLength(id) <= 1500 && !id.includes('/') && id !== '.' && id !== '..' && !/^__.*__$/.test(id)

/** Composite ids (permissions, scores). encodeURIComponent escapes '/' and '|', so the joined key is unambiguous. */
export const compositeId = (...parts: string[]) => parts.map(encodeURIComponent).join('|')

const parse = <T>(data: { data?: unknown } | undefined): T | null => (data?.data ? (JSON.parse(String(data.data)) as T) : null)
const toUser = (d: DocumentData): User => ({ id: d.id, email: d.email, name: d.name, isAdmin: d.isAdmin === true })
const toPerm = (d: DocumentData): EventPermission => ({ userId: d.userId, eventId: d.eventId, role: d.role as EventRole })

/**
 * Production store. Mirrors the SQLite layout: aggregates are JSON blobs in `data`, with the fields we query on alongside.
 * users are keyed by lower-cased email (uniqueness for free) and keep an opaque `id` for URLs and references.
 */
export function createFirestoreRepo(fs: Firestore, { now = isoNow, prefix = '' }: FirestoreRepoOptions = {}): Repo {
  const col = (name: string) => fs.collection(`${prefix}${name}`)
  const users = col('users')
  const sessions = col('sessions')
  const loginCodes = col('loginCodes')
  const loginEvents = col('loginEvents')
  const events = col('events')
  const permissions = col('permissions')
  const candidates = col('candidates')
  const scores = col('scores')
  const outbox = col('outbox')
  const meta = col('meta')
  const loginThrottle = col('loginThrottle')
  const applyMail = col('applyMail')
  const interviewerSlots = col('interviewerSlots')
  const roleSchedules = col('roleSchedules')
  const revocations = col('interviewerRevocations')
  const ref = (c: CollectionReference, id: string) => (isValidDocId(id) ? c.doc(id) : null)

  async function deleteAll(query: Query, limit?: number) {
    const snap = await (limit ? query.limit(limit) : query).get()
    for (let i = 0; i < snap.docs.length; i += 500) {
      const batch = fs.batch()
      for (const d of snap.docs.slice(i, i + 500)) batch.delete(d.ref)
      await batch.commit()
    }
  }
  async function userDocById(id: string) {
    if (!isValidDocId(id)) return null
    const snap = await users.where('id', '==', id).limit(1).get()
    return snap.empty ? null : snap.docs[0]
  }
  async function findCandidate(id: string) {
    const r = ref(candidates, id)
    return r ? parse<Candidate>((await r.get()).data()) : null
  }
  async function updateEmailIf(id: string, allowed: readonly OutboxStatus[], patch: EmailPatch) {
    const r = ref(outbox, id)
    if (!r) return null
    return fs.runTransaction(async (t) => {
      const mail = parse<OutboxEmail>((await t.get(r)).data())
      if (!mail || !allowed.includes(mail.status)) return null
      const next: OutboxEmail = { ...mail, ...patch }
      t.update(r, { data: JSON.stringify(next) })
      return next
    })
  }
  const newMail = (e: NewEmail): OutboxEmail => ({ ...e, id: randomUUID(), createdAt: now(), status: 'pending' })
  const mailDoc = (m: OutboxEmail) => ({
    eventId: m.eventId, candidateId: m.candidateId, createdAt: m.createdAt, data: JSON.stringify(m), ...(m.group ? { groupKey: m.group.key } : {}),
  })

  return {
    now,

    // users & sessions
    listUsers: async () => (await users.get()).docs.map((d) => toUser(d.data())).sort(byAdminThenEmail),
    async findUserByEmail(email) {
      const r = ref(users, email.toLowerCase())
      const snap = r ? await r.get() : null
      return snap?.exists ? toUser(snap.data()!) : null
    },
    async findUser(id) {
      const d = await userDocById(id)
      return d ? toUser(d.data()) : null
    },
    async createUser(input) {
      const user: User = { id: randomUUID(), email: input.email.toLowerCase(), name: input.name, isAdmin: input.isAdmin ?? false }
      const r = ref(users, user.email)
      if (!r) throw new Error('Email cannot be used as a document id')
      try {
        await r.create(user)
      } catch (err) {
        if (grpcCode(err) === ALREADY_EXISTS) throw new EmailTakenError(user.email)
        throw err
      }
      return user
    },
    bootstrapAdmin: (email) =>
      fs.runTransaction(async (t) => {
        const lower = email.toLowerCase()
        const marker = meta.doc('bootstrap')
        const r = ref(users, lower)
        if (!r) throw new Error('Email cannot be used as a document id')
        const [markerSnap, userSnap] = await Promise.all([t.get(marker), t.get(r)])
        if (markerSnap.exists) return false
        t.create(marker, { email: lower, at: now() })
        if (userSnap.exists) return false
        t.create(r, { id: randomUUID(), email: lower, name: 'Admin', isAdmin: true } satisfies User)
        return true
      }),
    async updateUser(id, patch) {
      const d = await userDocById(id)
      if (!d) return null
      const next = { ...toUser(d.data()), ...patch }
      await d.ref.update({ name: next.name, isAdmin: next.isAdmin })
      return next
    },
    async deleteUser(id) {
      const d = await userDocById(id)
      await deleteAll(sessions.where('userId', '==', id))
      await deleteAll(permissions.where('userId', '==', id))
      await d?.ref.delete()
    },
    async createSession(userId) {
      const userDoc = await userDocById(userId)
      if (!userDoc) throw new Error('Cannot create a session for an unknown user')
      const token = randomUUID()
      // users are keyed by email: keeping it on the session makes the per-request lookup a direct get, not a query.
      await sessions.doc(token).create({ userId, email: userDoc.id, createdAt: now() })
      return token
    },
    async userForSession(token) {
      const r = ref(sessions, token)
      const snap = r ? await r.get() : null
      if (!r || !snap?.exists) return null
      const s = snap.data()!
      if (Date.parse(s.createdAt) <= Date.parse(now()) - SESSION_TTL_MS) {
        await r.delete()
        return null
      }
      const user = await users.doc(s.email).get()
      // A deleted and re-invited email gets a new id, so old sessions stay dead.
      return user.exists && user.data()!.id === s.userId ? toUser(user.data()!) : null
    },
    deleteSession: async (token) => void (await ref(sessions, token)?.delete()),

    // login codes
    async findLoginCode(challengeHash) {
      const r = ref(loginCodes, challengeHash)
      const snap = r ? await r.get() : null
      if (!snap?.exists) return null
      const d = snap.data()!
      return { challengeHash: snap.id, email: d.email, codeHash: d.codeHash, createdAt: d.createdAt, expiresAt: d.expiresAt, attempts: d.attempts }
    },
    async insertLoginCode({ challengeHash, ...rest }: LoginCode) {
      await loginCodes.doc(challengeHash).create(rest)
    },
    async reserveLoginAttempt(challengeHash, maxAttempts) {
      const r = ref(loginCodes, challengeHash)
      if (!r) return false
      return fs.runTransaction(async (t) => {
        const snap = await t.get(r)
        if (!snap.exists || snap.data()!.attempts >= maxAttempts) return false
        t.update(r, { attempts: FieldValue.increment(1) })
        return true
      })
    },
    deleteLoginCode: async (challengeHash) => void (await ref(loginCodes, challengeHash)?.delete()),
    deleteLoginCodesFor: (email) => deleteAll(loginCodes.where('email', '==', email)),
    async addLoginEvent(email, kind) {
      const r = await loginEvents.add({ email, kind, at: now() })
      return r.id
    },
    async countLoginEvents(email, kind, sinceIso) {
      // Needs the (email, kind, at ASC) composite index in firestore.indexes.json.
      const q = loginEvents.where('email', '==', email).where('kind', '==', kind).where('at', '>', sinceIso)
      return (await q.count().get()).data().count
    },
    async acquireIssueSlot(email, nowIso, resendMs, maxPerHour) {
      const r = ref(loginThrottle, email)
      if (!r) return false
      const nowMs = Date.parse(nowIso)
      return fs.runTransaction(async (t) => {
        // One small doc per email: the last hour of issue times, read and extended in one transaction.
        const issued = ((await t.get(r)).data()?.issued ?? []).filter((at: string) => nowMs - Date.parse(at) < 60 * 60 * 1000)
        const last = issued.at(-1)
        if ((last && nowMs - Date.parse(last) < resendMs) || issued.length >= maxPerHour) return false
        t.set(r, { issued: [...issued, nowIso] })
        return true
      })
    },
    async purgeLoginData(nowIso, eventsBeforeIso) {
      // Bounded per call: purging runs on every code request, so it amortises instead of stalling one request.
      await deleteAll(loginCodes.where('expiresAt', '<=', nowIso), PURGE_BATCH)
      await deleteAll(loginEvents.where('at', '<=', eventsBeforeIso), PURGE_BATCH)
    },

    // permissions
    listPermissions: async () => (await permissions.get()).docs.map((d) => toPerm(d.data())),
    permissionsForUser: async (userId) => (await permissions.where('userId', '==', userId).get()).docs.map((d) => toPerm(d.data())),
    async setPermission(userId, eventId, role) {
      const r = permissions.doc(compositeId(userId, eventId))
      await (role === null ? r.delete() : r.set({ userId, eventId, role }))
    },

    // events
    listEvents: async () => (await events.orderBy('createdAt', 'desc').get()).docs.map((d) => normalizeEvent(parse<RecruitEvent>(d.data())!)),
    async findEvent(id) {
      const r = ref(events, id)
      const event = r ? parse<RecruitEvent>((await r.get()).data()) : null
      return event && normalizeEvent(event)
    },
    async createEvent(input) {
      const event: RecruitEvent = { ...input, id: randomUUID(), createdAt: now() }
      await events.doc(event.id).create({ createdAt: event.createdAt, data: JSON.stringify(event) })
      return event
    },
    async saveEvent(event) {
      await events.doc(event.id).update({ data: JSON.stringify(event) })
      return event
    },

    // candidates
    listCandidates: async (eventId) => (await candidates.where('eventId', '==', eventId).get()).docs.map((d) => parse<Candidate>(d.data())!),
    countCandidates: async (eventId) => (await candidates.where('eventId', '==', eventId).count().get()).data().count,
    findCandidate,
    async insertCandidate(c) {
      await candidates.doc(c.id).create({ eventId: c.eventId, data: JSON.stringify(c) })
      return c
    },
    async saveCandidate(c) {
      await candidates.doc(c.id).update({ data: JSON.stringify(c) })
      return c
    },
    commitMove: (next, expectedStageId, emails) =>
      fs.runTransaction(async (t) => {
        const r = candidates.doc(next.id)
        const stored = parse<Candidate>((await t.get(r)).data())
        if (stored?.stageId !== expectedStageId) return null
        const keys = [...new Set(emails.flatMap((e) => (e.group ? [e.group.key] : [])))]
        // Reads must come before writes in a Firestore transaction.
        const snaps = await Promise.all(keys.map((k) => t.get(outbox.where('eventId', '==', next.eventId).where('groupKey', '==', k))))
        const pending = snaps.flatMap((s) => s.docs.map((d) => parse<OutboxEmail>(d.data())!)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        const { merged, fresh } = planQueue(pending, emails)
        // The role may have been assigned since the mover read the candidate: keep the stored one.
        t.update(r, { data: JSON.stringify(withRole(next, stored.roleId)) })
        for (const m of merged) t.update(outbox.doc(m.id), { data: JSON.stringify(m) })
        const created = fresh.map(newMail)
        for (const m of created) t.create(outbox.doc(m.id), mailDoc(m))
        return [...merged, ...created]
      }),
    setCandidateRoles: (eventId, ids, roleId) =>
      fs.runTransaction(async (t) => {
        const refs = [...new Set(ids)].flatMap((id) => {
          const r = ref(candidates, id)
          return r ? [r] : []
        })
        const found = (await Promise.all(refs.map((r) => t.get(r)))).flatMap((snap) => {
          const c = parse<Candidate>(snap.data())
          return c && c.eventId === eventId ? [withRole(c, roleId)] : []
        })
        for (const c of found) t.update(candidates.doc(c.id), { data: JSON.stringify(c) })
        return found
      }),
    async claimApplyMail(eventId, email) {
      try {
        await applyMail.doc(compositeId(eventId, email.toLowerCase())).create({ eventId, at: now() })
        return true
      } catch (err) {
        if (grpcCode(err) === ALREADY_EXISTS) return false
        throw err
      }
    },

    // scores
    scoresForCandidate: async (candidateId) =>
      (await scores.where('candidateId', '==', candidateId).get()).docs.map((d) => parse<Score>(d.data())!),
    scoresForEvent: async (eventId) => (await scores.where('eventId', '==', eventId).get()).docs.map((d) => parse<Score>(d.data())!),
    upsertScore: (input) =>
      fs.runTransaction(async (t) => {
        const r = scores.doc(compositeId(input.candidateId, input.stageId, input.userId))
        const [prevSnap, candSnap] = await Promise.all([t.get(r), t.get(candidates.doc(input.candidateId))])
        const eventId = parse<Candidate>(candSnap.data())?.eventId
        if (!eventId) throw new Error('Cannot score an unknown candidate')
        const score: Score = { ...input, id: parse<Score>(prevSnap.data())?.id ?? randomUUID(), updatedAt: now() }
        t.set(r, { candidateId: input.candidateId, eventId, stageId: input.stageId, userId: input.userId, data: JSON.stringify(score) })
        return score
      }),

    // interview scheduling
    interviewerSlotsForEvent: async (eventId) =>
      (await interviewerSlots.where('eventId', '==', eventId).get()).docs.map((d) => parse<InterviewerSlots>(d.data())!),
    async saveInterviewerSlots(input) {
      const row: InterviewerSlots = { ...input, updatedAt: now() }
      await interviewerSlots.doc(compositeId(row.eventId, row.roleId, row.userId)).set({ eventId: row.eventId, data: JSON.stringify(row) })
      return row
    },
    schedulesForEvent: async (eventId) =>
      (await roleSchedules.where('eventId', '==', eventId).get()).docs.map((d) => toSchedule(parse<RoleSchedule>(d.data()))!),
    updateSchedule: (eventId, roleId, change) =>
      fs.runTransaction(async (t) => {
        const r = roleSchedules.doc(compositeId(eventId, roleId))
        const next = nextSchedule(eventId, roleId, toSchedule(parse<RoleSchedule>((await t.get(r)).data())), change, now())
        t.set(r, { eventId, data: JSON.stringify(next) })
        return next
      }),

    revokedInterviewers: async (eventId) => (await revocations.where('eventId', '==', eventId).get()).docs.map((d) => String(d.data().userId)),
    revokeEventAccess: (userId, eventId) =>
      fs.runTransaction(async (t) => {
        t.set(revocations.doc(compositeId(eventId, userId)), { eventId, userId })
        t.delete(permissions.doc(compositeId(userId, eventId)))
      }),
    grantEventAccess: (userId, eventId, role) =>
      fs.runTransaction(async (t) => {
        t.delete(revocations.doc(compositeId(eventId, userId)))
        t.set(permissions.doc(compositeId(userId, eventId)), { userId, eventId, role })
      }),
    grantScorerUnlessRevoked: (userId, eventId) =>
      fs.runTransaction(async (t) => {
        const perm = permissions.doc(compositeId(userId, eventId))
        const [revoked, existing] = await Promise.all([t.get(revocations.doc(compositeId(eventId, userId))), t.get(perm)])
        if (revoked.exists || existing.exists) return false
        t.create(perm, { userId, eventId, role: 'scorer' })
        return true
      }),

    // outbox
    async insertEmail(e) {
      const mail = newMail(e)
      await outbox.doc(mail.id).create(mailDoc(mail))
      return mail
    },
    async saveEmail(mail) {
      await outbox.doc(mail.id).update({ data: JSON.stringify(mail) })
      return mail
    },
    async findEmail(id) {
      const r = ref(outbox, id)
      return r ? parse<OutboxEmail>((await r.get()).data()) : null
    },
    claimEmail: (id) => updateEmailIf(id, REVIEWABLE, { status: 'sending' }),
    updateEmailIf,
    async deleteEmailIf(id, allowed) {
      const r = ref(outbox, id)
      if (!r) return false
      return fs.runTransaction(async (t) => {
        const mail = parse<OutboxEmail>((await t.get(r)).data())
        if (!mail || !allowed.includes(mail.status)) return false
        t.delete(r)
        return true
      })
    },
    outboxForEvent: async (eventId) =>
      (await outbox.where('eventId', '==', eventId).orderBy('createdAt', 'desc').get()).docs.map((d) => parse<OutboxEmail>(d.data())!),
    outboxForCandidate: async (candidateId) =>
      (await outbox.where('candidateId', '==', candidateId).orderBy('createdAt', 'desc').get()).docs.map((d) => parse<OutboxEmail>(d.data())!),
  }
}

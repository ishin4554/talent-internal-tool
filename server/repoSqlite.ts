import { randomUUID } from 'node:crypto'
import { normalizeEvent } from '../shared/normalize.ts'
import type { EventInput } from '../shared/eventConfig.ts'
import { type Candidate, type EventPermission, type EventRole, type InterviewerSlots, type OutboxEmail, type OutboxStatus, type RecruitEvent, REVIEWABLE, type RoleSchedule, type Score, type User } from '../shared/types.ts'
import type { Db } from './db.ts'
import {
  type EmailPatch, EmailTakenError, isoNow, type LoginCode, type NewEmail, type NewUser, nextSchedule, planQueue, type Repo, toSchedule, withRole, type RepoOptions, type ScoreInput, SESSION_TTL_MS,
} from './repo.ts'

type Row = Record<string, unknown>
const parse = <T>(row: Row | undefined): T | null => (row ? (JSON.parse(String(row.data)) as T) : null)
const toUser = (r: Row): User => ({ id: String(r.id), email: String(r.email), name: String(r.name), isAdmin: r.is_admin === 1 })
const toPerm = (r: Row): EventPermission => ({ userId: String(r.user_id), eventId: String(r.event_id), role: r.role as EventRole })

/** Local development / E2E store. Aggregates are stored as JSON blobs keyed by id. */
export function createSqliteRepo(db: Db, { now = isoNow }: RepoOptions = {}): Repo {
  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN')
    try {
      const out = fn()
      db.exec('COMMIT')
      return out
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  const findUser = (id: string) => {
    const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
    return r ? toUser(r) : null
  }
  const insertEmail = (e: NewEmail): OutboxEmail => {
    const mail: OutboxEmail = { ...e, id: randomUUID(), createdAt: now(), status: 'pending' }
    db.prepare('INSERT INTO outbox (id, event_id, candidate_id, data, created_at) VALUES (?, ?, ?, ?, ?)').run(
      mail.id, mail.eventId, mail.candidateId, JSON.stringify(mail), mail.createdAt,
    )
    return mail
  }
  const saveCandidate = (c: Candidate) => {
    db.prepare('UPDATE candidates SET data = ? WHERE id = ?').run(JSON.stringify(c), c.id)
    return c
  }
  const findCandidate = (id: string) => parse<Candidate>(db.prepare('SELECT data FROM candidates WHERE id = ?').get(id))
  const findEmail = (id: string) => parse<OutboxEmail>(db.prepare('SELECT data FROM outbox WHERE id = ?').get(id))
  const saveEmail = (mail: OutboxEmail) => {
    db.prepare('UPDATE outbox SET data = ? WHERE id = ?').run(JSON.stringify(mail), mail.id)
    return mail
  }
  const updateEmailIf = (id: string, allowed: readonly OutboxStatus[], patch: EmailPatch) =>
    tx(() => {
      const mail = findEmail(id)
      return mail && allowed.includes(mail.status) ? saveEmail({ ...mail, ...patch }) : null
    })

  return {
    now,

    // users & sessions
    listUsers: async () => db.prepare('SELECT * FROM users ORDER BY is_admin DESC, email').all().map(toUser),
    async findUserByEmail(email) {
      const r = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase())
      return r ? toUser(r) : null
    },
    findUser: async (id) => findUser(id),
    async createUser(input: NewUser) {
      const user: User = { id: randomUUID(), email: input.email.toLowerCase(), name: input.name, isAdmin: input.isAdmin ?? false }
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(user.email)) throw new EmailTakenError(user.email)
      db.prepare('INSERT INTO users (id, email, name, is_admin) VALUES (?, ?, ?, ?)').run(user.id, user.email, user.name, user.isAdmin ? 1 : 0)
      return user
    },
    async updateUser(id, patch) {
      const cur = findUser(id)
      if (!cur) return null
      const next = { ...cur, ...patch }
      db.prepare('UPDATE users SET name = ?, is_admin = ? WHERE id = ?').run(next.name, next.isAdmin ? 1 : 0, id)
      return next
    },
    async bootstrapAdmin(email) {
      const lower = email.toLowerCase()
      return tx(() => {
        if (db.prepare("SELECT 1 FROM meta WHERE key = 'bootstrap'").get()) return false
        db.prepare("INSERT INTO meta (key, value) VALUES ('bootstrap', ?)").run(JSON.stringify({ email: lower, at: now() }))
        if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(lower)) return false
        db.prepare('INSERT INTO users (id, email, name, is_admin) VALUES (?, ?, ?, 1)').run(randomUUID(), lower, 'Admin')
        return true
      })
    },
    deleteUser: async (id) => void db.prepare('DELETE FROM users WHERE id = ?').run(id),
    async createSession(userId) {
      const token = randomUUID()
      db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, now())
      return token
    },
    async userForSession(token) {
      const cutoff = new Date(Date.parse(now()) - SESSION_TTL_MS).toISOString()
      db.prepare('DELETE FROM sessions WHERE created_at <= ?').run(cutoff)
      const r = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token)
      return r ? toUser(r) : null
    },
    deleteSession: async (token) => void db.prepare('DELETE FROM sessions WHERE token = ?').run(token),

    // login codes
    async findLoginCode(challengeHash): Promise<LoginCode | null> {
      const r = db.prepare('SELECT * FROM login_codes WHERE challenge_hash = ?').get(challengeHash)
      return r
        ? {
            challengeHash: String(r.challenge_hash), email: String(r.email), codeHash: String(r.code_hash),
            createdAt: String(r.created_at), expiresAt: String(r.expires_at), attempts: Number(r.attempts),
          }
        : null
    },
    async insertLoginCode(c) {
      db.prepare(
        'INSERT INTO login_codes (challenge_hash, email, code_hash, created_at, expires_at, attempts) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(c.challengeHash, c.email, c.codeHash, c.createdAt, c.expiresAt, c.attempts)
    },
    reserveLoginAttempt: async (challengeHash, maxAttempts) =>
      db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE challenge_hash = ? AND attempts < ?').run(challengeHash, maxAttempts)
        .changes === 1,
    deleteLoginCode: async (challengeHash) => void db.prepare('DELETE FROM login_codes WHERE challenge_hash = ?').run(challengeHash),
    deleteLoginCodesFor: async (email) => void db.prepare('DELETE FROM login_codes WHERE email = ?').run(email),
    async addLoginEvent(email, kind) {
      const id = randomUUID()
      db.prepare('INSERT INTO login_events (id, email, kind, at) VALUES (?, ?, ?, ?)').run(id, email, kind, now())
      return id
    },
    countLoginEvents: async (email, kind, sinceIso) =>
      Number(db.prepare('SELECT COUNT(*) AS n FROM login_events WHERE email = ? AND kind = ? AND at > ?').get(email, kind, sinceIso)?.n ?? 0),
    async acquireIssueSlot(email, nowIso, resendMs, maxPerHour) {
      const nowMs = Date.parse(nowIso)
      return tx(() => {
        const last = db.prepare("SELECT MAX(at) AS at FROM login_events WHERE email = ? AND kind = 'issue'").get(email)?.at
        if (last && nowMs - Date.parse(String(last)) < resendMs) return false
        const since = new Date(nowMs - 60 * 60 * 1000).toISOString()
        const issued = Number(db.prepare("SELECT COUNT(*) AS n FROM login_events WHERE email = ? AND kind = 'issue' AND at > ?").get(email, since)?.n ?? 0)
        if (issued >= maxPerHour) return false
        db.prepare("INSERT INTO login_events (id, email, kind, at) VALUES (?, ?, 'issue', ?)").run(randomUUID(), email, nowIso)
        return true
      })
    },
    async purgeLoginData(nowIso, eventsBeforeIso) {
      db.prepare('DELETE FROM login_codes WHERE expires_at <= ?').run(nowIso)
      db.prepare('DELETE FROM login_events WHERE at <= ?').run(eventsBeforeIso)
    },

    // permissions
    listPermissions: async () => db.prepare('SELECT * FROM permissions').all().map(toPerm),
    permissionsForUser: async (userId) => db.prepare('SELECT * FROM permissions WHERE user_id = ?').all(userId).map(toPerm),
    async setPermission(userId, eventId, role) {
      if (role === null) {
        db.prepare('DELETE FROM permissions WHERE user_id = ? AND event_id = ?').run(userId, eventId)
        return
      }
      db.prepare(
        'INSERT INTO permissions (user_id, event_id, role) VALUES (?, ?, ?) ON CONFLICT(user_id, event_id) DO UPDATE SET role = excluded.role',
      ).run(userId, eventId, role)
    },

    // events
    listEvents: async () => db.prepare('SELECT data FROM events ORDER BY created_at DESC').all().map((r) => normalizeEvent(parse<RecruitEvent>(r)!)),
    findEvent: async (id) => {
      const event = parse<RecruitEvent>(db.prepare('SELECT data FROM events WHERE id = ?').get(id))
      return event && normalizeEvent(event)
    },
    async createEvent(input: EventInput) {
      const event: RecruitEvent = { ...input, id: randomUUID(), createdAt: now() }
      db.prepare('INSERT INTO events (id, data, created_at) VALUES (?, ?, ?)').run(event.id, JSON.stringify(event), event.createdAt)
      return event
    },
    async saveEvent(event) {
      db.prepare('UPDATE events SET data = ? WHERE id = ?').run(JSON.stringify(event), event.id)
      return event
    },

    // candidates
    listCandidates: async (eventId) =>
      db.prepare('SELECT data FROM candidates WHERE event_id = ?').all(eventId).map((r) => parse<Candidate>(r)!),
    countCandidates: async (eventId) =>
      Number(db.prepare('SELECT COUNT(*) AS n FROM candidates WHERE event_id = ?').get(eventId)?.n ?? 0),
    findCandidate: async (id) => findCandidate(id),
    async insertCandidate(c) {
      db.prepare('INSERT INTO candidates (id, event_id, data) VALUES (?, ?, ?)').run(c.id, c.eventId, JSON.stringify(c))
      return c
    },
    saveCandidate: async (c) => saveCandidate(c),
    async commitMove(next, expectedStageId, emails) {
      return tx(() => {
        const stored = findCandidate(next.id)
        if (stored?.stageId !== expectedStageId) return null
        // The role may have been assigned since the mover read the candidate: keep the stored one.
        saveCandidate(withRole(next, stored.roleId))
        const keys = [...new Set(emails.flatMap((e) => (e.group ? [e.group.key] : [])))]
        const byKey = db.prepare("SELECT data FROM outbox WHERE event_id = ? AND json_extract(data, '$.group.key') = ? ORDER BY created_at")
        const pending = keys.flatMap((k) => byKey.all(next.eventId, k).map((r) => parse<OutboxEmail>(r)!))
        const { merged, fresh } = planQueue(pending, emails)
        return [...merged.map(saveEmail), ...fresh.map(insertEmail)]
      })
    },
    setCandidateRoles: async (eventId, ids, roleId) =>
      tx(() =>
        [...new Set(ids)].flatMap((id) => {
          const c = findCandidate(id)
          return c && c.eventId === eventId ? [saveCandidate(withRole(c, roleId))] : []
        }),
      ),
    claimApplyMail: async (eventId, email) =>
      db.prepare('INSERT OR IGNORE INTO apply_mail (event_id, email, at) VALUES (?, ?, ?)').run(eventId, email.toLowerCase(), now()).changes === 1,

    // scores
    scoresForCandidate: async (candidateId) =>
      db.prepare('SELECT data FROM scores WHERE candidate_id = ?').all(candidateId).map((r) => parse<Score>(r)!),
    scoresForEvent: async (eventId) =>
      db
        .prepare('SELECT s.data FROM scores s JOIN candidates c ON c.id = s.candidate_id WHERE c.event_id = ?')
        .all(eventId)
        .map((r) => parse<Score>(r)!),
    async upsertScore(input: ScoreInput) {
      const existing = db
        .prepare('SELECT data FROM scores WHERE candidate_id = ? AND stage_id = ? AND user_id = ?')
        .get(input.candidateId, input.stageId, input.userId)
      const prev = parse<Score>(existing)
      const score: Score = { ...input, id: prev?.id ?? randomUUID(), updatedAt: now() }
      db.prepare(
        `INSERT INTO scores (id, candidate_id, stage_id, user_id, data) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(candidate_id, stage_id, user_id) DO UPDATE SET data = excluded.data`,
      ).run(score.id, score.candidateId, score.stageId, score.userId, JSON.stringify(score))
      return score
    },

    // interview scheduling
    interviewerSlotsForEvent: async (eventId) =>
      db.prepare('SELECT data FROM interviewer_slots WHERE event_id = ?').all(eventId).map((r) => parse<InterviewerSlots>(r)!),
    async saveInterviewerSlots(input) {
      const row: InterviewerSlots = { ...input, updatedAt: now() }
      db.prepare(
        `INSERT INTO interviewer_slots (event_id, role_id, user_id, data) VALUES (?, ?, ?, ?)
         ON CONFLICT(event_id, role_id, user_id) DO UPDATE SET data = excluded.data`,
      ).run(row.eventId, row.roleId, row.userId, JSON.stringify(row))
      return row
    },
    schedulesForEvent: async (eventId) =>
      db.prepare('SELECT data FROM role_schedules WHERE event_id = ?').all(eventId).map((r) => toSchedule(parse<RoleSchedule>(r))!),
    updateSchedule: async (eventId, roleId, change) =>
      tx(() => {
        const cur = toSchedule(parse<RoleSchedule>(db.prepare('SELECT data FROM role_schedules WHERE event_id = ? AND role_id = ?').get(eventId, roleId)))
        const next = nextSchedule(eventId, roleId, cur, change, now())
        db.prepare(
          `INSERT INTO role_schedules (event_id, role_id, data) VALUES (?, ?, ?)
           ON CONFLICT(event_id, role_id) DO UPDATE SET data = excluded.data`,
        ).run(eventId, roleId, JSON.stringify(next))
        return next
      }),

    revokedInterviewers: async (eventId) =>
      db.prepare('SELECT user_id FROM interviewer_revocations WHERE event_id = ?').all(eventId).map((r) => String(r.user_id)),
    revokeEventAccess: async (userId, eventId) =>
      tx(() => {
        db.prepare('INSERT OR IGNORE INTO interviewer_revocations (event_id, user_id) VALUES (?, ?)').run(eventId, userId)
        db.prepare('DELETE FROM permissions WHERE user_id = ? AND event_id = ?').run(userId, eventId)
      }),
    grantEventAccess: async (userId, eventId, role) =>
      tx(() => {
        db.prepare('DELETE FROM interviewer_revocations WHERE event_id = ? AND user_id = ?').run(eventId, userId)
        db.prepare(
          'INSERT INTO permissions (user_id, event_id, role) VALUES (?, ?, ?) ON CONFLICT(user_id, event_id) DO UPDATE SET role = excluded.role',
        ).run(userId, eventId, role)
      }),
    grantScorerUnlessRevoked: async (userId, eventId) =>
      tx(() => {
        if (db.prepare('SELECT 1 FROM interviewer_revocations WHERE event_id = ? AND user_id = ?').get(eventId, userId)) return false
        return db.prepare("INSERT OR IGNORE INTO permissions (user_id, event_id, role) VALUES (?, ?, 'scorer')").run(userId, eventId).changes === 1
      }),

    // outbox
    insertEmail: async (e) => insertEmail(e),
    saveEmail: async (mail) => saveEmail(mail),
    findEmail: async (id) => findEmail(id),
    claimEmail: async (id) => updateEmailIf(id, REVIEWABLE, { status: 'sending' }),
    updateEmailIf: async (id, allowed, patch) => updateEmailIf(id, allowed, patch),
    deleteEmailIf: async (id, allowed) =>
      tx(() => {
        const mail = findEmail(id)
        if (!mail || !allowed.includes(mail.status)) return false
        db.prepare('DELETE FROM outbox WHERE id = ?').run(id)
        return true
      }),
    outboxForEvent: async (eventId) =>
      db.prepare('SELECT data FROM outbox WHERE event_id = ? ORDER BY created_at DESC').all(eventId).map((r) => parse<OutboxEmail>(r)!),
    outboxForCandidate: async (candidateId) =>
      db.prepare('SELECT data FROM outbox WHERE candidate_id = ? ORDER BY created_at DESC').all(candidateId).map((r) => parse<OutboxEmail>(r)!),
  }
}

import { randomUUID } from 'node:crypto'
import type { EventInput } from '../shared/eventConfig.ts'
import type { Candidate, EventPermission, EventRole, OutboxEmail, RecruitEvent, Score, User } from '../shared/types.ts'
import type { Db } from './db.ts'

type Row = Record<string, unknown>
const parse = <T>(row: Row | undefined): T | null => (row ? (JSON.parse(String(row.data)) as T) : null)
const toUser = (r: Row): User => ({ id: String(r.id), email: String(r.email), name: String(r.name), isAdmin: r.is_admin === 1 })
export interface LoginCode {
  challengeHash: string
  email: string
  codeHash: string
  createdAt: string
  expiresAt: string
  attempts: number
}

export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000

const toPerm = (r: Row): EventPermission => ({ userId: String(r.user_id), eventId: String(r.event_id), role: r.role as EventRole })

/** Thin persistence layer. Aggregates are stored as JSON blobs keyed by id. */
export function createRepo(db: Db, now: () => string = () => new Date().toISOString()) {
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

  return {
    now,
    tx,

    // users & sessions
    listUsers: (): User[] => db.prepare('SELECT * FROM users ORDER BY is_admin DESC, email').all().map(toUser),
    findUserByEmail(email: string): User | null {
      const r = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase())
      return r ? toUser(r) : null
    },
    findUser(id: string): User | null {
      const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
      return r ? toUser(r) : null
    },
    createUser(input: Omit<User, 'id' | 'isAdmin'> & { isAdmin?: boolean }): User {
      const user: User = { id: randomUUID(), email: input.email.toLowerCase(), name: input.name, isAdmin: input.isAdmin ?? false }
      db.prepare('INSERT INTO users (id, email, name, is_admin) VALUES (?, ?, ?, ?)').run(user.id, user.email, user.name, user.isAdmin ? 1 : 0)
      return user
    },
    updateUser(id: string, patch: { name?: string; isAdmin?: boolean }): User | null {
      const cur = this.findUser(id)
      if (!cur) return null
      const next = { ...cur, ...patch }
      db.prepare('UPDATE users SET name = ?, is_admin = ? WHERE id = ?').run(next.name, next.isAdmin ? 1 : 0, id)
      return next
    },
    deleteUser: (id: string) => void db.prepare('DELETE FROM users WHERE id = ?').run(id),
    createSession(userId: string): string {
      const token = randomUUID()
      db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, now())
      return token
    },
    userForSession(token: string): User | null {
      const cutoff = new Date(Date.parse(now()) - SESSION_TTL_MS).toISOString()
      db.prepare('DELETE FROM sessions WHERE created_at <= ?').run(cutoff)
      const r = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token)
      return r ? toUser(r) : null
    },
    deleteSession: (token: string) => void db.prepare('DELETE FROM sessions WHERE token = ?').run(token),

    // login codes: one row per requesting browser (challenge), so another browser cannot burn your code
    findLoginCode(challengeHash: string): LoginCode | null {
      const r = db.prepare('SELECT * FROM login_codes WHERE challenge_hash = ?').get(challengeHash)
      return r
        ? {
            challengeHash: String(r.challenge_hash), email: String(r.email), codeHash: String(r.code_hash),
            createdAt: String(r.created_at), expiresAt: String(r.expires_at), attempts: Number(r.attempts),
          }
        : null
    },
    insertLoginCode(c: LoginCode) {
      db.prepare(
        'INSERT INTO login_codes (challenge_hash, email, code_hash, created_at, expires_at, attempts) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(c.challengeHash, c.email, c.codeHash, c.createdAt, c.expiresAt, c.attempts)
    },
    bumpLoginAttempts: (challengeHash: string) =>
      void db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE challenge_hash = ?').run(challengeHash),
    deleteLoginCode: (challengeHash: string) => void db.prepare('DELETE FROM login_codes WHERE challenge_hash = ?').run(challengeHash),
    deleteLoginCodesFor: (email: string) => void db.prepare('DELETE FROM login_codes WHERE email = ?').run(email),
    addLoginEvent(email: string, kind: 'issue' | 'fail'): string {
      const id = randomUUID()
      db.prepare('INSERT INTO login_events (id, email, kind, at) VALUES (?, ?, ?, ?)').run(id, email, kind, now())
      return id
    },
    deleteLoginEvent: (id: string) => void db.prepare('DELETE FROM login_events WHERE id = ?').run(id),
    countLoginEvents: (email: string, kind: 'issue' | 'fail', sinceIso: string): number =>
      Number(db.prepare('SELECT COUNT(*) AS n FROM login_events WHERE email = ? AND kind = ? AND at > ?').get(email, kind, sinceIso)?.n ?? 0),
    lastLoginEventAt(email: string, kind: 'issue' | 'fail'): string | null {
      const r = db.prepare('SELECT MAX(at) AS at FROM login_events WHERE email = ? AND kind = ?').get(email, kind)
      return r?.at ? String(r.at) : null
    },
    purgeLoginData(nowIso: string, eventsBeforeIso: string) {
      db.prepare('DELETE FROM login_codes WHERE expires_at <= ?').run(nowIso)
      db.prepare('DELETE FROM login_events WHERE at <= ?').run(eventsBeforeIso)
    },

    // permissions
    listPermissions: (): EventPermission[] => db.prepare('SELECT * FROM permissions').all().map(toPerm),
    permissionsForUser: (userId: string): EventPermission[] =>
      db.prepare('SELECT * FROM permissions WHERE user_id = ?').all(userId).map(toPerm),
    setPermission(userId: string, eventId: string, role: EventRole | null) {
      if (role === null) {
        db.prepare('DELETE FROM permissions WHERE user_id = ? AND event_id = ?').run(userId, eventId)
        return
      }
      db.prepare(
        'INSERT INTO permissions (user_id, event_id, role) VALUES (?, ?, ?) ON CONFLICT(user_id, event_id) DO UPDATE SET role = excluded.role',
      ).run(userId, eventId, role)
    },

    // events
    listEvents: (): RecruitEvent[] =>
      db.prepare('SELECT data FROM events ORDER BY created_at DESC').all().map((r) => parse<RecruitEvent>(r)!),
    findEvent: (id: string) => parse<RecruitEvent>(db.prepare('SELECT data FROM events WHERE id = ?').get(id)),
    createEvent(input: EventInput): RecruitEvent {
      const event: RecruitEvent = { ...input, id: randomUUID(), createdAt: now() }
      db.prepare('INSERT INTO events (id, data, created_at) VALUES (?, ?, ?)').run(event.id, JSON.stringify(event), event.createdAt)
      return event
    },
    saveEvent(event: RecruitEvent): RecruitEvent {
      db.prepare('UPDATE events SET data = ? WHERE id = ?').run(JSON.stringify(event), event.id)
      return event
    },

    // candidates
    listCandidates: (eventId: string): Candidate[] =>
      db.prepare('SELECT data FROM candidates WHERE event_id = ?').all(eventId).map((r) => parse<Candidate>(r)!),
    findCandidate: (id: string) => parse<Candidate>(db.prepare('SELECT data FROM candidates WHERE id = ?').get(id)),
    insertCandidate(c: Candidate): Candidate {
      db.prepare('INSERT INTO candidates (id, event_id, data) VALUES (?, ?, ?)').run(c.id, c.eventId, JSON.stringify(c))
      return c
    },
    saveCandidate(c: Candidate): Candidate {
      db.prepare('UPDATE candidates SET data = ? WHERE id = ?').run(JSON.stringify(c), c.id)
      return c
    },

    // scores
    scoresForCandidate: (candidateId: string): Score[] =>
      db.prepare('SELECT data FROM scores WHERE candidate_id = ?').all(candidateId).map((r) => parse<Score>(r)!),
    scoresForEvent: (eventId: string): Score[] =>
      db
        .prepare('SELECT s.data FROM scores s JOIN candidates c ON c.id = s.candidate_id WHERE c.event_id = ?')
        .all(eventId)
        .map((r) => parse<Score>(r)!),
    upsertScore(input: Omit<Score, 'id' | 'updatedAt'>): Score {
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

    // outbox
    insertEmail(e: Omit<OutboxEmail, 'id' | 'createdAt' | 'status'>): OutboxEmail {
      const mail: OutboxEmail = { ...e, id: randomUUID(), createdAt: now(), status: 'pending' }
      db.prepare('INSERT INTO outbox (id, event_id, candidate_id, data, created_at) VALUES (?, ?, ?, ?, ?)').run(
        mail.id, mail.eventId, mail.candidateId, JSON.stringify(mail), mail.createdAt,
      )
      return mail
    },
    saveEmail(mail: OutboxEmail): OutboxEmail {
      db.prepare('UPDATE outbox SET data = ? WHERE id = ?').run(JSON.stringify(mail), mail.id)
      return mail
    },
    outboxForEvent: (eventId: string): OutboxEmail[] =>
      db.prepare('SELECT data FROM outbox WHERE event_id = ? ORDER BY created_at DESC').all(eventId).map((r) => parse<OutboxEmail>(r)!),
    outboxForCandidate: (candidateId: string): OutboxEmail[] =>
      db.prepare('SELECT data FROM outbox WHERE candidate_id = ? ORDER BY created_at DESC').all(candidateId).map((r) => parse<OutboxEmail>(r)!),
  }
}

export type Repo = ReturnType<typeof createRepo>

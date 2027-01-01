import { DatabaseSync } from 'node:sqlite'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS login_codes (
  challenge_hash TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS login_events (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('issue','fail')), at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS login_events_email ON login_events (email, kind, at);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS permissions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('operator','scorer')),
  PRIMARY KEY (user_id, event_id)
);
CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL, user_id TEXT NOT NULL, data TEXT NOT NULL,
  UNIQUE (candidate_id, stage_id, user_id)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS apply_mail (
  event_id TEXT NOT NULL, email TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (event_id, email)
);
CREATE TABLE IF NOT EXISTS interviewer_slots (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, role_id TEXT NOT NULL, user_id TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (event_id, role_id, user_id)
);
CREATE TABLE IF NOT EXISTS role_schedules (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, role_id TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (event_id, role_id)
);
CREATE TABLE IF NOT EXISTS interviewer_revocations (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id TEXT NOT NULL, PRIMARY KEY (event_id, user_id)
);
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL, candidate_id TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL
);
`

export type Db = DatabaseSync

/** Login codes are short-lived, so an outdated login_codes table is simply dropped and recreated. */
function migrate(db: Db) {
  const cols = db.prepare('PRAGMA table_info(login_codes)').all().map((c) => String(c.name))
  if (cols.length > 0 && !cols.includes('challenge_hash')) db.exec('DROP TABLE login_codes')
}

export function openDb(path: string): Db {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON;')
  migrate(db)
  db.exec(SCHEMA)
  return db
}

import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDb } from '../server/db.ts'

describe('openDb migrations', () => {
  it('replaces the old per-email login_codes table', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'hr-')), 'old.db')
    const old = new DatabaseSync(path)
    old.exec('CREATE TABLE login_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)')
    old.close()
    const db = openDb(path)
    const cols = db.prepare('PRAGMA table_info(login_codes)').all().map((c) => c.name)
    expect(cols).toContain('challenge_hash')
  })
})

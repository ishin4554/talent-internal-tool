import { randomUUID } from 'node:crypto'
import { Firestore } from '@google-cloud/firestore'
import { openDb } from '../server/db.ts'
import type { Repo } from '../server/repo.ts'
import { createFirestoreRepo } from '../server/repoFirestore.ts'
import { createSqliteRepo } from '../server/repoSqlite.ts'

/** `pnpm test` runs on in-memory SQLite; `pnpm test:firestore` runs the same suites on the Firestore emulator. */
export const STORE = process.env.TEST_STORE === 'firestore' ? 'firestore' : 'sqlite'

let firestore: Firestore | undefined

/** Fresh, isolated store per call (Firestore: random collection prefix, so parallel test files never collide). */
export function makeRepo(now?: () => string): Repo {
  if (STORE === 'sqlite') return createSqliteRepo(openDb(':memory:'), { now })
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('TEST_STORE=firestore needs the emulator (pnpm test:firestore)')
  firestore ??= new Firestore({ projectId: 'demo-talent' })
  return createFirestoreRepo(firestore, { now, prefix: `t${randomUUID().slice(0, 8)}_` })
}

/** Collects background work so tests can wait for it deterministically. */
export function createBackground() {
  const pending: Promise<unknown>[] = []
  return {
    run: (p: Promise<unknown>) => void pending.push(p),
    flush: async () => {
      while (pending.length > 0) await Promise.all(pending.splice(0))
    },
  }
}

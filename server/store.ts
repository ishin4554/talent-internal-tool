import { createLocalFirestore } from './firestore.ts'
import type { Repo } from './repo.ts'
import { createFirestoreRepo } from './repoFirestore.ts'

/** DATA_STORE=firestore → Firestore (emulator or a real project); otherwise the local SQLite file DB_PATH. */
export async function repoFromEnv(env: NodeJS.ProcessEnv): Promise<{ repo: Repo; label: string }> {
  if (env.DATA_STORE === 'firestore') {
    return { repo: createFirestoreRepo(createLocalFirestore(env)), label: `firestore${env.FIRESTORE_EMULATOR_HOST ? ` emulator ${env.FIRESTORE_EMULATOR_HOST}` : ''}` }
  }
  // Imported lazily so Firestore-only runtimes never load node:sqlite.
  const [{ openDb }, { createSqliteRepo }] = await Promise.all([import('./db.ts'), import('./repoSqlite.ts')])
  const path = env.DB_PATH ?? 'data.db'
  return { repo: createSqliteRepo(openDb(path)), label: `sqlite ${path}` }
}

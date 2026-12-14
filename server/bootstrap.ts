import type { Repo } from './repo.ts'

/**
 * Create the first admin from ADMIN_EMAIL, once per database. Safe when cold starts race, and it never
 * recreates or re-promotes that account later (an admin deleting it must stick).
 */
export async function ensureAdmin(repo: Repo, email: string): Promise<void> {
  await repo.bootstrapAdmin(email)
}

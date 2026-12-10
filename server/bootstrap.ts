import { EmailTakenError, type Repo } from './repo.ts'

/** Create the first admin if the email is not registered yet. Idempotent and safe when cold starts race. */
export async function ensureAdmin(repo: Repo, email: string): Promise<void> {
  if (await repo.findUserByEmail(email)) return
  try {
    await repo.createUser({ email, name: 'Admin', isAdmin: true })
  } catch (err) {
    if (!(err instanceof EmailTakenError)) throw err
  }
}

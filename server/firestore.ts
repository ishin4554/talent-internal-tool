import { Firestore } from '@google-cloud/firestore'

export interface ServiceAccount {
  projectId: string
  clientEmail: string
  privateKey: string
}

/** GCP_SERVICE_ACCOUNT_JSON may be the key file contents or its base64 (easier to paste into env UIs). */
export function parseServiceAccount(raw: string): ServiceAccount {
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')
  let json: { project_id?: unknown; client_email?: unknown; private_key?: unknown }
  try {
    json = JSON.parse(text)
  } catch {
    // Never echo the value: it is a credential.
    throw new Error('GCP_SERVICE_ACCOUNT_JSON is not valid JSON (or base64 of JSON)')
  }
  const { project_id, client_email, private_key } = json
  if (typeof project_id !== 'string' || typeof client_email !== 'string' || typeof private_key !== 'string') {
    throw new Error('GCP_SERVICE_ACCOUNT_JSON must contain project_id, client_email and private_key')
  }
  return { projectId: project_id, clientEmail: client_email, privateKey: private_key }
}

export function createFirestore(sa: ServiceAccount, databaseId = '(default)'): Firestore {
  return new Firestore({
    projectId: sa.projectId,
    databaseId,
    credentials: { client_email: sa.clientEmail, private_key: sa.privateKey },
    ignoreUndefinedProperties: true,
  })
}

/** Local runs: FIRESTORE_EMULATOR_HOST, or Application Default Credentials (gcloud auth application-default login). */
export function createLocalFirestore(env: NodeJS.ProcessEnv): Firestore {
  if (env.GCP_SERVICE_ACCOUNT_JSON) return createFirestore(parseServiceAccount(env.GCP_SERVICE_ACCOUNT_JSON), env.FIRESTORE_DATABASE_ID)
  return new Firestore({
    projectId: env.GOOGLE_CLOUD_PROJECT ?? (env.FIRESTORE_EMULATOR_HOST ? 'demo-talent' : undefined),
    databaseId: env.FIRESTORE_DATABASE_ID ?? '(default)',
    ignoreUndefinedProperties: true,
  })
}

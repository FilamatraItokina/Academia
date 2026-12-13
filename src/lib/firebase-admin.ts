import fs from 'node:fs';
import { cert, initializeApp, getApps, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

const configUrl = new URL('../../firebase-applet-config.json', import.meta.url);
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID?.trim() || 'academia-local';

if (fs.existsSync(configUrl)) {
  const parsed = JSON.parse(fs.readFileSync(configUrl, 'utf8')) as { projectId?: string };
  if (parsed.projectId) {
    firebaseProjectId = parsed.projectId;
  }
}

const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
let serviceAccount: ServiceAccount | undefined;

if (serviceAccountJson) {
  try {
    serviceAccount = JSON.parse(serviceAccountJson) as ServiceAccount;
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.');
  }
  if (
    serviceAccount.projectId !== firebaseProjectId &&
    (serviceAccount as ServiceAccount & { project_id?: string }).project_id !== firebaseProjectId
  ) {
    throw new Error(
      'Firebase Admin service account project does not match the configured Firebase project.'
    );
  }
}

// Cloud Run (managed GCP runtime) and single-PC mode do not require a static service account JSON secret.
const isManagedCloudRun = Boolean(process.env.K_SERVICE);
if (
  process.env.NODE_ENV === 'production' &&
  process.env.LOCAL_SINGLE_PC_MODE !== 'true' &&
  !isManagedCloudRun &&
  !serviceAccount
) {
  throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is required in production.');
}

let resolvedAdminAuth: Auth | null = null;
try {
  if (!getApps().length) {
    initializeApp({
      projectId: firebaseProjectId,
      ...(serviceAccount ? { credential: cert(serviceAccount) } : {}),
    });
  }
  resolvedAdminAuth = getAuth();
} catch (error) {
  if (process.env.LOCAL_SINGLE_PC_MODE !== 'true') {
    throw error;
  }
}

export const adminAuth = resolvedAdminAuth;

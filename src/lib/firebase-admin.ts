import fs from 'node:fs';
import { cert, initializeApp, getApps, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const firebaseConfig = JSON.parse(
  fs.readFileSync(new URL('../../firebase-applet-config.json', import.meta.url), 'utf8')
) as { projectId: string };

const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
let serviceAccount: ServiceAccount | undefined;

if (serviceAccountJson) {
  try {
    serviceAccount = JSON.parse(serviceAccountJson) as ServiceAccount;
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.');
  }
  if (serviceAccount.projectId !== firebaseConfig.projectId &&
      (serviceAccount as ServiceAccount & { project_id?: string }).project_id !== firebaseConfig.projectId) {
    throw new Error('Firebase Admin service account project does not match the configured Firebase project.');
  }
}

// The single-PC mode only verifies Firebase ID tokens; it never calls privileged Admin APIs.
if (
  process.env.NODE_ENV === 'production' &&
  process.env.LOCAL_SINGLE_PC_MODE !== 'true' &&
  !serviceAccount
) {
  throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is required in production.');
}

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
    ...(serviceAccount ? { credential: cert(serviceAccount) } : {}),
  });
}

export const adminAuth = getAuth();

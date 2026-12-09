import { initializeApp, getApps, getApp, cert, type AppOptions } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

function cleanEnvValue(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

export const FIREBASE_PROJECT_ID =
  cleanEnvValue(process.env.FIREBASE_PROJECT_ID) || firebaseConfig.projectId;

let hasServiceAccountCredentials = false;
let initWarning: string | null = null;

function buildAdminAppOptions(): AppOptions {
  const options: AppOptions = {
    projectId: FIREBASE_PROJECT_ID,
  };

  const serviceAccountJson = cleanEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (serviceAccountJson && serviceAccountJson.startsWith('{')) {
    try {
      const parsed = JSON.parse(serviceAccountJson);
      if (parsed.client_email && parsed.private_key) {
        hasServiceAccountCredentials = true;
        return {
          ...options,
          projectId: cleanEnvValue(parsed.project_id) || FIREBASE_PROJECT_ID,
          credential: cert({
            projectId: cleanEnvValue(parsed.project_id) || FIREBASE_PROJECT_ID,
            clientEmail: String(parsed.client_email),
            privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
          }),
        };
      }
    } catch (err: any) {
      initWarning = `FIREBASE_SERVICE_ACCOUNT_JSON invalid (${err?.message || 'parse error'}); using public X.509 token verification.`;
    }
  }

  const clientEmail = cleanEnvValue(process.env.FIREBASE_CLIENT_EMAIL);
  const privateKey = cleanEnvValue(process.env.FIREBASE_PRIVATE_KEY);
  if (clientEmail && privateKey) {
    hasServiceAccountCredentials = true;
    return {
      ...options,
      credential: cert({
        projectId: FIREBASE_PROJECT_ID,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'),
      }),
    };
  }

  return options;
}

const adminApp = getApps().length ? getApp() : initializeApp(buildAdminAppOptions());

export const adminAuth = getAuth(adminApp);

export function getFirebaseAdminStatus() {
  return {
    projectId: FIREBASE_PROJECT_ID,
    clientProjectId: firebaseConfig.projectId,
    projectIdMismatch: FIREBASE_PROJECT_ID !== firebaseConfig.projectId,
    initialized: getApps().length > 0,
    hasServiceAccountCredentials,
    warning: initWarning,
  };
}

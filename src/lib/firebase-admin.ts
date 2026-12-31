/**
 * Firebase Admin SDK is permanently disabled.
 * MADECC GROUP uses Neon PostgreSQL exclusively for all authentication, roles, and sessions.
 */

export const FIREBASE_PROJECT_ID = '';

export const adminAuth = {
  async verifyIdToken(): Promise<never> {
    throw new Error('Firebase Authentication is disabled. Only Neon PostgreSQL sessions are permitted.');
  },
};

export function getFirebaseAdminStatus() {
  return {
    projectId: '',
    clientProjectId: '',
    projectIdMismatch: false,
    initialized: false,
    hasServiceAccountCredentials: false,
    warning: 'Firebase Authentication is permanently disabled; using Neon PostgreSQL exclusively.',
  };
}

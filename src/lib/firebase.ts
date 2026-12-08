import type { Auth, GoogleAuthProvider } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let cachedAuth: Auth | null = null;
let cachedGoogleProvider: GoogleAuthProvider | null = null;

// Hold active bearer token strictly in JS memory (never written to localStorage/sessionStorage).
// Page reloads persist through the server's HttpOnly; Secure; SameSite=None; Partitioned session cookie
// and Firebase Auth's IndexedDB session refresh.
let inMemoryAuthToken: string | null = null;

const FIREBASE_SESSION_HINT_KEY = 'madecc_fb_session_hint';
const LEGACY_TOKEN_KEYS = [
  'madecc_auth_token',
  'madecc_is_admin_user',
  'admin_token',
  'reviewer_token',
  'token',
];

const JWT_SHAPE_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function isValidTokenShape(candidate: string): boolean {
  return (
    candidate.startsWith('MADECC_AUTH_') ||
    candidate.startsWith('META_REVIEWER_SESSION:') ||
    JWT_SHAPE_REGEX.test(candidate)
  );
}

function clearLegacyBrowserTokenStorage(): void {
  try {
    if (typeof window === 'undefined') return;
    for (const key of LEGACY_TOKEN_KEYS) {
      try {
        window.localStorage?.removeItem(key);
      } catch (_) {}
      try {
        window.sessionStorage?.removeItem(key);
      } catch (_) {}
    }
  } catch (_) {}
}

export async function getFirebaseAuth(): Promise<Auth> {
  if (cachedAuth) return cachedAuth;
  const [{ initializeApp, getApps, getApp }, { getAuth }] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
  ]);
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export async function getGoogleAuthProvider(): Promise<GoogleAuthProvider> {
  if (cachedGoogleProvider) return cachedGoogleProvider;
  const { GoogleAuthProvider } = await import('firebase/auth');
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  cachedGoogleProvider = provider;
  return cachedGoogleProvider;
}

export function setFirebaseSessionHint(active: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (active) {
      window.localStorage?.setItem(FIREBASE_SESSION_HINT_KEY, '1');
    } else {
      window.localStorage?.removeItem(FIREBASE_SESSION_HINT_KEY);
    }
  } catch (_) {}
}

export function hasStoredFirebaseUserHint(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    if (window.localStorage.getItem(FIREBASE_SESSION_HINT_KEY) === '1') {
      return true;
    }
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('firebase:authUser:')) {
        return true;
      }
    }
  } catch (_) {}
  return false;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setStoredAuthToken(token: string | null): void {
  if (token && typeof token === 'string') {
    const trimmed = token.trim();
    inMemoryAuthToken = trimmed && isValidTokenShape(trimmed) ? trimmed : null;
  } else {
    inMemoryAuthToken = null;
  }
  // Always scrub any legacy browser-storage token keys
  clearLegacyBrowserTokenStorage();
}

export function formatFirebaseAuthError(error: any): string {
  const code = typeof error?.code === 'string' ? error.code : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing authentication.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Please close extra popups and try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and click Continue with Google again.';
    case 'auth/unauthorized-domain':
      return `This domain (${host || 'current host'}) is not yet authorized for Google Sign-In. Add "${host || 'your domain'}" under Firebase Console → Authentication → Settings → Authorized domains (project: ${firebaseConfig.projectId}).`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in the Firebase project. Enable the Google provider in Firebase Console → Authentication → Sign-in method.';
    case 'auth/network-request-failed':
      return 'Unable to reach Google authentication servers. Please verify your internet connection and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled by the administrator.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/internal-error':
      return 'Google sign-in encountered a browser error. Please allow popups for this site or open the app in a direct browser tab and try again.';
    default:
      return typeof error?.message === 'string' && error.message.trim()
        ? error.message
        : 'Google sign-in failed. Please try again.';
  }
}

async function parseJsonSafely(response: Response): Promise<any> {
  const rawText = await response.text();
  if (!rawText) return null;
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

export interface GoogleAdminLoginResult {
  user: any;
  token: string;
  provider: string;
  emailVerified: boolean;
}

/**
 * Exchanges a verified Firebase Google ID token for an authoritative server-side
 * Neon PostgreSQL session + HttpOnly/Secure/SameSite=None/Partitioned cookie.
 */
export async function exchangeGoogleIdTokenForAdminSession(
  idToken: string
): Promise<GoogleAdminLoginResult> {
  const response = await fetch('/api/auth/google-admin-login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({}),
  });

  const data = await parseJsonSafely(response);
  if (!data) {
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(
        'Authentication server is temporarily unavailable. Please wait a moment and try again.'
      );
    }
    throw new Error(
      `Unexpected authentication response (HTTP ${response.status}). Please refresh and try again.`
    );
  }

  if (!response.ok || !data.success || !data.user) {
    const err = new Error(
      data.error || 'Could not verify your Google account with the server.'
    ) as Error & { code?: string; status?: number };
    err.code = data.code;
    err.status = response.status;
    throw err;
  }

  if (data.token) {
    setStoredAuthToken(data.token);
  }
  setFirebaseSessionHint(true);

  return {
    user: data.user,
    token: data.token || '',
    provider: data.provider || 'google.com',
    emailVerified: data.emailVerified === true,
  };
}

/**
 * Initiates genuine Google OAuth popup authentication via Firebase Auth and
 * verifies the resulting ID token cryptographically on the server.
 */
export async function signInWithGoogleAdmin(): Promise<GoogleAdminLoginResult> {
  const [firebaseAuth, provider, { signInWithPopup, signOut }] = await Promise.all([
    getFirebaseAuth(),
    getGoogleAuthProvider(),
    import('firebase/auth'),
  ]);

  let cred;
  try {
    cred = await signInWithPopup(firebaseAuth, provider);
  } catch (popupErr: any) {
    throw new Error(formatFirebaseAuthError(popupErr));
  }

  try {
    const idToken = await cred.user.getIdToken(true);
    return await exchangeGoogleIdTokenForAdminSession(idToken);
  } catch (verifyErr: any) {
    // If the authenticated Google account lacks admin privileges or fails verification,
    // sign out immediately so the user can cleanly pick the authorized admin Google account.
    if (verifyErr?.status === 403 || verifyErr?.code === 'ADMIN_ACCESS_DENIED') {
      setStoredAuthToken(null);
      setFirebaseSessionHint(false);
      await signOut(firebaseAuth).catch(() => {});
    }
    throw verifyErr;
  }
}

export async function logoutUser(userEmail?: string, userUid?: string): Promise<void> {
  // 1. Notify backend for session revocation, audit logging & clearing HttpOnly cookies
  try {
    const token = await getAuthToken();
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ email: userEmail, uid: userUid }),
    }).catch(() => {});
  } catch {
    // Non-blocking
  }

  // 2. Firebase sign out (only load Firebase SDK if previously initialized or a session hint exists)
  try {
    if (cachedAuth || hasStoredFirebaseUserHint()) {
      const [firebaseAuth, { signOut }] = await Promise.all([
        getFirebaseAuth(),
        import('firebase/auth'),
      ]);
      await signOut(firebaseAuth);
    }
  } catch (err) {
    console.warn('Firebase signOut notice:', err);
  }

  // 3. Clear in-memory token, non-secret session hint, and any legacy residual browser keys
  setStoredAuthToken(null);
  setFirebaseSessionHint(false);
}

export async function getAuthToken(): Promise<string | null> {
  if (inMemoryAuthToken && isValidTokenShape(inMemoryAuthToken)) {
    return inMemoryAuthToken;
  }

  try {
    if (cachedAuth?.currentUser) {
      const token = await cachedAuth.currentUser.getIdToken();
      if (token) return token;
    } else if (hasStoredFirebaseUserHint()) {
      const firebaseAuth = await getFirebaseAuth();
      if (firebaseAuth.currentUser) {
        const token = await firebaseAuth.currentUser.getIdToken();
        if (token) return token;
      }
    }
  } catch (err) {
    console.warn('Could not retrieve Firebase getIdToken:', err);
  }

  return null;
}

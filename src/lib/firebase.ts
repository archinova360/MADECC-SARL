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

export interface AuthDiagnosticsSnapshot {
  firebaseProjectId: string;
  clientProjectId?: string;
  projectIdMismatch?: boolean;
  adminSdkInitialized: boolean;
  hasServiceAccountCredentials: boolean;
  googleAuthEnabled: boolean;
  adminKeyEnabled: boolean;
  databaseConnected: boolean;
  authSessionsTableReady: boolean;
  requestHost: string;
  isHttpsRequest: boolean;
  authorizedDomainHint: string;
}

const GOOGLE_REDIRECT_PENDING_KEY = 'madecc_google_redirect_pending';

function createTaggedAuthError(
  message: string,
  extra?: { code?: string; status?: number; canFallbackRedirect?: boolean }
): Error & { code?: string; status?: number; canFallbackRedirect?: boolean } {
  const err = new Error(message) as Error & {
    code?: string;
    status?: number;
    canFallbackRedirect?: boolean;
  };
  if (extra?.code) err.code = extra.code;
  if (typeof extra?.status === 'number') err.status = extra.status;
  if (extra?.canFallbackRedirect) err.canFallbackRedirect = true;
  return err;
}

export async function fetchAuthDiagnostics(): Promise<AuthDiagnosticsSnapshot | null> {
  try {
    const res = await fetch('/api/auth/diagnostics', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const data = await parseJsonSafely(res);
    return res.ok && data?.success ? (data as AuthDiagnosticsSnapshot) : null;
  } catch {
    return null;
  }
}

function extractReadableServerAuthError(data: any, status: number): string | null {
  if (!data || typeof data !== 'object') return null;

  const rawError = typeof data.error === 'string' ? data.error.trim() : '';
  const rawMessage = typeof data.message === 'string' ? data.message.trim() : '';
  const rawErrorMessage = typeof data.errorMessage === 'string' ? data.errorMessage.trim() : '';
  const rawDetail = typeof data.detail === 'string' ? data.detail.trim() : '';

  // Prefer human-readable message when `error` is an ALL_CAPS machine code (e.g. ACCESS_BLOCKED, RATE_LIMIT_EXCEEDED)
  if (rawMessage && (!rawError || /^[A-Z0-9_]+$/.test(rawError))) {
    return rawMessage;
  }
  if (rawError) return rawError;
  if (rawMessage) return rawMessage;
  if (rawErrorMessage) {
    if (/timed out/i.test(rawErrorMessage)) {
      return `Authentication server timed out (HTTP ${status}). Please try again now that the server has warmed up.`;
    }
    return `Server error (HTTP ${status}): ${rawErrorMessage}`;
  }
  if (rawDetail) return rawDetail;
  return null;
}

/**
 * Exchanges a verified Firebase ID token (Google OAuth or verified Email/Password)
 * for an authoritative server-side Neon PostgreSQL session + HttpOnly/Secure/SameSite=None/Partitioned cookie.
 */
export async function exchangeGoogleIdTokenForAdminSession(
  idToken: string,
  endpoint: '/api/auth/google-admin-login' | '/api/auth/firebase-admin-login' = '/api/auth/firebase-admin-login'
): Promise<GoogleAdminLoginResult> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ idToken }),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (networkErr: any) {
    if (timeoutId) clearTimeout(timeoutId);
    if (networkErr?.name === 'AbortError') {
      throw createTaggedAuthError(
        'Server verification timed out while contacting the backend. Please click Continue with Google again.',
        { code: 'AUTH_REQUEST_TIMEOUT', status: 504 }
      );
    }
    throw createTaggedAuthError(
      'Unable to reach the authentication server. Please check your connection and try again.',
      { code: 'AUTH_NETWORK_ERROR' }
    );
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const data = await parseJsonSafely(response);
  if (!data) {
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw createTaggedAuthError(
        `Authentication server is temporarily unavailable (HTTP ${response.status}). Please wait a moment and try again.`,
        { status: response.status, code: 'AUTH_SERVER_UNAVAILABLE' }
      );
    }
    throw createTaggedAuthError(
      `Unexpected authentication response (HTTP ${response.status}). Please refresh and try again.`,
      { status: response.status, code: 'UNEXPECTED_AUTH_RESPONSE' }
    );
  }

  if (!response.ok || !data.success || !data.user) {
    const extracted = extractReadableServerAuthError(data, response.status);
    if (extracted) {
      throw createTaggedAuthError(extracted, {
        code: typeof data.code === 'string' ? data.code : undefined,
        status: response.status,
      });
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw createTaggedAuthError(
        `Authentication gateway returned HTTP ${response.status}. Please retry sign-in.`,
        { code: 'AUTH_SERVER_UNAVAILABLE', status: response.status }
      );
    }
    throw createTaggedAuthError(
      `Server could not complete session verification (HTTP ${response.status}). Please refresh and try again.`,
      { code: typeof data.code === 'string' ? data.code : 'AUTH_VERIFY_FAILED', status: response.status }
    );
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
 * Initiates Google OAuth via Firebase Auth popup (or redirect fallback for mobile/iframe/popup-blocked browsers)
 * and exchanges the resulting ID token for an authoritative Neon DB session cookie.
 */
export async function signInWithGoogleAdmin(options?: {
  useRedirect?: boolean;
}): Promise<GoogleAdminLoginResult> {
  const [firebaseAuth, provider, { signInWithPopup, signInWithRedirect, signOut }] = await Promise.all([
    getFirebaseAuth(),
    getGoogleAuthProvider(),
    import('firebase/auth'),
  ]);

  if (options?.useRedirect) {
    try {
      window.sessionStorage?.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
    } catch {}
    await signInWithRedirect(firebaseAuth, provider);
    // Browser will navigate away; return never-resolving promise cleanly if synchronous continuation occurs
    return new Promise(() => {});
  }

  let cred;
  try {
    cred = await signInWithPopup(firebaseAuth, provider);
  } catch (popupErr: any) {
    const rawCode = typeof popupErr?.code === 'string' ? popupErr.code : '';
    const isPopupIssue =
      rawCode === 'auth/popup-blocked' ||
      rawCode === 'auth/cancelled-popup-request' ||
      rawCode === 'auth/internal-error' ||
      rawCode === 'auth/operation-not-supported-in-this-environment';
    throw createTaggedAuthError(formatFirebaseAuthError(popupErr), {
      code: rawCode || undefined,
      canFallbackRedirect: isPopupIssue,
    });
  }

  try {
    const idToken = await cred.user.getIdToken(true);
    return await exchangeGoogleIdTokenForAdminSession(idToken, '/api/auth/google-admin-login');
  } catch (verifyErr: any) {
    if (verifyErr?.status === 403 || verifyErr?.code === 'ADMIN_ACCESS_DENIED') {
      setStoredAuthToken(null);
      setFirebaseSessionHint(false);
      await signOut(firebaseAuth).catch(() => {});
    }
    throw verifyErr;
  }
}

/**
 * Completes a pending Google signInWithRedirect() flow on page load (Netlify mobile / popup-blocked fallback).
 */
export async function completeGoogleRedirectSignIn(): Promise<{
  result: GoogleAdminLoginResult | null;
  error?: { message: string; code?: string } | null;
}> {
  let hasPendingRedirect = false;
  try {
    hasPendingRedirect = window.sessionStorage?.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
  } catch {}

  if (!hasPendingRedirect && !hasStoredFirebaseUserHint()) {
    return { result: null, error: null };
  }

  try {
    const [firebaseAuth, { getRedirectResult, signOut }] = await Promise.all([
      getFirebaseAuth(),
      import('firebase/auth'),
    ]);
    const cred = await getRedirectResult(firebaseAuth);
    try {
      window.sessionStorage?.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    } catch {}
    if (!cred?.user) {
      return { result: null, error: null };
    }
    try {
      const idToken = await cred.user.getIdToken(true);
      const result = await exchangeGoogleIdTokenForAdminSession(idToken, '/api/auth/firebase-admin-login');
      return { result, error: null };
    } catch (verifyErr: any) {
      if (verifyErr?.status === 403 || verifyErr?.code === 'ADMIN_ACCESS_DENIED') {
        setStoredAuthToken(null);
        setFirebaseSessionHint(false);
        await signOut(firebaseAuth).catch(() => {});
      }
      return {
        result: null,
        error: {
          message: verifyErr?.message || 'Google redirect verification failed.',
          code: verifyErr?.code,
        },
      };
    }
  } catch (err: any) {
    try {
      window.sessionStorage?.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    } catch {}
    return {
      result: null,
      error: {
        message: formatFirebaseAuthError(err),
        code: typeof err?.code === 'string' ? err.code : undefined,
      },
    };
  }
}

/**
 * Signs in with Firebase Email & Password and mints an authoritative Neon DB HttpOnly session cookie.
 */
export async function signInWithEmailAdmin(
  email: string,
  password: string
): Promise<GoogleAdminLoginResult> {
  const [firebaseAuth, { signInWithEmailAndPassword, signOut }] = await Promise.all([
    getFirebaseAuth(),
    import('firebase/auth'),
  ]);

  let cred;
  try {
    cred = await signInWithEmailAndPassword(firebaseAuth, email, password);
  } catch (fbErr: any) {
    const code = typeof fbErr?.code === 'string' ? fbErr.code : '';
    let msg = formatFirebaseAuthError(fbErr);
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      msg = 'Invalid email address or password. Verify your Firebase account credentials or use Continue with Google.';
    }
    throw createTaggedAuthError(msg, { code: code || undefined });
  }

  try {
    const idToken = await cred.user.getIdToken(true);
    return await exchangeGoogleIdTokenForAdminSession(idToken, '/api/auth/firebase-admin-login');
  } catch (verifyErr: any) {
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

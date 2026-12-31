/**
 * Neon PostgreSQL In-Memory Session Helper (Firebase Auth completely removed).
 *
 * All authentication, password verification (Argon2id), role resolution, and sessions
 * are handled exclusively by the server and Neon PostgreSQL using HttpOnly cookies
 * (and an optional in-memory token held strictly in JS memory — never localStorage/sessionStorage).
 */

let inMemoryAuthToken: string | null = null;

const LEGACY_TOKEN_KEYS = [
  'madecc_auth_token',
  'madecc_is_admin_user',
  'admin_token',
  'reviewer_token',
  'token',
  'madecc_fb_session_hint',
  'madecc_google_redirect_pending',
];

function clearLegacyBrowserTokenStorage(): void {
  try {
    if (typeof window === 'undefined') return;
    for (const key of LEGACY_TOKEN_KEYS) {
      try {
        window.localStorage?.removeItem(key);
      } catch {}
      try {
        window.sessionStorage?.removeItem(key);
      } catch {}
    }
    if (window.localStorage) {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('firebase:')) toRemove.push(k);
      }
      for (const k of toRemove) {
        try {
          window.localStorage.removeItem(k);
        } catch {}
      }
    }
  } catch {}
}

function isValidSessionTokenShape(candidate: string): boolean {
  return candidate.startsWith('MADECC_AUTH_') || candidate.length >= 24;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setStoredAuthToken(token: string | null): void {
  if (token && typeof token === 'string') {
    const trimmed = token.trim();
    inMemoryAuthToken = trimmed && isValidSessionTokenShape(trimmed) ? trimmed : null;
  } else {
    inMemoryAuthToken = null;
  }
  clearLegacyBrowserTokenStorage();
}

export async function getAuthToken(): Promise<string | null> {
  return inMemoryAuthToken;
}

export interface AuthDiagnosticsSnapshot {
  authProvider: 'neon_postgresql';
  firebaseDisabled: boolean;
  adminKeyEnabled: boolean;
  databaseConnected: boolean;
  authSessionsTableReady: boolean;
  claimingOpen?: boolean;
  bootstrapConfigured?: boolean;
  requestHost: string;
  isHttpsRequest: boolean;
}

export async function fetchAuthDiagnostics(): Promise<AuthDiagnosticsSnapshot | null> {
  try {
    const res = await fetch('/api/auth/diagnostics', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => null);
    return res.ok && data?.success ? (data as AuthDiagnosticsSnapshot) : null;
  } catch {
    return null;
  }
}

export interface NeonLoginResult {
  user: any;
  token: string;
  access?: any;
  redirectPath?: string;
}

/**
 * Authenticates directly against Neon PostgreSQL (/api/enterprise-auth/login) using Argon2id.
 * Firebase Auth is completely disabled.
 */
export async function signInWithNeonEmail(
  email: string,
  password: string
): Promise<NeonLoginResult> {
  const response = await fetch('/api/enterprise-auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'fetch',
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = await response.json().catch(() => null);
  if (!data) {
    throw new Error(
      `Authentication server returned an unexpected response (HTTP ${response.status}). Ensure Neon PostgreSQL (DATABASE_URL) is configured.`
    );
  }
  if (!response.ok || !data.success || !data.user) {
    throw new Error(
      data.error ||
        'Invalid email address or password. Sign in uses your Neon PostgreSQL account credentials.'
    );
  }

  if (data.sessionToken) {
    setStoredAuthToken(data.sessionToken);
  }

  return {
    user: data.user,
    token: data.sessionToken || '',
    access: data.access,
    redirectPath: data.redirectPath,
  };
}

export async function logoutUser(userEmail?: string, userUid?: string): Promise<void> {
  const token = inMemoryAuthToken;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'fetch',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  await Promise.allSettled([
    fetch('/api/enterprise-auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers,
    }),
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ email: userEmail, uid: userUid }),
    }),
  ]);

  setStoredAuthToken(null);
}

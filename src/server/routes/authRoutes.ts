import crypto from 'crypto';
import express from 'express';
import {
  DEFAULT_PRIMARY_ADMIN_EMAIL,
  getOrCreateUser,
  isAuthorizedAdminEmail,
  requireAuth,
  requireAdmin,
  requirePrimaryAdmin,
  requireStaffOrAdmin,
} from '../../middleware/auth.ts';
import { db } from '../../db/index.ts';
import { users, userSyncData } from '../../db/schema.ts';
import { eq, desc, and } from 'drizzle-orm';
import { reviewerCredentials } from '../../db/schema.ts';
import { logAudit } from '../../lib/audit.ts';
import { sendNotificationEmail, sendEmail } from '../../lib/email.ts';
import {
  createDatabaseSession,
  revokeDatabaseSession,
  validateDatabaseSession,
  getAuthSessionHealth,
} from '../../lib/sessionService.ts';
import { getFirebaseAdminStatus, FIREBASE_PROJECT_ID } from '../../lib/firebase-admin.ts';
import { recordAuthSecurityEvent } from '../securityMonitorService.ts';
import {
  PRIMARY_ADMIN_EMAIL,
  listAuthorizedStaffEmails,
  createAuthorizedStaffEmail,
  updateAuthorizedStaffEmail,
  deleteAuthorizedStaffEmail,
  findAuthorizedStaffEmailById,
  resolveAuthorizedLoginEmail,
  touchAuthorizedStaffLastLogin,
  isValidEmailFormat,
  normalizeEmail,
  type AuthorizedLoginEmailRecord,
} from '../../lib/authorizedEmailsService.ts';

const MIN_ADMIN_KEY_LENGTH = 16;

function getConfiguredAdminAccessKey(): string | null {
  const raw = (process.env.ADMIN_ACCESS_KEY || '').trim();
  if (
    !raw ||
    raw.length < MIN_ADMIN_KEY_LENGTH ||
    raw.toLowerCase().startsWith('your_') ||
    raw.toLowerCase().includes('change_me')
  ) {
    return null;
  }
  return raw;
}

function constantTimeSecretMatch(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function getPrimaryAdminEmail(): string {
  return DEFAULT_PRIMARY_ADMIN_EMAIL;
}

function isHttpsRequest(req: express.Request): boolean {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production');
}

function getSessionCookieOptions(req: express.Request, maxAge?: number): express.CookieOptions {
  const isHttps = isHttpsRequest(req);
  const opts: express.CookieOptions & { partitioned?: boolean } = {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    ...(isHttps ? { partitioned: true } : {}),
    ...(typeof maxAge === 'number' ? { maxAge } : {}),
  };
  return opts;
}

const JWT_SHAPE_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSafePortalUrl(req: express.Request): string {
  const candidates = [
    process.env.VITE_PUBLIC_SITE_URL,
    process.env.PUBLIC_APP_URL,
    process.env.URL,
    process.env.APP_URL,
    typeof req.headers.origin === 'string' ? req.headers.origin : '',
  ];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // ignore invalid URL
    }
  }
  return 'https://madeccgroup.online';
}

function parseOptionalExpiresAt(raw: unknown): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error('Invalid expiration date format.');
    }
    return parsed;
  }
  throw new Error('Invalid expiration date format.');
}

function formatRoleLabel(role: string): string {
  return role === 'social_media_reviewer' ? 'Social Media Reviewer' : 'Staff Member';
}

function formatSubRoleLabel(subRole: string): string {
  switch (subRole) {
    case 'BUSINESS_ADMIN':
      return 'Business & Operations Admin';
    case 'LEGAL_REVIEWER':
      return 'Legal & Compliance Reviewer';
    case 'STANDARD':
      return 'Standard Staff';
    case 'CONTENT_ADMIN':
    default:
      return 'Content & CMS Admin';
  }
}

function serializeAuthorizedEmail(rec: AuthorizedLoginEmailRecord) {
  const now = Date.now();
  const isExpired = Boolean(rec.expiresAt && rec.expiresAt.getTime() <= now);
  const effectiveStatus = !rec.isActive ? 'suspended' : isExpired ? 'expired' : 'active';
  return {
    id: rec.id,
    email: rec.email,
    fullName: rec.fullName,
    department: rec.department,
    jobTitle: rec.jobTitle,
    role: rec.role,
    adminRole: rec.adminRole,
    notes: rec.notes,
    isActive: rec.isActive,
    isExpired,
    status: effectiveStatus,
    expiresAt: rec.expiresAt ? rec.expiresAt.toISOString() : null,
    assignedBy: rec.assignedBy,
    lastLoginAt: rec.lastLoginAt ? rec.lastLoginAt.toISOString() : null,
    revokedAt: rec.revokedAt ? rec.revokedAt.toISOString() : null,
    createdAt: rec.createdAt.toISOString(),
    updatedAt: rec.updatedAt.toISOString(),
  };
}

async function dispatchStaffGoogleInvite(
  record: AuthorizedLoginEmailRecord,
  req: express.Request
): Promise<{ sent: boolean; note: string }> {
  const portalUrl = resolveSafePortalUrl(req);
  const roleLabel = formatRoleLabel(record.role);
  const scopeLabel = formatSubRoleLabel(record.adminRole);
  const expiryText = record.expiresAt
    ? record.expiresAt.toUTCString()
    : 'No expiration date (active until revoked)';

  const subject = 'MADECC GROUP — Your Staff Google Login Access Has Been Assigned';
  const text = [
    `Hello ${record.fullName},`,
    '',
    'The MADECC GROUP administrator has authorized your Google account to sign in to the MADECC GROUP portal.',
    '',
    `Assigned Google Email: ${record.email}`,
    `Portal Role: ${roleLabel}`,
    `Access Scope: ${scopeLabel}`,
    record.department ? `Department: ${record.department}` : null,
    record.jobTitle ? `Job Title: ${record.jobTitle}` : null,
    `Access Validity: ${expiryText}`,
    '',
    'How to Sign In:',
    `1. Open ${portalUrl}`,
    '2. Click "Sign In" or open the Admin Portal.',
    `3. Click "Continue with Google" and select ${record.email}.`,
    '',
    'Important Security Note: Only your verified Google account above is permitted. No password is needed.',
    'If you did not expect this access, please reply to this message or contact the MADECC GROUP administration desk.',
    '',
    'MADECC GROUP • Administration Security',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const safeName = escapeHtml(record.fullName);
  const safeEmail = escapeHtml(record.email);
  const safeRole = escapeHtml(roleLabel);
  const safeScope = escapeHtml(scopeLabel);
  const safeDept = record.department ? escapeHtml(record.department) : '';
  const safeTitle = record.jobTitle ? escapeHtml(record.jobTitle) : '';
  const safeExpiry = escapeHtml(expiryText);
  const safePortalUrl = escapeHtml(portalUrl);

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 14px; background-color: #ffffff;">
      <div style="border-bottom: 3px solid #f59e0b; padding-bottom: 14px; margin-bottom: 20px;">
        <p style="margin: 0; font-size: 11px; font-weight: bold; letter-spacing: 0.08em; text-transform: uppercase; color: #b45309;">MADECC GROUP</p>
        <h2 style="margin: 6px 0 0 0; font-size: 20px; color: #0f172a;">Staff Google Login Access Assigned</h2>
      </div>
      <p style="font-size: 14px; line-height: 1.6;">Hello <strong>${safeName}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6; color: #334155;">
        The MADECC GROUP administrator has authorized your Google email address to sign in to the Admin Portal.
      </p>
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #f59e0b; border-radius: 8px; padding: 16px; margin: 18px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>Assigned Google Email:</strong> <span style="font-family: monospace; color: #0f172a;">${safeEmail}</span></div>
        <div><strong>Portal Role:</strong> ${safeRole}</div>
        <div><strong>Access Scope:</strong> ${safeScope}</div>
        ${safeDept ? `<div><strong>Department:</strong> ${safeDept}</div>` : ''}
        ${safeTitle ? `<div><strong>Job Title:</strong> ${safeTitle}</div>` : ''}
        <div><strong>Access Validity:</strong> ${safeExpiry}</div>
      </div>
      <p style="font-size: 13px; font-weight: bold; color: #0f172a; margin-bottom: 6px;">How to sign in:</p>
      <ol style="font-size: 13px; line-height: 1.7; color: #334155; padding-left: 20px; margin-top: 0;">
        <li>Visit <a href="${safePortalUrl}" style="color: #b45309;">${safePortalUrl}</a></li>
        <li>Click <strong>Sign In</strong> or navigate to the portal login screen.</li>
        <li>Click <strong>Continue with Google</strong> and choose <strong>${safeEmail}</strong>.</li>
      </ol>
      <div style="margin: 22px 0; text-align: center;">
        <a href="${safePortalUrl}" style="display: inline-block; background-color: #f59e0b; color: #0f172a; font-weight: bold; font-size: 13px; padding: 11px 22px; border-radius: 8px; text-decoration: none;">Open MADECC Portal</a>
      </div>
      <p style="font-size: 12px; color: #64748b; line-height: 1.5;">
        This access is verified exclusively through Google OAuth and can be suspended or revoked at any time by the administrator.
      </p>
      <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">MADECC GROUP &bull; Authorized Staff Access Notification</p>
    </div>
  `;

  try {
    const sent = await sendEmail(record.email, subject, text, html, { replyTo: PRIMARY_ADMIN_EMAIL });
    return sent
      ? { sent: true, note: `Sign-in instructions emailed to ${record.email}.` }
      : { sent: false, note: 'Email saved, but SMTP is not configured or failed to deliver the invite email.' };
  } catch {
    return { sent: false, note: 'Email saved, but SMTP invite delivery failed.' };
  }
}

export function setupAuthRoutes(app: express.Express) {
  // --- AUTH ENDPOINTS ---
  // ==========================================

  // Public non-sensitive authentication provider readiness endpoint
  app.get('/api/auth/google-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      googleAuthEnabled: true,
      provider: 'google.com',
      adminKeyEnabled: Boolean(getConfiguredAdminAccessKey()),
    });
  });

  // Strictly non-secret authentication diagnostics for production troubleshooting (Netlify / Vercel / cPanel)
  app.get('/api/auth/diagnostics', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const [fbStatus, dbHealth] = await Promise.all([
        Promise.resolve(getFirebaseAdminStatus()),
        getAuthSessionHealth(),
      ]);
      const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      res.json({
        success: true,
        firebaseProjectId: fbStatus.projectId,
        clientProjectId: fbStatus.clientProjectId,
        projectIdMismatch: fbStatus.projectIdMismatch,
        adminSdkInitialized: fbStatus.initialized,
        hasServiceAccountCredentials: fbStatus.hasServiceAccountCredentials,
        googleAuthEnabled: true,
        adminKeyEnabled: Boolean(getConfiguredAdminAccessKey()),
        databaseConnected: dbHealth.databaseConnected,
        authSessionsTableReady: dbHealth.authSessionsTableReady,
        requestHost,
        isHttpsRequest: isHttpsRequest(req),
        authorizedDomainHint: fbStatus.projectIdMismatch
          ? `Server FIREBASE_PROJECT_ID (${fbStatus.projectId}) does not match frontend (${fbStatus.clientProjectId}). Align Netlify env vars to "${fbStatus.clientProjectId}".`
          : requestHost
            ? `Verify "${requestHost.split(':')[0]}" is added in Firebase Console → Authentication → Settings → Authorized domains.`
            : 'Verify your production hostname is added in Firebase Console Authorized domains.',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Unable to inspect authentication diagnostics.',
      });
    }
  });

  function classifyFirebaseVerifyError(verifyErr: any, mode: 'google' | 'firebase'): {
    status: number;
    code: string;
    error: string;
    reasonCode: string;
  } {
    const errCode = typeof verifyErr?.code === 'string' ? verifyErr.code : 'invalid-token';
    const errMsg = typeof verifyErr?.message === 'string' ? verifyErr.message : '';
    const lowerMsg = errMsg.toLowerCase();

    if (errCode === 'auth/id-token-expired') {
      return {
        status: 401,
        code: 'TOKEN_EXPIRED',
        reasonCode: errCode,
        error:
          mode === 'google'
            ? 'Your Google sign-in token expired. Please click Continue with Google again.'
            : 'Your sign-in token expired. Please authenticate again.',
      };
    }

    if (errCode === 'auth/id-token-revoked') {
      return {
        status: 401,
        code: 'TOKEN_REVOKED',
        reasonCode: errCode,
        error: 'Your authentication session was revoked. Please sign in again.',
      };
    }

    if (
      lowerMsg.includes('aud') ||
      lowerMsg.includes('iss') ||
      lowerMsg.includes('project') ||
      lowerMsg.includes('audience')
    ) {
      const fbStatus = getFirebaseAdminStatus();
      return {
        status: 401,
        code: 'FIREBASE_PROJECT_MISMATCH',
        reasonCode: `${errCode}:project-mismatch`,
        error: `Firebase project mismatch during token verification (server="${FIREBASE_PROJECT_ID}", app="${fbStatus.clientProjectId}"). Align Netlify FIREBASE_PROJECT_ID / service account credentials.`,
      };
    }

    if (
      lowerMsg.includes('etimedout') ||
      lowerMsg.includes('econnreset') ||
      lowerMsg.includes('enotfound') ||
      lowerMsg.includes('certificate') ||
      lowerMsg.includes('fetch') ||
      lowerMsg.includes('network')
    ) {
      return {
        status: 503,
        code: 'GOOGLE_CERTS_UNAVAILABLE',
        reasonCode: `${errCode}:upstream-network`,
        error: 'Unable to reach Google public key servers to verify your token right now. Please wait a moment and try again.',
      };
    }

    return {
      status: 401,
      code: mode === 'google' ? 'INVALID_GOOGLE_TOKEN' : 'INVALID_FIREBASE_TOKEN',
      reasonCode: errCode,
      error:
        mode === 'google'
          ? 'Google sign-in could not be verified. Please try again with a genuine Google account.'
          : 'Authentication token could not be verified. Check Firebase project alignment.',
    };
  }

  // Unified Verified Firebase Admin/Staff Login (supports Google OAuth and verified Email/Password ID tokens)
  app.post('/api/auth/firebase-admin-login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      let idToken = '';
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        idToken = authHeader.slice('Bearer '.length).trim();
      } else if (typeof req.body?.idToken === 'string') {
        idToken = req.body.idToken.trim();
      }

      if (!idToken || idToken.length > 8192 || !JWT_SHAPE_REGEX.test(idToken)) {
        return res.status(400).json({
          success: false,
          code: 'MISSING_ID_TOKEN',
          error: 'A valid Firebase authentication token is required.',
        });
      }

      const { adminAuth } = await import('../../lib/firebase-admin.ts');
      let decodedToken: any;
      try {
        decodedToken = await adminAuth.verifyIdToken(idToken);
      } catch (verifyErr: any) {
        const classified = classifyFirebaseVerifyError(verifyErr, 'firebase');
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'INVALID_FIREBASE_ID_TOKEN',
          httpStatus: classified.status,
          reason: `Firebase ID token verification rejected (${classified.reasonCode})`,
        });
        return res.status(classified.status).json({
          success: false,
          code: classified.code,
          error: classified.error,
        });
      }

      const signInProvider = String(decodedToken?.firebase?.sign_in_provider || '');
      if (signInProvider !== 'google.com' && signInProvider !== 'password') {
        return res.status(403).json({
          success: false,
          code: 'UNSUPPORTED_AUTH_PROVIDER',
          error: `Sign-in provider "${signInProvider || 'unknown'}" is not permitted for admin access.`,
        });
      }

      const normalizedEmail =
        typeof decodedToken.email === 'string' ? decodedToken.email.toLowerCase().trim() : '';
      const emailVerified = decodedToken.email_verified === true;

      if (!normalizedEmail) {
        return res.status(403).json({
          success: false,
          code: 'EMAIL_REQUIRED',
          error: 'Authenticated account is missing an email address.',
        });
      }
      if (!emailVerified) {
        return res.status(403).json({
          success: false,
          code: 'EMAIL_NOT_VERIFIED',
          error: 'Please verify your email address in Firebase Authentication or sign in using Google OAuth.',
        });
      }

      const authz = await resolveAuthorizedLoginEmail(normalizedEmail);
      if (!authz.authorized) {
        let denialMessage = `Access denied for ${normalizedEmail}. This account is not authorized to sign in. Please contact the administrator to request staff access.`;
        if (authz.reason === 'SUSPENDED') {
          denialMessage = `Access denied for ${normalizedEmail}. Your staff login access has been suspended by the administrator.`;
        } else if (authz.reason === 'EXPIRED') {
          denialMessage = `Access denied for ${normalizedEmail}. Your assigned staff login access has expired.`;
        }
        void recordAuthSecurityEvent(req, {
          eventCategory: 'RBAC_DENIED',
          threatType: 'FIREBASE_ADMIN_DENIED',
          httpStatus: 403,
          actorEmail: normalizedEmail,
          actorUserId: decodedToken.uid,
          reason: `Rejected Firebase login for ${normalizedEmail} (reason: ${authz.reason || 'NOT_ASSIGNED'})`,
        });
        return res.status(403).json({
          success: false,
          code: authz.reason || 'ADMIN_ACCESS_DENIED',
          email: normalizedEmail,
          error: denialMessage,
        });
      }

      const displayName =
        (!authz.isPrimaryAdmin && authz.fullName) ||
        (typeof decodedToken.name === 'string' && decodedToken.name.trim()) ||
        normalizedEmail.split('@')[0] ||
        (authz.isPrimaryAdmin ? 'MADECC Administrator' : 'MADECC Staff');

      const dbUser = await getOrCreateUser(
        decodedToken.uid,
        normalizedEmail,
        displayName,
        authz.isPrimaryAdmin
          ? { emailVerified: true }
          : {
              emailVerified: true,
              assignedRole: authz.role as 'staff' | 'social_media_reviewer',
              assignedAdminRole: authz.adminRole,
            }
      );

      const allowedRoles = authz.isPrimaryAdmin ? ['admin'] : ['staff', 'social_media_reviewer'];
      if (!dbUser || !allowedRoles.includes(dbUser.role)) {
        return res.status(403).json({
          success: false,
          code: 'ADMIN_ACCESS_DENIED',
          error: 'Access denied. Only authorized administrator and admin-assigned staff accounts may sign in.',
        });
      }

      if (!authz.isPrimaryAdmin) {
        void touchAuthorizedStaffLastLogin(normalizedEmail).catch(() => {});
      }

      const { sessionToken, expiresAt, persistedInDb } = await createDatabaseSession(
        dbUser.uid || decodedToken.uid,
        normalizedEmail,
        dbUser.role
      );

      try {
        await logAudit(
          dbUser.uid || decodedToken.uid,
          normalizedEmail,
          authz.isPrimaryAdmin ? 'ADMIN_FIREBASE_LOGIN' : 'STAFF_FIREBASE_LOGIN',
          `Verified Firebase login (${signInProvider}) succeeded for ${normalizedEmail} (role: ${dbUser.role}, persisted=${persistedInDb})`
        );
      } catch (auditErr) {
        console.warn('[FIREBASE_LOGIN_AUDIT_NOTICE]', auditErr);
      }

      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      res.cookie('madecc_auth_session', sessionToken, getSessionCookieOptions(req, sevenDaysMs));

      return res.json({
        success: true,
        provider: signInProvider,
        emailVerified: true,
        isPrimaryAdmin: authz.isPrimaryAdmin,
        persistedInDb,
        expiresAt: expiresAt.toISOString(),
        token: sessionToken,
        user: dbUser,
      });
    } catch (err: any) {
      console.error('[FIREBASE_ADMIN_LOGIN_ERROR]', err);
      return res.status(500).json({
        success: false,
        code: 'FIREBASE_AUTH_SERVER_ERROR',
        error: 'Unable to complete sign-in right now. Please try again.',
      });
    }
  });

  // Production-Ready Admin Google Login Endpoint
  // Strictly verifies RS256 Google-backed Firebase ID tokens against Google's public X.509 certificates,
  // enforces sign_in_provider === 'google.com', enforces email_verified === true, verifies admin/staff RBAC,
  // and issues a revocable 256-bit Neon PostgreSQL session + HttpOnly/Secure/SameSite=None/Partitioned cookie.
  app.post('/api/auth/google-admin-login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      let idToken = '';
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        idToken = authHeader.slice('Bearer '.length).trim();
      } else if (typeof req.body?.idToken === 'string') {
        idToken = req.body.idToken.trim();
      }

      if (!idToken || idToken.length > 8192 || !JWT_SHAPE_REGEX.test(idToken)) {
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'MALFORMED_GOOGLE_ID_TOKEN',
          httpStatus: 400,
          reason: 'Missing or malformed Google ID token on /api/auth/google-admin-login',
        });
        return res.status(400).json({
          success: false,
          code: 'MISSING_ID_TOKEN',
          error: 'A valid Google sign-in token is required.',
        });
      }

      const { adminAuth } = await import('../../lib/firebase-admin.ts');
      let decodedToken: any;
      try {
        decodedToken = await adminAuth.verifyIdToken(idToken);
      } catch (verifyErr: any) {
        const classified = classifyFirebaseVerifyError(verifyErr, 'google');
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'INVALID_GOOGLE_ID_TOKEN',
          httpStatus: classified.status,
          reason: `Google ID token verification rejected (${classified.reasonCode})`,
        });
        return res.status(classified.status).json({
          success: false,
          code: classified.code,
          error: classified.error,
        });
      }

      const signInProvider = decodedToken?.firebase?.sign_in_provider;
      if (signInProvider !== 'google.com') {
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'NON_GOOGLE_PROVIDER_REJECTED',
          httpStatus: 403,
          actorEmail: typeof decodedToken?.email === 'string' ? decodedToken.email.toLowerCase() : null,
          actorUserId: decodedToken?.uid || null,
          reason: `Rejected provider "${signInProvider || 'unknown'}" on Google admin login endpoint`,
        });
        return res.status(403).json({
          success: false,
          code: 'GOOGLE_PROVIDER_REQUIRED',
          error: 'This endpoint only accepts verified Google OAuth sign-ins.',
        });
      }

      const normalizedEmail =
        typeof decodedToken.email === 'string' ? decodedToken.email.toLowerCase().trim() : '';
      const emailVerified = decodedToken.email_verified === true;

      if (!normalizedEmail || !emailVerified) {
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'UNVERIFIED_GOOGLE_EMAIL',
          httpStatus: 403,
          actorEmail: normalizedEmail || null,
          actorUserId: decodedToken?.uid || null,
          reason: 'Google account email missing or not verified by Google',
        });
        return res.status(403).json({
          success: false,
          code: 'EMAIL_NOT_VERIFIED',
          error: 'Your Google account must have a verified email address to sign in.',
        });
      }

      // Authoritative check: ONLY kreboya603@gmail.com OR an active, unexpired admin-assigned staff email
      const authz = await resolveAuthorizedLoginEmail(normalizedEmail);
      if (!authz.authorized) {
        let denialMessage = `Access denied for ${normalizedEmail}. This account is not authorized to sign in. Please contact the administrator to request staff access.`;
        if (authz.reason === 'SUSPENDED') {
          denialMessage = `Access denied for ${normalizedEmail}. Your staff login access has been suspended by the administrator.`;
        } else if (authz.reason === 'EXPIRED') {
          denialMessage = `Access denied for ${normalizedEmail}. Your assigned staff login access has expired. Please contact the administrator to renew it.`;
        }

        void recordAuthSecurityEvent(req, {
          eventCategory: 'RBAC_DENIED',
          threatType: 'GOOGLE_ADMIN_DENIED',
          httpStatus: 403,
          actorEmail: normalizedEmail,
          actorUserId: decodedToken.uid,
          reason: `Rejected Google login for ${normalizedEmail} (reason: ${authz.reason || 'NOT_ASSIGNED'})`,
        });
        return res.status(403).json({
          success: false,
          code: authz.reason || 'ADMIN_ACCESS_DENIED',
          email: normalizedEmail,
          error: denialMessage,
        });
      }

      const displayName =
        (!authz.isPrimaryAdmin && authz.fullName) ||
        (typeof decodedToken.name === 'string' && decodedToken.name.trim()) ||
        normalizedEmail.split('@')[0] ||
        (authz.isPrimaryAdmin ? 'MADECC Administrator' : 'MADECC Staff');

      const dbUser = await getOrCreateUser(
        decodedToken.uid,
        normalizedEmail,
        displayName,
        authz.isPrimaryAdmin
          ? { emailVerified: true }
          : {
              emailVerified: true,
              assignedRole: authz.role as 'staff' | 'social_media_reviewer',
              assignedAdminRole: authz.adminRole,
            }
      );

      const allowedRoles = authz.isPrimaryAdmin ? ['admin'] : ['staff', 'social_media_reviewer'];
      if (!dbUser || !allowedRoles.includes(dbUser.role)) {
        return res.status(403).json({
          success: false,
          code: 'ADMIN_ACCESS_DENIED',
          error: 'Access denied. Only authorized administrator and admin-assigned staff accounts may sign in.',
        });
      }

      if (!authz.isPrimaryAdmin) {
        void touchAuthorizedStaffLastLogin(normalizedEmail).catch(() => {});
      }

      const { sessionToken, expiresAt } = await createDatabaseSession(
        dbUser.uid || decodedToken.uid,
        normalizedEmail,
        dbUser.role
      );

      try {
        await logAudit(
          dbUser.uid || decodedToken.uid,
          normalizedEmail,
          authz.isPrimaryAdmin ? 'ADMIN_GOOGLE_LOGIN' : 'STAFF_GOOGLE_LOGIN',
          `Verified Google OAuth login succeeded for ${normalizedEmail} (role: ${dbUser.role}, scope: ${authz.adminRole})`
        );
      } catch (auditErr) {
        console.warn('[GOOGLE_LOGIN_AUDIT_NOTICE]', auditErr);
      }

      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      res.cookie('madecc_auth_session', sessionToken, getSessionCookieOptions(req, sevenDaysMs));

      return res.json({
        success: true,
        provider: 'google.com',
        emailVerified: true,
        isPrimaryAdmin: authz.isPrimaryAdmin,
        expiresAt: expiresAt.toISOString(),
        token: sessionToken,
        user: dbUser,
      });
    } catch (err: any) {
      console.error('[GOOGLE_ADMIN_LOGIN_ERROR]', err);
      return res.status(500).json({
        success: false,
        code: 'GOOGLE_AUTH_SERVER_ERROR',
        error: 'Unable to complete Google sign-in right now. Please try again.',
      });
    }
  });

  // Dedicated Admin Command Key Login Endpoint (strictly environment-backed, zero hardcoded secrets)
  app.post('/api/auth/admin-login', async (req, res) => {
    try {
      const configuredKey = getConfiguredAdminAccessKey();
      if (!configuredKey) {
        return res.status(403).json({
          success: false,
          code: 'ADMIN_KEY_NOT_CONFIGURED',
          error: 'Admin command key login is disabled until ADMIN_ACCESS_KEY (16+ chars) is configured in server environment variables. Please sign in with your verified administrator account.',
        });
      }

      const key = typeof req.body?.secretKey === 'string' ? req.body.secretKey.trim() : '';
      if (!key || !constantTimeSecretMatch(key, configuredKey)) {
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'INVALID_ADMIN_KEY',
          httpStatus: 401,
          reason: 'Rejected invalid admin access key attempt',
        });
        return res.status(401).json({ success: false, error: 'Invalid credentials. Access denied.' });
      }

      const adminEmail = getPrimaryAdminEmail();
      const adminUser = await getOrCreateUser(
        'admin-madecc-uid',
        adminEmail,
        'MADECC Admin'
      );

      // Verify the user carries an authoritative admin role
      if (!adminUser || adminUser.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Forbidden: Administrator role required.' });
      }

      // Create authoritative database session in Neon PostgreSQL (with in-memory mirror)
      const { sessionToken } = await createDatabaseSession(
        adminUser.uid || 'admin-madecc-uid',
        adminEmail,
        'admin'
      );

      try {
        await logAudit(adminUser.uid || 'admin-madecc-uid', adminEmail, 'ADMIN_KEY_LOGIN', 'Administrator authenticated via server-configured ADMIN_ACCESS_KEY');
      } catch (auditErr) {
        console.warn('[ADMIN_LOGIN_AUDIT_NOTICE]', auditErr);
      }

      res.cookie('madecc_auth_session', sessionToken, getSessionCookieOptions(req, 7 * 24 * 60 * 60 * 1000));

      return res.json({
        success: true,
        token: sessionToken,
        user: adminUser
      });
    } catch (err: any) {
      console.error('[ADMIN_LOGIN_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Authentication failed' });
    }
  });

  // Dedicated Logout Endpoint for Session Invalidation & Audit Logging (caller-scoped only)
  app.post('/api/auth/logout', async (req, res) => {
    try {
      let token: string | undefined;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const raw = authHeader.split('Bearer ')[1]?.trim();
        if (raw && raw !== 'null' && raw !== 'undefined') token = raw;
      } else if ((req as any).cookies?.madecc_auth_session) {
        token = String((req as any).cookies.madecc_auth_session).trim();
      } else if ((req as any).cookies?.madecc_reviewer_session) {
        token = String((req as any).cookies.madecc_reviewer_session).trim();
      }

      // Only revoke the caller's own verified session token — never accept arbitrary email/uid from an unauthenticated body
      if (token) {
        const verifiedSession = await validateDatabaseSession(token);
        await revokeDatabaseSession(token, verifiedSession?.email, verifiedSession?.userId);
        if (verifiedSession) {
          try {
            await logAudit(
              verifiedSession.userId,
              verifiedSession.email,
              'USER_LOGOUT',
              `User ${verifiedSession.email} ended session. Database session invalidated.`
            );
          } catch (auditErr) {
            console.warn('[LOGOUT_AUDIT_WARN]', auditErr);
          }
        }
      }

      // Clear all authentication cookies with consistent attributes
      const clearOpts = getSessionCookieOptions(req);
      res.clearCookie('madecc_auth_session', clearOpts);
      res.clearCookie('madecc_reviewer_session', clearOpts);

      return res.json({ success: true, message: 'Session terminated successfully.' });
    } catch (err: any) {
      console.warn('[LOGOUT_ERROR_NOTICE]', err);
      return res.json({ success: true, message: 'Local session cleared.' });
    }
  });

  // Legacy password-based reviewer login disabled: all assigned staff authenticate via verified Google OAuth
  app.post('/api/auth/reviewer-login', async (req, res) => {
    const attemptedEmail = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    void recordAuthSecurityEvent(req, {
      eventCategory: 'RBAC_DENIED',
      threatType: 'UNAUTHORIZED_LOGIN_EMAIL',
      httpStatus: 403,
      actorEmail: attemptedEmail || null,
      reason: 'Blocked password reviewer-login attempt; Google OAuth required',
    });
    return res.status(403).json({
      success: false,
      code: 'GOOGLE_LOGIN_REQUIRED',
      error: 'Password reviewer login is disabled. Ask the administrator to assign your Google email in the Admin Dashboard, then click Continue with Google.',
    });
  });

  // Reviewer Access Credential Dispatch Request (Anti-Hacker / Secure Channel)
  app.post('/api/auth/request-reviewer-access', async (req, res) => {
    try {
      const { name, organization, email, phone, message } = req.body;
      const clientIp = req.ip || req.headers['x-forwarded-for'] || 'unknown';

      await logAudit(
        'anonymous-requester',
        email || 'unknown-requester@meta.com',
        'REVIEWER_ACCESS_REQUEST',
        `Reviewer access requested by ${name || 'Anonymous'} (${organization || 'Meta App Review Team'}) - Email: ${email || 'N/A'}, Phone: ${phone || 'N/A'}. Note: ${message || 'Standard Request'}. IP: ${clientIp}`
      );

      // 1. Dispatch SMTP notification to Administrator (kreboya603@gmail.com)
      const adminSubject = `[MADECC GROUP] Reviewer / Meta Credentials Access Request: ${String(name || 'Anonymous').replace(/[\r\n]/g, ' ').slice(0, 80)}`;
      const adminText = `A reviewer or app auditor has requested system credentials:\n\nName: ${name || 'N/A'}\nOrganization: ${organization || 'Meta App Review'}\nEmail: ${email || 'N/A'}\nPhone: ${phone || 'N/A'}\nIP: ${clientIp}\n\nMessage / Request:\n"${message || 'Standard access request'}"\n\nPlease verify in the admin panel or contact the reviewer.`;
      const safeReqName = escapeHtml(name || 'N/A');
      const safeReqOrg = escapeHtml(organization || 'Meta App Review');
      const safeReqEmail = escapeHtml(email || 'N/A');
      const safeReqPhone = escapeHtml(phone || 'N/A');
      const safeReqIp = escapeHtml(clientIp);
      const safeReqMsg = escapeHtml(message || 'Standard access request');
      const adminHtml = `
        <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <h2 style="color: #f59e0b; border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-top: 0; font-size: 20px;">Reviewer Credentials Access Request</h2>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Name:</strong> ${safeReqName}</p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Organization:</strong> ${safeReqOrg}</p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Email:</strong> <a href="mailto:${safeReqEmail}" style="color: #f59e0b;">${safeReqEmail}</a></p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Phone:</strong> ${safeReqPhone}</p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Client IP:</strong> ${safeReqIp}</p>
          <div style="background-color: #f8fafc; border-left: 4px solid #f59e0b; padding: 14px; border-radius: 4px; margin: 18px 0;">
            <p style="margin: 0; line-height: 1.6; color: #334155;"><strong>Message:</strong><br/>${safeReqMsg}</p>
          </div>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">MADECC GROUP Security &bull; Credentials Dispatch Channel</p>
        </div>
      `;
      sendNotificationEmail(adminSubject, adminText, adminHtml, { replyTo: email || undefined }).catch(err => {
        console.error('Failed to dispatch reviewer request notification:', err);
      });

      // 2. Dispatch confirmation to requester if valid email provided
      if (email && email.includes('@')) {
        const clientSubject = `MADECC GROUP - Reviewer Access Request Received`;
        const clientText = `Dear ${name || 'Reviewer'},\n\nWe have received your access credentials request for MADECC GROUP Social Media Studio and App Review testing.\n\nOur administration desk has received your request. For immediate manual verification, you may also reach out via WhatsApp at +237 671 063 511 or by replying to this email.\n\nWarm regards,\nMADECC GROUP Security Administration`;
        const safeClientName = escapeHtml(name || 'Reviewer');
        const clientHtml = `
          <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
            <h2 style="color: #0f172a; border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-top: 0; font-size: 20px;">MADECC GROUP Reviewer Access</h2>
            <p style="font-size: 14px; line-height: 1.6;">Dear <strong>${safeClientName}</strong>,</p>
            <p style="font-size: 14px; line-height: 1.6; color: #334155;">
              Thank you for contacting MADECC GROUP. We have received your request for testing credentials.
            </p>
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
              <p style="margin: 0 0 6px 0; font-size: 13px; color: #64748b;">Direct Support Channel:</p>
              <p style="margin: 0; font-size: 13px;"><strong>WhatsApp:</strong> +237 671 063 511 / +237 640 194 505</p>
            </div>
            <p style="font-size: 13px; line-height: 1.6; color: #475569;">
              You will receive your authorized session parameters promptly.
            </p>
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
            <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">MADECC GROUP &bull; Yaound&eacute; &amp; National Operations, Cameroon</p>
          </div>
        `;
        sendEmail(email.trim(), clientSubject, clientText, clientHtml).catch(err => {
          console.error('Failed to send reviewer confirmation email:', err);
        });
      }

      return res.json({
        success: true,
        message: 'Your reviewer access request has been logged. Please contact our administration desk via WhatsApp for instant verification.',
        contacts: {
          whatsappPrimary: '+237 671 063 511',
          whatsappSecondary: '+237 640 194 505',
          whatsappLink: 'https://wa.me/237671063511?text=' + encodeURIComponent('Hello MADECC Administrator, I am an authorized Meta / Facebook App Reviewer requesting login credentials for Social Media Studio testing.'),
        }
      });
    } catch (err: any) {
      console.error('[REVIEWER_REQUEST_ERROR]', err);
      return res.status(500).json({ success: false, error: err.message || 'Failed to process request' });
    }
  });

  // Universal Login Endpoint (strictly server-configured ADMIN_ACCESS_KEY bound to kreboya603@gmail.com only)
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, secretKey } = req.body || {};
      const key = typeof secretKey === 'string' ? secretKey.trim() : '';

      if (key) {
        const configuredKey = getConfiguredAdminAccessKey();
        if (configuredKey && constantTimeSecretMatch(key, configuredKey)) {
          const adminEmail = getPrimaryAdminEmail();
          const adminUser = await getOrCreateUser('admin-madecc-uid', adminEmail, 'MADECC Admin', { emailVerified: true });
          if (!adminUser || adminUser.role !== 'admin' || !isAuthorizedAdminEmail(adminUser.email)) {
            return res.status(403).json({ success: false, error: 'Forbidden: Only the authorized administrator account is permitted.' });
          }
          await logAudit(adminUser.uid || 'admin-madecc-uid', adminEmail, 'ADMIN_LOGIN', 'Administrator authenticated via server-configured ADMIN_ACCESS_KEY');
          const { sessionToken } = await createDatabaseSession(adminUser.uid || 'admin-madecc-uid', adminEmail, 'admin');
          res.cookie('madecc_auth_session', sessionToken, getSessionCookieOptions(req, 7 * 24 * 60 * 60 * 1000));
          return res.json({
            success: true,
            token: sessionToken,
            user: adminUser,
          });
        }
      }

      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'UNAUTHORIZED_LOGIN_EMAIL',
        httpStatus: 403,
        actorEmail: typeof email === 'string' ? email.toLowerCase().trim() : null,
        reason: 'Rejected /api/auth/login under single-administrator policy',
      });
      return res.status(403).json({
        success: false,
        code: 'GOOGLE_LOGIN_REQUIRED',
        error: 'Access denied. Only authorized administrator and admin-assigned staff accounts may sign in via verified Google login.',
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: 'Login error' });
    }
  });

  // Meta Reviewer Status & Credentials Governance Endpoints (Admin only)
  app.get('/api/admin/meta-reviewer', requireAdmin, async (req, res) => {
    try {
      const reviewerEmail = (process.env.META_REVIEWER_EMAIL || 'meta-reviewer@madeccgroup.online').toLowerCase().trim();
      let credRecord: any = null;
      if (db) {
        const rows = await db.select().from(reviewerCredentials).where(eq(reviewerCredentials.email, reviewerEmail)).limit(1);
        if (rows.length > 0) credRecord = rows[0];
      }

      res.json({
        email: reviewerEmail,
        status: credRecord && credRecord.isActive ? 'ACTIVATED' : (credRecord ? 'DISABLED' : 'INITIALIZED'),
        disabled: credRecord ? !credRecord.isActive : false,
        lastLoginAt: credRecord?.lastLoginAt || null,
        createdAt: credRecord?.createdAt || new Date().toISOString()
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/meta-reviewer/reset-password', requireAdmin, async (req, res) => {
    try {
      const reviewerEmail = (process.env.META_REVIEWER_EMAIL || 'meta-reviewer@madeccgroup.online').toLowerCase().trim();
      const { customPassword } = req.body;
      const { hashPassword } = await import('../../lib/reviewerAuth.ts');
      
      const newPassword = (customPassword && typeof customPassword === 'string' && customPassword.trim().length >= 12)
        ? customPassword.trim()
        : crypto.randomBytes(15).toString('base64url');

      const newHash = await hashPassword(newPassword);

      if (db) {
        const existing = await db.select().from(reviewerCredentials).where(eq(reviewerCredentials.email, reviewerEmail)).limit(1);
        if (existing.length > 0) {
          await db.update(reviewerCredentials)
            .set({ passwordHash: newHash, isActive: true, updatedAt: new Date() })
            .where(eq(reviewerCredentials.id, existing[0].id));
        } else {
          await db.insert(reviewerCredentials).values({
            email: reviewerEmail,
            passwordHash: newHash,
            displayName: 'Meta App Review Tester',
            role: 'social_media_reviewer',
            isActive: true,
          });
        }
      }

      await logAudit((req as any).user?.uid || 'admin', (req as any).user?.email || 'admin', 'RESET_REVIEWER_CREDENTIALS', `Reset password for Meta Reviewer (${reviewerEmail})`);

      res.json({
        success: true,
        email: reviewerEmail,
        tempPassword: newPassword
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/admin/meta-reviewer/toggle-status', requireAdmin, async (req: any, res) => {
    try {
      const reviewerEmail = (process.env.META_REVIEWER_EMAIL || 'meta-reviewer@madeccgroup.online').toLowerCase().trim();
      if (!db) return res.json({ success: true, disabled: false });

      const existing = await db.select().from(reviewerCredentials).where(eq(reviewerCredentials.email, reviewerEmail)).limit(1);
      let newActiveState = false;

      if (existing.length > 0) {
        newActiveState = !existing[0].isActive;
        await db.update(reviewerCredentials)
          .set({ isActive: newActiveState, updatedAt: new Date() })
          .where(eq(reviewerCredentials.id, existing[0].id));
      } else {
        newActiveState = true;
        const { hashPassword } = await import('../../lib/reviewerAuth.ts');
        const initialPassword = (process.env.META_REVIEWER_PASSWORD || '').trim() || crypto.randomBytes(15).toString('base64url');
        const hash = await hashPassword(initialPassword);
        await db.insert(reviewerCredentials).values({
          email: reviewerEmail,
          passwordHash: hash,
          displayName: 'Meta App Review Tester',
          role: 'social_media_reviewer',
          isActive: true,
        });
      }

      await logAudit(req.user?.uid || 'admin', req.user?.email || 'admin', 'TOGGLE_REVIEWER_STATUS', `Set Meta Reviewer status to ${newActiveState ? 'ACTIVE' : 'DISABLED'}`);

      res.json({
        success: true,
        disabled: !newActiveState,
        status: newActiveState ? 'ACTIVATED' : 'DISABLED'
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Quiet session introspection endpoint (returns 200 OK with authenticated: false when unauthenticated
  // so anonymous visitors never trigger HTTP 401 console errors during initial page boot)
  app.get('/api/auth/session', async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      let token: string | null = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const raw = authHeader.split('Bearer ')[1]?.trim();
        if (raw && raw !== 'null' && raw !== 'undefined' && raw !== '[object Object]') {
          token = raw;
        }
      }
      if (!token && req.cookies?.madecc_auth_session) {
        token = String(req.cookies.madecc_auth_session).trim();
      }
      if (!token && req.cookies?.madecc_reviewer_session) {
        token = String(req.cookies.madecc_reviewer_session).trim();
      }

      if (!token) {
        return res.status(200).json({ authenticated: false, user: null });
      }

      const dbSession = await validateDatabaseSession(token);
      if (dbSession) {
        const authz = await resolveAuthorizedLoginEmail(dbSession.email);
        if (!authz.authorized) {
          await revokeDatabaseSession(token, dbSession.email, dbSession.userId).catch(() => {});
          res.clearCookie('madecc_auth_session', getSessionCookieOptions(req));
          return res.status(200).json({ authenticated: false, user: null });
        }
        const dbUser = await getOrCreateUser(
          dbSession.userId,
          dbSession.email,
          authz.isPrimaryAdmin
            ? 'MADECC Admin'
            : authz.fullName || dbSession.email.split('@')[0] || 'MADECC Staff',
          authz.isPrimaryAdmin
            ? { emailVerified: true }
            : {
                emailVerified: true,
                assignedRole: authz.role as 'staff' | 'social_media_reviewer',
                assignedAdminRole: authz.adminRole,
              }
        );
        return res.status(200).json({
          authenticated: true,
          isPrimaryAdmin: authz.isPrimaryAdmin,
          user: dbUser,
        });
      }

      if (
        token.startsWith('MADECC_AUTH_') ||
        token.startsWith('META_REVIEWER_SESSION:') ||
        token.toUpperCase().startsWith('ADMIN_BYPASS:')
      ) {
        return res.status(200).json({ authenticated: false, user: null });
      }

      try {
        const { adminAuth } = await import('../../lib/firebase-admin.ts');
        const decodedToken = await adminAuth.verifyIdToken(token);
        const decodedEmail = (decodedToken.email || '').toLowerCase().trim();
        const emailVerified = decodedToken.email_verified === true;
        const authz = await resolveAuthorizedLoginEmail(decodedEmail);
        if (!emailVerified || !authz.authorized) {
          return res.status(200).json({ authenticated: false, user: null });
        }
        const dbUser = await getOrCreateUser(
          decodedToken.uid,
          decodedEmail,
          (!authz.isPrimaryAdmin && authz.fullName) ||
            decodedToken.name ||
            decodedEmail.split('@')[0] ||
            (authz.isPrimaryAdmin ? 'MADECC Admin' : 'MADECC Staff'),
          authz.isPrimaryAdmin
            ? { emailVerified: true }
            : {
                emailVerified: true,
                assignedRole: authz.role as 'staff' | 'social_media_reviewer',
                assignedAdminRole: authz.adminRole,
              }
        );
        return res.status(200).json({
          authenticated: true,
          isPrimaryAdmin: authz.isPrimaryAdmin,
          user: dbUser,
        });
      } catch {
        return res.status(200).json({ authenticated: false, user: null });
      }
    } catch {
      return res.status(200).json({ authenticated: false, user: null });
    }
  });

  // Verify token, return DB profile with persistent login history logging
  app.get('/api/auth/me', requireAuth, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      await logAudit(
        req.dbUser.uid,
        req.dbUser.email,
        'LOGIN_SUCCESS',
        `User ${req.dbUser.name} initiated session successfully with role: ${req.dbUser.role}`
      );
    } catch (auditErr) {
      console.error('Failed to log session start audit:', auditErr);
    }
    res.json({ user: req.dbUser });
  });

  // Role management restricted strictly to the verified primary administrator (kreboya603@gmail.com)
  app.put('/api/auth/role', requirePrimaryAdmin, async (req: any, res) => {
    const { role, targetUserId } = req.body || {};
    if (!['admin', 'staff', 'client'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    const idToUpdate = Number.isInteger(Number(targetUserId)) && Number(targetUserId) > 0
      ? Number(targetUserId)
      : req.dbUser.id;
    try {
      const targetRows = await db.select().from(users).where(eq(users.id, idToUpdate)).limit(1);
      if (!targetRows[0]) {
        return res.status(404).json({ error: 'User not found' });
      }
      if (role === 'admin' && !isAuthorizedAdminEmail(targetRows[0].email)) {
        return res.status(403).json({
          error: 'Forbidden: Only the primary administrator may hold the administrator role.',
        });
      }
      const updated = await db.update(users)
        .set({ role })
        .where(eq(users.id, idToUpdate))
        .returning();
      if (!updated[0]) {
        return res.status(404).json({ error: 'User not found' });
      }
      await logAudit(req.dbUser.uid, req.dbUser.email, 'ROLE_CHANGE', `Updated user #${idToUpdate} role to ${role}`);
      res.json({ user: updated[0] });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get all user synced data keys (replaces localStorage)
  app.get('/api/user-sync', requireAuth, async (req: any, res) => {
    try {
      const records = await db.select()
        .from(userSyncData)
        .where(eq(userSyncData.userId, req.dbUser.uid));
      
      const dictionary: Record<string, string> = {};
      for (const r of records) {
        dictionary[r.key] = r.value;
      }
      res.json({ data: dictionary });
    } catch (error: any) {
      console.error('Error fetching user sync data:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // Save/Update a synced data key
  app.post('/api/user-sync', requireAuth, async (req: any, res) => {
    const { key, value } = req.body;
    if (!key) {
      return res.status(400).json({ error: 'Key is required' });
    }
    const valString = typeof value === 'string' ? value : JSON.stringify(value);
    
    try {
      const existing = await db.select()
        .from(userSyncData)
        .where(and(eq(userSyncData.userId, req.dbUser.uid), eq(userSyncData.key, key)))
        .limit(1);

      if (existing.length > 0) {
        await db.update(userSyncData)
          .set({ value: valString, updatedAt: new Date() })
          .where(eq(userSyncData.id, existing[0].id));
      } else {
        await db.insert(userSyncData)
          .values({
            userId: req.dbUser.uid,
            key,
            value: valString
          });
      }
      res.json({ success: true });
    } catch (error: any) {
      console.error('Error saving user sync data:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // Save global theme system preference
  app.post('/api/user-theme', requireAuth, async (req: any, res) => {
    const { theme } = req.body;
    if (!['dark', 'light'].includes(theme)) {
      return res.status(400).json({ error: 'Invalid theme' });
    }
    try {
      // 1. Update user profile in Neon PostgreSQL
      const updatedUser = await db.update(users)
        .set({ theme })
        .where(eq(users.id, req.dbUser.id))
        .returning();

      // 2. Also keep in sync_data for backup or generic retrieval
      const existing = await db.select()
        .from(userSyncData)
        .where(and(eq(userSyncData.userId, req.dbUser.uid), eq(userSyncData.key, 'theme')))
        .limit(1);

      if (existing.length > 0) {
        await db.update(userSyncData)
          .set({ value: theme, updatedAt: new Date() })
          .where(eq(userSyncData.id, existing[0].id));
      } else {
        await db.insert(userSyncData)
          .values({
            userId: req.dbUser.uid,
            key: 'theme',
            value: theme
          });
      }

      await logAudit(req.dbUser.uid, req.dbUser.email, 'THEME_CHANGE', `Changed visual theme to ${theme}`);
      res.json({ success: true, theme, user: updatedUser[0] });
    } catch (error: any) {
      console.error('Error saving user theme preference:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // Get users list (for BOQ Studio client selection & admin management — restricted to staff/admin)
  app.get('/api/users', requireStaffOrAdmin, async (req: any, res) => {
    try {
      const userList = await db.select({
        id: users.id,
        uid: users.uid,
        name: users.name,
        email: users.email,
        role: users.role,
        createdAt: users.createdAt
      }).from(users).orderBy(desc(users.createdAt));
      res.json(userList);
    } catch (error: any) {
      console.error('Error fetching users:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // ==========================================
  // OWNER-ONLY STAFF GOOGLE LOGIN EMAIL MANAGEMENT
  // Strictly guarded by requirePrimaryAdmin (kreboya603@gmail.com only)
  // ==========================================

  app.get('/api/admin/authorized-emails', requirePrimaryAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const records = await listAuthorizedStaffEmails();
      const items = records.map(serializeAuthorizedEmail);
      const stats = {
        total: items.length,
        active: items.filter((i) => i.status === 'active').length,
        suspended: items.filter((i) => i.status === 'suspended').length,
        expired: items.filter((i) => i.status === 'expired').length,
      };
      return res.json({
        success: true,
        primaryAdmin: {
          email: PRIMARY_ADMIN_EMAIL,
          fullName: 'MADECC Primary Administrator',
          role: 'admin',
          adminRole: 'SUPER_ADMIN',
          locked: true,
        },
        items,
        stats,
      });
    } catch (err: any) {
      console.error('[LIST_AUTHORIZED_EMAILS_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to load assigned staff emails.' });
    }
  });

  app.post('/api/admin/authorized-emails', requirePrimaryAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const body = req.body || {};
      const email = normalizeEmail(typeof body.email === 'string' ? body.email : '');
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';

      if (!isValidEmailFormat(email)) {
        return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
      }
      if (email === PRIMARY_ADMIN_EMAIL) {
        return res.status(400).json({
          success: false,
          error: `${PRIMARY_ADMIN_EMAIL} is already the permanent Primary Administrator.`,
        });
      }
      if (fullName.length < 2) {
        return res.status(400).json({
          success: false,
          error: 'Please enter the staff member’s full name (at least 2 characters).',
        });
      }

      if (typeof body.role === 'string' && body.role.toLowerCase().trim() === 'admin') {
        return res.status(403).json({
          success: false,
          error: `Only ${PRIMARY_ADMIN_EMAIL} may hold the Primary Administrator role. Choose Staff or Social Media Reviewer.`,
        });
      }
      if (typeof body.adminRole === 'string' && body.adminRole.toUpperCase().trim() === 'SUPER_ADMIN') {
        return res.status(403).json({
          success: false,
          error: `Only ${PRIMARY_ADMIN_EMAIL} may hold SUPER_ADMIN privileges.`,
        });
      }

      let expiresAt: Date | null = null;
      try {
        const parsed = parseOptionalExpiresAt(body.expiresAt);
        expiresAt = parsed ?? null;
      } catch (dateErr: any) {
        return res.status(400).json({ success: false, error: dateErr.message });
      }

      const created = await createAuthorizedStaffEmail({
        email,
        fullName,
        department: typeof body.department === 'string' ? body.department : '',
        jobTitle: typeof body.jobTitle === 'string' ? body.jobTitle : '',
        role: typeof body.role === 'string' ? body.role : 'staff',
        adminRole: typeof body.adminRole === 'string' ? body.adminRole : 'CONTENT_ADMIN',
        notes: typeof body.notes === 'string' ? body.notes : '',
        expiresAt,
        assignedBy: req.dbUser?.email || PRIMARY_ADMIN_EMAIL,
      });

      try {
        await logAudit(
          req.dbUser?.uid || 'primary-admin',
          req.dbUser?.email || PRIMARY_ADMIN_EMAIL,
          'ASSIGN_STAFF_LOGIN_EMAIL',
          `Assigned Google login email ${created.email} (${created.fullName}) as role=${created.role}, scope=${created.adminRole}${created.expiresAt ? `, expires=${created.expiresAt.toISOString()}` : ''}`
        );
      } catch (auditErr) {
        console.warn('[ASSIGN_STAFF_EMAIL_AUDIT_WARN]', auditErr);
      }

      let inviteSent = false;
      let inviteNote: string | undefined;
      if (body.sendInvite === true) {
        const inviteResult = await dispatchStaffGoogleInvite(created, req);
        inviteSent = inviteResult.sent;
        inviteNote = inviteResult.note;
      }

      return res.status(201).json({
        success: true,
        item: serializeAuthorizedEmail(created),
        inviteSent,
        ...(inviteNote ? { inviteNote } : {}),
      });
    } catch (err: any) {
      if (err?.code === 'DUPLICATE_EMAIL' || err?.code === '23505') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_EMAIL',
          error: err.message || 'That email address is already assigned in the staff login list.',
        });
      }
      if (typeof err?.message === 'string' && err.message.includes('Please ')) {
        return res.status(400).json({ success: false, error: err.message });
      }
      console.error('[CREATE_AUTHORIZED_EMAIL_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to assign staff login email.' });
    }
  });

  app.patch('/api/admin/authorized-emails/:id', requirePrimaryAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid staff assignment ID.' });
    }
    try {
      const existing = await findAuthorizedStaffEmailById(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Assigned staff email not found.' });
      }
      if (existing.email === PRIMARY_ADMIN_EMAIL) {
        return res.status(403).json({
          success: false,
          error: `${PRIMARY_ADMIN_EMAIL} is locked as Primary Administrator and cannot be modified here.`,
        });
      }

      const body = req.body || {};
      if (typeof body.role === 'string' && body.role.toLowerCase().trim() === 'admin') {
        return res.status(403).json({
          success: false,
          error: `Only ${PRIMARY_ADMIN_EMAIL} may hold the Primary Administrator role.`,
        });
      }
      if (typeof body.adminRole === 'string' && body.adminRole.toUpperCase().trim() === 'SUPER_ADMIN') {
        return res.status(403).json({
          success: false,
          error: `Only ${PRIMARY_ADMIN_EMAIL} may hold SUPER_ADMIN privileges.`,
        });
      }

      let expiresAt: Date | null | undefined;
      try {
        expiresAt = parseOptionalExpiresAt(body.expiresAt);
      } catch (dateErr: any) {
        return res.status(400).json({ success: false, error: dateErr.message });
      }

      const updated = await updateAuthorizedStaffEmail(id, {
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        department: typeof body.department === 'string' ? body.department : undefined,
        jobTitle: typeof body.jobTitle === 'string' ? body.jobTitle : undefined,
        role: typeof body.role === 'string' ? body.role : undefined,
        adminRole: typeof body.adminRole === 'string' ? body.adminRole : undefined,
        notes: typeof body.notes === 'string' ? body.notes : undefined,
        isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
        expiresAt,
      });

      if (!updated) {
        return res.status(404).json({ success: false, error: 'Assigned staff email not found.' });
      }

      const isNowExpired = Boolean(updated.expiresAt && updated.expiresAt.getTime() <= Date.now());
      let sessionsRevoked = false;
      if (!updated.isActive || isNowExpired) {
        await revokeDatabaseSession(undefined, updated.email);
        sessionsRevoked = true;
      }

      let auditAction = 'UPDATE_STAFF_LOGIN_EMAIL';
      if (existing.isActive && !updated.isActive) auditAction = 'SUSPEND_STAFF_LOGIN_EMAIL';
      else if (!existing.isActive && updated.isActive) auditAction = 'REACTIVATE_STAFF_LOGIN_EMAIL';

      try {
        await logAudit(
          req.dbUser?.uid || 'primary-admin',
          req.dbUser?.email || PRIMARY_ADMIN_EMAIL,
          auditAction,
          `Updated staff email ${updated.email} (active=${updated.isActive}, role=${updated.role}, scope=${updated.adminRole}${sessionsRevoked ? ', active sessions revoked' : ''})`
        );
      } catch (auditErr) {
        console.warn('[UPDATE_STAFF_EMAIL_AUDIT_WARN]', auditErr);
      }

      return res.json({
        success: true,
        item: serializeAuthorizedEmail(updated),
        sessionsRevoked,
      });
    } catch (err: any) {
      if (typeof err?.message === 'string' && err.message.includes('at least 2')) {
        return res.status(400).json({ success: false, error: err.message });
      }
      console.error('[UPDATE_AUTHORIZED_EMAIL_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to update staff login email.' });
    }
  });

  app.delete('/api/admin/authorized-emails/:id', requirePrimaryAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid staff assignment ID.' });
    }
    try {
      const existing = await findAuthorizedStaffEmailById(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Assigned staff email not found.' });
      }
      if (existing.email === PRIMARY_ADMIN_EMAIL) {
        return res.status(403).json({
          success: false,
          error: `${PRIMARY_ADMIN_EMAIL} is the permanent Primary Administrator and cannot be removed.`,
        });
      }

      const deleted = await deleteAuthorizedStaffEmail(id);
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Assigned staff email not found.' });
      }

      await revokeDatabaseSession(undefined, deleted.email);

      try {
        await logAudit(
          req.dbUser?.uid || 'primary-admin',
          req.dbUser?.email || PRIMARY_ADMIN_EMAIL,
          'REVOKE_STAFF_LOGIN_EMAIL',
          `Revoked and removed staff Google login email ${deleted.email} (${deleted.fullName}). All active sessions terminated.`
        );
      } catch (auditErr) {
        console.warn('[DELETE_STAFF_EMAIL_AUDIT_WARN]', auditErr);
      }

      return res.json({
        success: true,
        deletedEmail: deleted.email,
        sessionsRevoked: true,
      });
    } catch (err: any) {
      console.error('[DELETE_AUTHORIZED_EMAIL_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to revoke staff login email.' });
    }
  });

  app.post('/api/admin/authorized-emails/:id/revoke-sessions', requirePrimaryAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid staff assignment ID.' });
    }
    try {
      const existing = await findAuthorizedStaffEmailById(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Assigned staff email not found.' });
      }

      await revokeDatabaseSession(undefined, existing.email);

      try {
        await logAudit(
          req.dbUser?.uid || 'primary-admin',
          req.dbUser?.email || PRIMARY_ADMIN_EMAIL,
          'FORCE_LOGOUT_STAFF',
          `Forced logout and revoked all active sessions for ${existing.email}`
        );
      } catch (auditErr) {
        console.warn('[FORCE_LOGOUT_STAFF_AUDIT_WARN]', auditErr);
      }

      return res.json({
        success: true,
        email: existing.email,
        sessionsRevoked: true,
        message: `All active portal sessions for ${existing.email} have been terminated.`,
      });
    } catch (err: any) {
      console.error('[REVOKE_STAFF_SESSIONS_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to revoke staff sessions.' });
    }
  });

  app.post('/api/admin/authorized-emails/:id/send-invite', requirePrimaryAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid staff assignment ID.' });
    }
    try {
      const existing = await findAuthorizedStaffEmailById(id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Assigned staff email not found.' });
      }
      if (!existing.isActive) {
        return res.status(400).json({
          success: false,
          error: 'Reactivate this staff email before sending a sign-in invite.',
        });
      }

      const inviteResult = await dispatchStaffGoogleInvite(existing, req);

      try {
        await logAudit(
          req.dbUser?.uid || 'primary-admin',
          req.dbUser?.email || PRIMARY_ADMIN_EMAIL,
          'SEND_STAFF_LOGIN_INVITE',
          `Google sign-in invite ${inviteResult.sent ? 'sent' : 'attempted (SMTP unavailable)'} for ${existing.email}`
        );
      } catch (auditErr) {
        console.warn('[SEND_STAFF_INVITE_AUDIT_WARN]', auditErr);
      }

      return res.json({
        success: true,
        inviteSent: inviteResult.sent,
        message: inviteResult.note,
      });
    } catch (err: any) {
      console.error('[SEND_STAFF_INVITE_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to send sign-in invite.' });
    }
  });

}

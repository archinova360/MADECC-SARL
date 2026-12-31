import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import { db, pool, getOrInitPool } from '../db/index.ts';
import { users, reviewerCredentials, authSessions } from '../db/schema.ts';
import { eq, and, sql } from 'drizzle-orm';
import { verifyReviewerToken } from '../lib/reviewerAuth.ts';
import { validateDatabaseSession } from '../lib/sessionService.ts';
import { resolveAuthorizedLoginEmail } from '../lib/authorizedEmailsService.ts';
import { recordAuthSecurityEvent } from '../server/securityMonitorService.ts';

export type CorporateAdminRole =
  | 'SUPER_ADMIN'
  | 'BUSINESS_ADMIN'
  | 'LEGAL_REVIEWER'
  | 'CONTENT_ADMIN'
  | 'STANDARD';

export interface AuthRequest extends Request {
  user?: DecodedIdToken | any;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    name: string;
    role: string;
    adminRole?: string | null;
    corporatePermissions?: any;
    theme?: string;
    createdAt: Date;
  };
}

export const DEFAULT_PRIMARY_ADMIN_EMAIL = 'kreboya603@gmail.com';

export function getAuthorizedAdminEmails(): string[] {
  return [DEFAULT_PRIMARY_ADMIN_EMAIL];
}

export function isAuthorizedAdminEmail(email?: string | null): boolean {
  const normalized = (email || '').toLowerCase().trim();
  return normalized === DEFAULT_PRIMARY_ADMIN_EMAIL;
}

/**
 * Checks whether an account has an active Neon PostgreSQL enterprise role assignment
 * (super_admin or provisioned staff_profiles record) without requiring Firebase Auth.
 */
async function resolveNeonEnterpriseIdentity(email: string): Promise<{
  found: boolean;
  status?: string;
  isSuperAdmin: boolean;
  isStaff: boolean;
  fullName?: string;
  adminRole: CorporateAdminRole;
}> {
  const normalized = (email || '').toLowerCase().trim();
  if (!normalized) return { found: false, isSuperAdmin: false, isStaff: false, adminRole: 'STANDARD' };
  const activePool = pool || getOrInitPool();
  if (!activePool) return { found: false, isSuperAdmin: false, isStaff: false, adminRole: 'STANDARD' };

  try {
    const res = await activePool.query(
      `SELECT u.id, u.name, u.role, u.admin_role,
              c.status AS cred_status,
              COALESCE(array_agg(DISTINCT r.slug) FILTER (WHERE r.slug IS NOT NULL), '{}') AS role_slugs
       FROM users u
       LEFT JOIN user_credentials c ON c.user_id = u.id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id AND r.is_active = TRUE
       WHERE LOWER(u.email) = $1
       GROUP BY u.id, u.name, u.role, u.admin_role, c.status
       LIMIT 1;`,
      [normalized]
    );
    const row = res.rows[0];
    if (!row) return { found: false, isSuperAdmin: false, isStaff: false, adminRole: 'STANDARD' };
    const slugs: string[] = Array.isArray(row.role_slugs) ? row.role_slugs : [];
    const hasCred = Boolean(row.cred_status);
    const status = row.cred_status || 'ACTIVE';
    const isSuper = slugs.includes('super_admin') || (hasCred && row.role === 'admin' && row.admin_role === 'SUPER_ADMIN');
    const isStaff = slugs.length > 0 || (hasCred && (row.role === 'staff' || row.role === 'admin'));
    if (!isSuper && !isStaff) {
      return { found: false, isSuperAdmin: false, isStaff: false, adminRole: 'STANDARD' };
    }
    return {
      found: true,
      status,
      isSuperAdmin: isSuper,
      isStaff: isStaff || isSuper,
      fullName: row.name || undefined,
      adminRole: isSuper ? 'SUPER_ADMIN' : slugs.includes('administrator') ? 'BUSINESS_ADMIN' : 'CONTENT_ADMIN',
    };
  } catch {
    // Enterprise tables may not exist yet on a fresh legacy DB
    return { found: false, isSuperAdmin: false, isStaff: false, adminRole: 'STANDARD' };
  }
}

export function isEnterpriseOrPrimaryAdmin(dbUser?: AuthRequest['dbUser']): boolean {
  if (!dbUser) return false;
  if (dbUser.role === 'admin' && isAuthorizedAdminEmail(dbUser.email)) return true;
  return dbUser.role === 'admin' && String(dbUser.adminRole || '').toUpperCase() === 'SUPER_ADMIN';
}

// Register or fetch user from DB
export async function getOrCreateUser(
  uid: string,
  email: string,
  name: string,
  options?: {
    emailVerified?: boolean;
    assignedRole?: 'staff' | 'social_media_reviewer';
    assignedAdminRole?: CorporateAdminRole;
  }
) {
  const normalizedEmail = (email || '').toLowerCase().trim();
  const isVerifiedAdminEmail =
    isAuthorizedAdminEmail(normalizedEmail) && options?.emailVerified !== false;

  // Assign role strictly from server-verified primary admin or admin-assigned staff record
  let targetRole = 'client';
  let targetAdminRole: CorporateAdminRole = 'STANDARD';
  if (isVerifiedAdminEmail) {
    targetRole = 'admin';
    targetAdminRole = 'SUPER_ADMIN';
  } else if (options?.assignedRole && options?.emailVerified !== false) {
    targetRole = options.assignedRole;
    targetAdminRole =
      options.assignedAdminRole && options.assignedAdminRole !== 'SUPER_ADMIN'
        ? options.assignedAdminRole
        : 'CONTENT_ADMIN';
  }

  const effectiveName = name || normalizedEmail.split('@')[0] || 'User';

  try {
    // 1. Check if user exists by UID
    const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existingByUid.length > 0) {
      const user = existingByUid[0];
      const updateFields: Record<string, any> = {};
      if (isVerifiedAdminEmail && (user.role !== 'admin' || user.adminRole !== 'SUPER_ADMIN')) {
        updateFields.role = 'admin';
        updateFields.adminRole = 'SUPER_ADMIN';
        if (name && user.name === 'MADECC Admin') updateFields.name = name;
      } else if (options?.assignedRole && options?.emailVerified !== false) {
        if (user.role !== targetRole) updateFields.role = targetRole;
        if (user.adminRole !== targetAdminRole) updateFields.adminRole = targetAdminRole;
        if (name && !user.name) updateFields.name = name;
      }
      if (Object.keys(updateFields).length > 0) {
        const updated = await db.update(users)
          .set(updateFields)
          .where(eq(users.id, user.id))
          .returning();
        return updated[0];
      }
      return user;
    }

    // 2. If not found by UID, check case-insensitively by email (since email is unique)
    if (normalizedEmail) {
      const existingByEmail = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${normalizedEmail}`)
        .limit(1);
      if (existingByEmail.length > 0) {
        const user = existingByEmail[0];
        const updateFields: Record<string, any> = {};
        if (user.uid !== uid && (options?.emailVerified !== false || user.role === 'client')) {
          updateFields.uid = uid;
        }
        if (isVerifiedAdminEmail && (user.role !== 'admin' || user.adminRole !== 'SUPER_ADMIN')) {
          updateFields.role = 'admin';
          updateFields.adminRole = 'SUPER_ADMIN';
        } else if (options?.assignedRole && options?.emailVerified !== false) {
          if (user.role !== targetRole) updateFields.role = targetRole;
          if (user.adminRole !== targetAdminRole) updateFields.adminRole = targetAdminRole;
        }
        if (name && (!user.name || user.name === 'MADECC Admin') && options?.emailVerified !== false) {
          updateFields.name = name;
        }

        if (Object.keys(updateFields).length > 0) {
          const updated = await db.update(users)
            .set(updateFields)
            .where(eq(users.id, user.id))
            .returning();
          return updated[0];
        }
        return user;
      }
    }

    // 3. Create new user
    const result = await db.insert(users)
      .values({
        uid,
        email: normalizedEmail || email,
        name: effectiveName,
        role: targetRole,
        adminRole: targetAdminRole,
      })
      .returning();

    return result[0];
  } catch (err) {
    console.warn('Database fallback in getOrCreateUser:', err);
    return {
      id: isVerifiedAdminEmail ? 1 : 999999,
      uid,
      email: normalizedEmail || email,
      name: effectiveName,
      role: targetRole,
      adminRole: targetAdminRole,
      theme: 'dark',
      createdAt: new Date(),
      updatedAt: new Date()
    } as any;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  let token: string | null = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const raw = authHeader.split('Bearer ')[1]?.trim();
    if (raw && raw !== 'null' && raw !== 'undefined' && raw !== '[object Object]') {
      token = raw;
    }
  }
  if (!token && (req as any).cookies?.madecc_auth_session) {
    token = (req as any).cookies.madecc_auth_session;
  }
  if (!token && (req as any).cookies?.madecc_reviewer_session) {
    token = (req as any).cookies.madecc_reviewer_session;
  }

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }
  
  const trimmedToken = token.trim();

  // 1. Authoritative Neon PostgreSQL Database Session Check (Primary Authority)
  const dbSession = await validateDatabaseSession(trimmedToken);
  if (dbSession) {
    const enterpriseIdentity = await resolveNeonEnterpriseIdentity(dbSession.email);
    const authz = await resolveAuthorizedLoginEmail(dbSession.email);

    if (enterpriseIdentity.found) {
      if (enterpriseIdentity.status && enterpriseIdentity.status !== 'ACTIVE') {
        void recordAuthSecurityEvent(req, {
          eventCategory: 'RBAC_DENIED',
          threatType: 'UNAUTHORIZED_LOGIN_EMAIL',
          httpStatus: 403,
          actorEmail: dbSession.email,
          actorUserId: dbSession.userId,
          reason: `Rejected Neon enterprise session with status ${enterpriseIdentity.status}`,
        });
        return res.status(403).json({
          error: 'Forbidden: Your account is currently suspended or awaiting activation.',
        });
      }
      try {
        const dbUser = await getOrCreateUser(
          dbSession.userId,
          dbSession.email,
          enterpriseIdentity.fullName || dbSession.email.split('@')[0] || 'MADECC User',
          enterpriseIdentity.isSuperAdmin
            ? { emailVerified: true }
            : {
                emailVerified: true,
                assignedRole: 'staff',
                assignedAdminRole: enterpriseIdentity.adminRole,
              }
        );
        // Preserve Neon-claimed SUPER_ADMIN authority on req.dbUser even for emails outside legacy constant
        req.dbUser = enterpriseIdentity.isSuperAdmin
          ? { ...dbUser, role: 'admin', adminRole: 'SUPER_ADMIN' }
          : dbUser;
        req.user = {
          uid: dbSession.userId,
          email: dbSession.email,
          name: req.dbUser.name || 'MADECC User',
        } as any;
        return next();
      } catch (dbErr) {
        console.error('Error loading Neon enterprise session user:', dbErr);
        return res.status(500).json({ error: 'Internal database error during session verification' });
      }
    }

    if (!authz.authorized) {
      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'UNAUTHORIZED_LOGIN_EMAIL',
        httpStatus: 403,
        actorEmail: dbSession.email,
        actorUserId: dbSession.userId,
        reason: `Rejected session for account ${dbSession.email} (${authz.reason || 'NOT_ASSIGNED'})`,
      });
      return res.status(403).json({
        error:
          authz.reason === 'SUSPENDED'
            ? 'Forbidden: Your staff login access has been suspended by the administrator.'
            : authz.reason === 'EXPIRED'
              ? 'Forbidden: Your assigned staff login access has expired.'
              : 'Forbidden: This account is not authorized to access the portal.',
      });
    }
    try {
      const dbUser = await getOrCreateUser(
        dbSession.userId,
        dbSession.email,
        authz.isPrimaryAdmin
          ? 'MADECC Admin'
          : authz.fullName || dbSession.email.split('@')[0] || 'Staff',
        authz.isPrimaryAdmin
          ? { emailVerified: true }
          : {
              emailVerified: true,
              assignedRole: authz.role as 'staff' | 'social_media_reviewer',
              assignedAdminRole: authz.adminRole,
            }
      );
      req.user = {
        uid: dbSession.userId,
        email: dbSession.email,
        name: dbUser.name || 'MADECC User',
      } as any;
      req.dbUser = dbUser;
      return next();
    } catch (dbErr) {
      console.error('Error fetching/creating session user from Neon DB:', dbErr);
      return res.status(500).json({ error: 'Internal database error during session verification' });
    }
  }

  // 2. If token is a database session token (e.g. MADECC_AUTH_...) that has expired or been revoked, reject immediately
  if (trimmedToken.startsWith('MADECC_AUTH_')) {
    void recordAuthSecurityEvent(req, {
      eventCategory: 'AUTH_FAILURE',
      threatType: 'EXPIRED_OR_REVOKED_SESSION',
      httpStatus: 401,
      reason: 'Database session token expired or revoked',
    });
    return res.status(401).json({ error: 'Unauthorized: Session has expired or been terminated upon logout. Please sign in again.' });
  }

  // Reject any legacy or forged bypass prefix immediately and log a security event
  if (trimmedToken.toUpperCase().startsWith('ADMIN_BYPASS:')) {
    void recordAuthSecurityEvent(req, {
      eventCategory: 'AUTH_FAILURE',
      threatType: 'ADMIN_BYPASS_ATTEMPT',
      httpStatus: 401,
      reason: 'Rejected forbidden ADMIN_BYPASS token prefix',
    });
    return res.status(401).json({ error: 'Unauthorized: Invalid authentication token' });
  }


  // Strict single-administrator policy: non-admin reviewer session tokens are rejected
  if (token.startsWith('META_REVIEWER_SESSION:')) {
    void recordAuthSecurityEvent(req, {
      eventCategory: 'RBAC_DENIED',
      threatType: 'UNAUTHORIZED_LOGIN_EMAIL',
      httpStatus: 403,
      reason: 'Rejected non-admin reviewer session under single-administrator policy',
    });
    return res.status(403).json({
      error: 'Forbidden: Only authorized administrator and admin-assigned staff accounts are permitted to sign in.',
    });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;

    const decodedEmail = (decodedToken.email || '').toLowerCase().trim();
    const emailVerified = decodedToken.email_verified === true;
    const authz = await resolveAuthorizedLoginEmail(decodedEmail);
    if (!authz.authorized) {
      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'UNAUTHORIZED_LOGIN_EMAIL',
        httpStatus: 403,
        actorEmail: decodedEmail || null,
        actorUserId: decodedToken.uid,
        reason: `Blocked Firebase token for unauthorized account ${decodedEmail || 'unknown'} (${authz.reason || 'NOT_ASSIGNED'})`,
      });
      return res.status(403).json({
        error:
          authz.reason === 'SUSPENDED'
            ? 'Forbidden: Your staff login access has been suspended by the administrator.'
            : authz.reason === 'EXPIRED'
              ? 'Forbidden: Your assigned staff login access has expired.'
              : 'Forbidden: This account is not authorized to sign in. Please contact the administrator.',
      });
    }
    if (!emailVerified) {
      void recordAuthSecurityEvent(req, {
        eventCategory: 'AUTH_FAILURE',
        threatType: 'UNVERIFIED_ADMIN_EMAIL',
        httpStatus: 403,
        actorEmail: decodedEmail,
        actorUserId: decodedToken.uid,
        reason: 'Blocked unverified token for authorized account',
      });
      return res.status(403).json({
        error: 'Forbidden: Your Google email address must be verified before signing in.',
      });
    }

    // Retrieve or create database user profile synced with primary admin or admin-assigned staff role
    const dbUser = await getOrCreateUser(
      decodedToken.uid,
      decodedEmail,
      authz.fullName || decodedToken.name || decodedEmail.split('@')[0] || 'MADECC User',
      authz.isPrimaryAdmin
        ? { emailVerified: true }
        : {
            emailVerified: true,
            assignedRole: authz.role as 'staff' | 'social_media_reviewer',
            assignedAdminRole: authz.adminRole,
          }
    );
    req.dbUser = dbUser;

    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    void recordAuthSecurityEvent(req, {
      eventCategory: 'AUTH_FAILURE',
      threatType: 'INVALID_BEARER_TOKEN',
      httpStatus: 401,
      reason: 'Firebase ID token verification failed',
    });
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

// Exclusive guard for owner-only actions (e.g. assigning/revoking staff login emails)
export const requirePrimaryAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  await requireAuth(req, res, () => {
    if (!isEnterpriseOrPrimaryAdmin(req.dbUser)) {
      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'PRIMARY_ADMIN_REQUIRED',
        httpStatus: 403,
        actorEmail: req.dbUser?.email,
        actorUserId: req.dbUser?.uid,
        reason: `Account ${req.dbUser?.email || 'unknown'} denied primary-admin route`,
      });
      return res.status(403).json({
        error: 'Forbidden: Only the primary Super Administrator can manage staff login emails and admin governance.',
      });
    }
    next();
  });
};

export const requireAdmin = requirePrimaryAdmin;

export const requireStaffOrAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  await requireAuth(req, res, () => {
    const isPrimary = isEnterpriseOrPrimaryAdmin(req.dbUser);
    const isAssignedStaff =
      req.dbUser?.role === 'staff' || req.dbUser?.role === 'social_media_reviewer';
    if (!req.dbUser || (!isPrimary && !isAssignedStaff)) {
      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'STAFF_OR_ADMIN_REQUIRED',
        httpStatus: 403,
        actorEmail: req.dbUser?.email,
        actorUserId: req.dbUser?.uid,
        reason: `Account ${req.dbUser?.email || 'unknown'} (${req.dbUser?.role || 'unknown'}) denied staff/admin route`,
      });
      return res.status(403).json({ error: 'Forbidden: Authorized administrator or assigned staff access required.' });
    }
    next();
  });
};

export const requireSocialMediaReviewerOrAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  await requireAuth(req, res, () => {
    const isPrimary = isEnterpriseOrPrimaryAdmin(req.dbUser);
    const isAssignedStaff =
      req.dbUser?.role === 'staff' || req.dbUser?.role === 'social_media_reviewer';
    if (!req.dbUser || (!isPrimary && !isAssignedStaff)) {
      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'SOCIAL_REVIEWER_REQUIRED',
        httpStatus: 403,
        actorEmail: req.dbUser?.email,
        actorUserId: req.dbUser?.uid,
        reason: `Account ${req.dbUser?.email || 'unknown'} (${req.dbUser?.role || 'unknown'}) denied social route`,
      });
      return res.status(403).json({ error: 'Forbidden: Authorized administrator or assigned staff access required.' });
    }
    next();
  });
};

export function resolveEffectiveCorporateRole(dbUser?: AuthRequest['dbUser']): CorporateAdminRole {
  if (!dbUser) return 'STANDARD';
  if (isEnterpriseOrPrimaryAdmin(dbUser)) {
    return 'SUPER_ADMIN';
  }
  if (dbUser.role === 'staff' || dbUser.role === 'social_media_reviewer') {
    const explicit = (dbUser.adminRole || '').toUpperCase().trim();
    if (
      explicit === 'BUSINESS_ADMIN' ||
      explicit === 'LEGAL_REVIEWER' ||
      explicit === 'CONTENT_ADMIN'
    ) {
      return explicit as CorporateAdminRole;
    }
    return dbUser.role === 'staff' ? 'CONTENT_ADMIN' : 'STANDARD';
  }
  return 'STANDARD';
}

export function requireCorporateRoles(allowedRoles: CorporateAdminRole[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    await requireAuth(req, res, () => {
      if (!req.dbUser) {
        return res.status(401).json({ error: 'Unauthorized: Authenticated administrator profile required' });
      }
      const effectiveRole = resolveEffectiveCorporateRole(req.dbUser);
      if (effectiveRole === 'SUPER_ADMIN' || allowedRoles.includes(effectiveRole)) {
        return next();
      }
      void recordAuthSecurityEvent(req, {
        eventCategory: 'RBAC_DENIED',
        threatType: 'CORPORATE_RBAC_DENIED',
        httpStatus: 403,
        actorEmail: req.dbUser?.email,
        actorUserId: req.dbUser?.uid,
        reason: `Effective corporate role ${effectiveRole} lacks [${allowedRoles.join(', ')}]`,
      });
      return res.status(403).json({
        error: `Forbidden: Requires one of roles [${allowedRoles.join(', ')}]. Your effective corporate role is ${effectiveRole}.`,
        requiredRoles: allowedRoles,
        effectiveRole,
      });
    });
  };
}

/**
 * Safely checks whether the request has an authenticated primary admin or assigned staff session
 * without writing a 401/403 response for unauthenticated public callers.
 */
export async function resolveOptionalStaffOrAdmin(req: AuthRequest): Promise<AuthRequest['dbUser'] | null> {
  if (req.dbUser) {
    const isPrimary = req.dbUser.role === 'admin' && isAuthorizedAdminEmail(req.dbUser.email);
    const isStaff = req.dbUser.role === 'staff' || req.dbUser.role === 'social_media_reviewer';
    return isPrimary || isStaff ? req.dbUser : null;
  }

  let token: string | null = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const raw = authHeader.split('Bearer ')[1]?.trim();
    if (raw && raw !== 'null' && raw !== 'undefined' && raw !== '[object Object]') {
      token = raw;
    }
  }
  if (!token && (req as any).cookies?.madecc_auth_session) {
    token = (req as any).cookies.madecc_auth_session;
  }
  if (!token) return null;

  const trimmed = token.trim();
  if (!trimmed || trimmed.toUpperCase().startsWith('ADMIN_BYPASS:') || trimmed.startsWith('META_REVIEWER_SESSION:')) {
    return null;
  }

  try {
    const dbSession = await validateDatabaseSession(trimmed);
    if (dbSession) {
      const enterpriseIdentity = await resolveNeonEnterpriseIdentity(dbSession.email);
      if (enterpriseIdentity.found && (!enterpriseIdentity.status || enterpriseIdentity.status === 'ACTIVE')) {
        const dbUser = await getOrCreateUser(
          dbSession.userId,
          dbSession.email,
          enterpriseIdentity.fullName || dbSession.email.split('@')[0] || 'Staff',
          enterpriseIdentity.isSuperAdmin
            ? { emailVerified: true }
            : {
                emailVerified: true,
                assignedRole: 'staff',
                assignedAdminRole: enterpriseIdentity.adminRole,
              }
        );
        req.dbUser = enterpriseIdentity.isSuperAdmin
          ? { ...dbUser, role: 'admin', adminRole: 'SUPER_ADMIN' }
          : dbUser;
        return req.dbUser;
      }

      const authz = await resolveAuthorizedLoginEmail(dbSession.email);
      if (!authz.authorized) return null;
      const dbUser = await getOrCreateUser(
        dbSession.userId,
        dbSession.email,
        authz.isPrimaryAdmin ? 'MADECC Admin' : authz.fullName || dbSession.email.split('@')[0] || 'Staff',
        authz.isPrimaryAdmin
          ? { emailVerified: true }
          : {
              emailVerified: true,
              assignedRole: authz.role as 'staff' | 'social_media_reviewer',
              assignedAdminRole: authz.adminRole,
            }
      );
      const isPrimary = isEnterpriseOrPrimaryAdmin(dbUser);
      const isStaff = dbUser.role === 'staff' || dbUser.role === 'social_media_reviewer';
      if (!isPrimary && !isStaff) return null;
      req.dbUser = dbUser;
      return dbUser;
    }

    if (trimmed.startsWith('MADECC_AUTH_')) return null;

    const decodedToken = await adminAuth.verifyIdToken(trimmed);
    const decodedEmail = (decodedToken.email || '').toLowerCase().trim();
    if (decodedToken.email_verified !== true) return null;
    const authz = await resolveAuthorizedLoginEmail(decodedEmail);
    if (!authz.authorized) return null;

    const dbUser = await getOrCreateUser(
      decodedToken.uid,
      decodedEmail,
      authz.fullName || decodedToken.name || decodedEmail.split('@')[0] || 'MADECC User',
      authz.isPrimaryAdmin
        ? { emailVerified: true }
        : {
            emailVerified: true,
            assignedRole: authz.role as 'staff' | 'social_media_reviewer',
            assignedAdminRole: authz.adminRole,
          }
    );
    const isPrimary = dbUser.role === 'admin' && isAuthorizedAdminEmail(dbUser.email);
    const isStaff = dbUser.role === 'staff' || dbUser.role === 'social_media_reviewer';
    if (!isPrimary && !isStaff) return null;
    req.dbUser = dbUser;
    return dbUser;
  } catch {
    return null;
  }
}




import crypto from 'crypto';
import express from 'express';
import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureEnterpriseAuthTables, resetEnterpriseTablesCacheForTests } from '../../db/ensureEnterpriseAuthTables.ts';
import { sendEmail, resolveSmtpSettings, type MailDispatchResult } from '../mailService.ts';
import {
  createDatabaseSession,
  revokeDatabaseSession,
  validateDatabaseSession,
} from '../../lib/sessionService.ts';
import { isAuthorizedAdminEmail, type AuthRequest } from '../../middleware/auth.ts';
import {
  constantTimeStringMatch,
  generateNumericCode,
  generateSecureToken,
  hashPasswordArgon2id,
  hashTokenSha256,
  validatePasswordStrength,
  verifyPasswordArgon2id,
} from './passwordService.ts';
import {
  ENTERPRISE_PORTALS,
  getBootstrapSecret,
  getSuperAdminTempPassword,
  getRequestHostname,
  getRequestOrigin,
  isRegisteredActiveDomain,
  normalizeHostname,
  recordLoginAudit,
  resolveDomainContextFromHost,
  resolveUserRolesAndPermissions,
  validateRedirectUri,
  verifyDomainDnsTxtRecord,
} from './enterpriseIdentityService.ts';

// Simple in-memory rate limiter for auth endpoints (per IP + endpoint bucket)
const authRateMap = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cur = authRateMap.get(key);
  if (!cur || cur.resetAt <= now) {
    authRateMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (cur.count >= maxRequests) return false;
  cur.count++;
  return true;
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSmtpFailureMessage(sendRes?: MailDispatchResult | null): string {
  const code = String(sendRes?.code || '').toUpperCase();
  const raw = String(sendRes?.error || '').toLowerCase();

  if (code === 'SMTP_NOT_CONFIGURED' || sendRes?.configured === false) {
    return 'Email delivery (SMTP) is not configured in this environment. Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS (for Gmail, use a 16-character App Password) in your hosting environment variables, or configure SMTP under Admin → Website Settings → Email & SMTP.';
  }
  if (raw.includes('decrypt')) {
    return 'Saved SMTP credentials could not be decrypted. Verify INTEGRATION_ENCRYPTION_KEY or re-save your SMTP password in Admin settings.';
  }
  if (code === 'EAUTH' || raw.includes('invalid login') || raw.includes('username and password not accepted') || raw.includes('535')) {
    return 'SMTP server rejected the login credentials. Verify SMTP_USER and SMTP_PASS (for Gmail, make sure 2-Step Verification is enabled and use a 16-character App Password).';
  }
  if (
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNECTION' ||
    code === 'ESOCKET' ||
    code === 'ENOTFOUND' ||
    raw.includes('timeout')
  ) {
    return 'Could not reach the SMTP server before timeout. Verify SMTP_HOST, SMTP_PORT (465 SSL or 587 STARTTLS), and outbound network access.';
  }
  return 'Could not deliver the verification email via SMTP. Check your SMTP host, port, encryption mode, and credentials, then try again.';
}

function cookieOpts(req: express.Request, maxAge?: number): express.CookieOptions {
  const isHttps = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production');
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    ...(isHttps ? { partitioned: true } : {}),
    ...(typeof maxAge === 'number' ? { maxAge } : {}),
  } as express.CookieOptions;
}

export function extractSessionToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const raw = authHeader.slice(7).trim();
    if (raw && raw !== 'null' && raw !== 'undefined') return raw;
  }
  const cookieTok = (req as any).cookies?.madecc_auth_session;
  return typeof cookieTok === 'string' && cookieTok.trim() ? cookieTok.trim() : null;
}

export interface AuthenticatedEnterpriseUser {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: string;
  adminRole: string | null;
  mustChangePassword: boolean;
  access: Awaited<ReturnType<typeof resolveUserRolesAndPermissions>>;
}

export async function resolveAuthenticatedEnterpriseUser(req: express.Request): Promise<AuthenticatedEnterpriseUser | null> {
  const token = extractSessionToken(req);
  if (!token) return null;
  const session = await validateDatabaseSession(token);
  if (!session) return null;
  const activePool = pool || getOrInitPool();
  if (!activePool) return null;

  await ensureEnterpriseAuthTables();
  const userRes = await activePool.query(
    `SELECT id, uid, email, name, role, admin_role FROM users WHERE LOWER(email) = $1 LIMIT 1;`,
    [session.email.toLowerCase().trim()]
  );
  const u = userRes.rows[0];
  if (!u) return null;

  const credRes = await activePool.query(
    `SELECT status, must_change_password FROM user_credentials WHERE user_id = $1 LIMIT 1;`,
    [u.id]
  );
  const credStatus = credRes.rows[0]?.status;
  if (credStatus && credStatus !== 'ACTIVE') return null;

  const access = await resolveUserRolesAndPermissions(Number(u.id), u.role, u.admin_role);
  return {
    id: Number(u.id),
    uid: String(u.uid),
    email: String(u.email),
    name: String(u.name || u.email),
    role: String(u.role),
    adminRole: u.admin_role || null,
    mustChangePassword: Boolean(credRes.rows[0]?.must_change_password),
    access,
  };
}

function requireNeonAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  resolveAuthenticatedEnterpriseUser(req)
    .then((user) => {
      if (!user) {
        return res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
      }
      (req as any).enterpriseUser = user;
      next();
    })
    .catch((err) => {
      console.error('[ENTERPRISE_AUTH_MIDDLEWARE_ERROR]', err);
      res.status(500).json({ success: false, error: 'Authentication verification failed.' });
    });
}

function requireEnterprisePermission(permissionCode: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    requireNeonAuth(req, res, () => {
      const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
      const isLegacyPrimary = user.role === 'admin' && isAuthorizedAdminEmail(user.email);
      if (user.access.isSuperAdmin || isLegacyPrimary || user.access.permissions.includes(permissionCode)) {
        return next();
      }
      return res.status(403).json({
        success: false,
        error: `Access denied. Missing required permission: ${permissionCode}.`,
      });
    });
  };
}

function requireSameOriginOrHeader(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) return next();
  if (req.headers['x-requested-with']) return next();
  const hasCookie = Boolean((req as any).cookies?.madecc_auth_session);
  if (!hasCookie) return next();

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return next();
  try {
    const originHost = normalizeHostname(new URL(origin).hostname);
    const reqHost = getRequestHostname(req.headers);
    if (originHost && reqHost && originHost === reqHost) return next();
    isRegisteredActiveDomain(originHost)
      .then((ok) => {
        if (ok) return next();
        return res.status(403).json({ success: false, error: 'Cross-origin request blocked.' });
      })
      .catch(() => res.status(403).json({ success: false, error: 'Cross-origin request blocked.' }));
  } catch {
    return res.status(403).json({ success: false, error: 'Invalid request origin.' });
  }
}

export function setupEnterpriseAuthRoutes(app: express.Application) {
  app.use(['/api/enterprise-auth', '/api/enterprise-admin'], requireSameOriginOrHeader);
  // =========================================================================
  // 1. PUBLIC DOMAIN CONTEXT & AUTH STATUS (NO SECRETS, NO ALLOWLIST LEAK)
  // =========================================================================
  app.get('/api/public/domain-context', async (req, res) => {
    try {
      const host = getRequestHostname(req.headers);
      const ctx = await resolveDomainContextFromHost(host);
      res.json({ success: true, context: ctx });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Unable to resolve domain context.' });
    }
  });

  app.get('/api/enterprise-auth/status', async (req, res) => {
    const activePool = pool || getOrInitPool();
    const host = getRequestHostname(req.headers);
    let domainCtx: any;
    try {
      domainCtx = await resolveDomainContextFromHost(host);
    } catch {
      domainCtx = { domain: host || 'default', siteName: 'MADECC GROUP' };
    }
    const smtpStatus = await resolveSmtpSettings()
      .then((cfg) => Boolean(cfg.enabled && cfg.host && cfg.user && cfg.pass))
      .catch(() => false);
    if (!activePool) {
      return res.json({
        success: true,
        databaseConfigured: false,
        claimingOpen: false,
        bootstrapConfigured: Boolean(getBootstrapSecret()),
        tempPasswordConfigured: Boolean(getSuperAdminTempPassword()),
        smtpConfigured: smtpStatus,
        domain: domainCtx,
      });
    }
    try {
      await ensureEnterpriseAuthTables();
      const ownRes = await activePool.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 LIMIT 1;`);
      const own = ownRes.rows[0];
      const claimed = Boolean(own?.claimed || own?.claim_disabled);
      return res.json({
        success: true,
        databaseConfigured: true,
        claimingOpen: !claimed,
        bootstrapConfigured: Boolean(getBootstrapSecret()),
        tempPasswordConfigured: Boolean(getSuperAdminTempPassword()),
        smtpConfigured: smtpStatus,
        domain: domainCtx,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Unable to load auth status.' });
    }
  });

  // =========================================================================
  // 2. SECURE FIRST-TIME SUPER ADMIN CLAIMING
  //    Requires: unclaimed DB + allowlisted email + deployment bootstrap secret
  //              + verified 6-digit email code + strong Argon2id password.
  // =========================================================================
  app.post('/api/enterprise-auth/claim/request-code', async (req, res) => {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(`claim-req:${ip}`, 5, 15 * 60 * 1000)) {
        return res.status(429).json({ success: false, error: 'Too many claiming attempts. Please wait 15 minutes.' });
      }
      const activePool = pool || getOrInitPool();
      if (!activePool) {
        return res.status(503).json({ success: false, error: 'Neon PostgreSQL database is not configured (DATABASE_URL missing).' });
      }

      const email = String(req.body?.email || '').toLowerCase().trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return res.status(400).json({ success: false, error: 'Enter a valid administrator email address.' });
      }

      const bootstrapToken = String(req.body?.bootstrapToken || '').trim();
      const expectedBootstrap = getBootstrapSecret();
      const host = getRequestHostname(req.headers);

      if (!expectedBootstrap) {
        return res.status(503).json({
          success: false,
          code: 'BOOTSTRAP_SECRET_MISSING',
          error: 'Initial claiming is locked because SUPER_ADMIN_BOOTSTRAP_TOKEN is not configured (must be at least 16 characters) in the server environment.',
        });
      }

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({
          success: false,
          code: 'AUTH_SCHEMA_UNAVAILABLE',
          error: 'Could not verify the authentication tables in Neon PostgreSQL. Confirm DATABASE_URL points to a writable database and retry.',
        });
      }

      const ownRes = await activePool.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 LIMIT 1;`);
      if (ownRes.rows[0]?.claimed || ownRes.rows[0]?.claim_disabled) {
        await recordLoginAudit({ email, action: 'CLAIM_REQUEST', status: 'BLOCKED', domain: host, ipAddress: ip, userAgent: req.headers['user-agent'], details: 'Blocked claim attempt after ownership already claimed.' });
        return res.status(403).json({ success: false, error: 'Super Admin ownership has already been claimed. Public claiming is disabled.' });
      }

      if (!constantTimeStringMatch(bootstrapToken, expectedBootstrap)) {
        await recordLoginAudit({ email, action: 'CLAIM_REQUEST', status: 'FAILED', domain: host, ipAddress: ip, userAgent: req.headers['user-agent'], details: 'Invalid bootstrap authorization token.' });
        return res.status(403).json({ success: false, error: 'Invalid deployment authorization secret.' });
      }

      const allowRes = await activePool.query(
        `SELECT id, email FROM super_admin_claim_allowlist WHERE LOWER(email) = $1 AND is_active = TRUE LIMIT 1;`,
        [email]
      );
      if (allowRes.rows.length === 0) {
        await recordLoginAudit({ email, action: 'CLAIM_REQUEST', status: 'BLOCKED', domain: host, ipAddress: ip, userAgent: req.headers['user-agent'], details: 'Email not on super_admin_claim_allowlist.' });
        return res.status(403).json({ success: false, error: 'This email address is not authorized to claim the Super Admin portal.' });
      }

      const rawToken = generateSecureToken(32);
      const tokenHash = hashTokenSha256(rawToken);
      const code = generateNumericCode(6);
      const expiresAt = new Date(Date.now() + 20 * 60 * 1000);

      await activePool.query(
        `INSERT INTO email_verification_tokens (email, purpose, token_hash, code_hash, requested_domain, expires_at)
         VALUES ($1, 'SUPER_ADMIN_CLAIM', $2, $3, $4, $5);`,
        [email, tokenHash, hashTokenSha256(code), host, expiresAt]
      );

      const origin = getRequestOrigin(req);
      const domainCtx = await resolveDomainContextFromHost(host);
      const sendRes = await sendEmail(
        email,
        `${domainCtx.siteName} — Super Admin Verification Code`,
        `Your one-time Super Admin claiming verification code is: ${code}\n\nThis code expires in 20 minutes.\nPortal: ${origin}/claim-admin`,
        `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 12px;color:#0f172a;">Super Admin Verification Code</h2>
          <p style="font-size:15px;color:#334155;">Use this one-time code to complete your Super Admin portal claiming on <strong>${escapeHtml(domainCtx.siteName)}</strong>:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;padding:18px;background:#0f172a;color:#f59e0b;border-radius:10px;margin:20px 0;">${escapeHtml(code)}</div>
          <p style="font-size:13px;color:#64748b;">This code expires in 20 minutes. If you did not request this, ignore this message.</p>
        </div>`
      );

      await recordLoginAudit({
        email,
        action: 'CLAIM_CODE_SENT',
        status: sendRes?.ok ? 'SUCCESS' : 'FAILED',
        domain: host,
        ipAddress: ip,
        userAgent: req.headers['user-agent'],
        details: sendRes?.ok ? 'Verification code emailed via SMTP.' : `SMTP failed (${sendRes?.code || 'ERROR'}): ${sendRes?.error || 'not configured'}`,
      });

      if (!sendRes?.ok) {
        await activePool.query(`DELETE FROM email_verification_tokens WHERE token_hash = $1;`, [tokenHash]).catch(() => {});
        return res.status(503).json({
          success: false,
          code: sendRes?.code || 'SMTP_SEND_FAILED',
          error: formatSmtpFailureMessage(sendRes),
        });
      }

      return res.json({
        success: true,
        claimToken: rawToken,
        message: `A 6-digit verification code has been sent to ${email}. It expires in 20 minutes.`,
      });
    } catch (err: any) {
      console.error('[CLAIM_REQUEST_CODE_ERROR]', err?.code || '', err?.message || err);
      return res.status(500).json({
        success: false,
        code: 'CLAIM_REQUEST_FAILED',
        error: 'Unable to process the verification code request right now. Please confirm Neon PostgreSQL and SMTP settings, then try again.',
      });
    }
  });

  app.post('/api/enterprise-auth/claim/complete', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`claim-done:${ip}`, 8, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, error: 'Too many attempts. Please wait 15 minutes.' });
    }
    const activePool = pool || getOrInitPool();
    if (!activePool) {
      return res.status(503).json({ success: false, error: 'Neon PostgreSQL database is not configured.' });
    }

    const email = String(req.body?.email || '').toLowerCase().trim();
    const bootstrapToken = String(req.body?.bootstrapToken || '').trim();
    const claimToken = String(req.body?.claimToken || '').trim();
    const code = String(req.body?.code || '').trim();
    const fullName = String(req.body?.fullName || 'Super Admin').trim().slice(0, 120);
    const password = String(req.body?.password || '');
    const host = getRequestHostname(req.headers);

    const expectedBootstrap = getBootstrapSecret();
    if (!expectedBootstrap || !constantTimeStringMatch(bootstrapToken, expectedBootstrap)) {
      return res.status(403).json({ success: false, error: 'Invalid deployment authorization secret.' });
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, error: pwCheck.errors.join(' ') });
    }

    let tok: any;
    try {
      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({ success: false, error: 'Authentication tables are not ready in Neon PostgreSQL.' });
      }
      const ownRes = await activePool.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 LIMIT 1;`);
      if (ownRes.rows[0]?.claimed || ownRes.rows[0]?.claim_disabled) {
        return res.status(403).json({ success: false, error: 'Super Admin ownership has already been claimed.' });
      }

      const tokRes = await activePool.query(
        `SELECT id, code_hash, expires_at, used_at FROM email_verification_tokens
         WHERE token_hash = $1 AND LOWER(email) = $2 AND purpose = 'SUPER_ADMIN_CLAIM' LIMIT 1;`,
        [hashTokenSha256(claimToken), email]
      );
      tok = tokRes.rows[0];
      if (!tok || tok.used_at || new Date(tok.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ success: false, error: 'Verification token is invalid or expired.' });
      }
      if (!tok.code_hash || !constantTimeStringMatch(hashTokenSha256(code), tok.code_hash)) {
        await recordLoginAudit({ email, action: 'CLAIM_COMPLETE', status: 'FAILED', domain: host, ipAddress: ip, details: 'Invalid 6-digit verification code.' });
        return res.status(400).json({ success: false, error: 'Invalid 6-digit verification code.' });
      }
    } catch (preErr: any) {
      console.error('[CLAIM_COMPLETE_PRECHECK_ERROR]', preErr?.code || '', preErr?.message || preErr);
      return res.status(500).json({ success: false, error: 'Unable to verify your claiming token right now. Please try again.' });
    }

    const client = await activePool.connect();
    try {
      await client.query('BEGIN');
      // Double-check atomic lock
      const lockRes = await client.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 FOR UPDATE;`);
      if (lockRes.rows[0]?.claimed || lockRes.rows[0]?.claim_disabled) {
        await client.query('ROLLBACK');
        return res.status(403).json({ success: false, error: 'Super Admin ownership has already been claimed.' });
      }

      const passwordHash = hashPasswordArgon2id(password);
      const userHasLegacyPwCol = Boolean(
        (await client.query(
          `SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'password_hash' LIMIT 1;`
        )).rows[0]
      );

      // Upsert user into authoritative users table
      const uid = `neon_${crypto.randomUUID()}`;
      const existingUser = await client.query(`SELECT id, uid FROM users WHERE LOWER(email) = $1 LIMIT 1;`, [email]);
      let userId: number;
      let userUid: string;
      if (existingUser.rows[0]) {
        userId = Number(existingUser.rows[0].id);
        userUid = String(existingUser.rows[0].uid);
        if (userHasLegacyPwCol) {
          await client.query(
            `UPDATE users SET name = $1, role = 'admin', admin_role = 'SUPER_ADMIN', password_hash = $3 WHERE id = $2;`,
            [fullName, userId, passwordHash]
          );
        } else {
          await client.query(
            `UPDATE users SET name = $1, role = 'admin', admin_role = 'SUPER_ADMIN' WHERE id = $2;`,
            [fullName, userId]
          );
        }
      } else {
        const ins = userHasLegacyPwCol
          ? await client.query(
              `INSERT INTO users (uid, email, name, role, admin_role, password_hash, theme, created_at) VALUES ($1, $2, $3, 'admin', 'SUPER_ADMIN', $4, 'dark', NOW()) RETURNING id, uid;`,
              [uid, email, fullName, passwordHash]
            )
          : await client.query(
              `INSERT INTO users (uid, email, name, role, admin_role, theme, created_at) VALUES ($1, $2, $3, 'admin', 'SUPER_ADMIN', 'dark', NOW()) RETURNING id, uid;`,
              [uid, email, fullName]
            );
        userId = Number(ins.rows[0].id);
        userUid = String(ins.rows[0].uid);
      }
      await client.query(
        `INSERT INTO user_credentials (user_id, email, password_hash, hash_algorithm, password_changed_at, email_verified_at, status, updated_at)
         VALUES ($1, $2, $3, 'argon2id', NOW(), NOW(), 'ACTIVE', NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           password_hash = EXCLUDED.password_hash,
           hash_algorithm = 'argon2id',
           password_changed_at = NOW(),
           email_verified_at = NOW(),
           status = 'ACTIVE',
           failed_attempts = 0,
           locked_until = NULL,
           updated_at = NOW();`,
        [userId, email, passwordHash]
      );

      // Assign super_admin role
      await client.query(
        `INSERT INTO user_roles (user_id, role_id, is_primary, assigned_by)
         SELECT $1, id, TRUE, 'initial_claim' FROM roles WHERE slug = 'super_admin'
         ON CONFLICT (user_id, role_id) DO UPDATE SET is_primary = TRUE;`,
        [userId]
      );

      await client.query(`UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1;`, [tok.id]);
      await client.query(`UPDATE super_admin_claim_allowlist SET claimed_at = NOW() WHERE LOWER(email) = $1;`, [email]);
      await client.query(
        `UPDATE platform_ownership SET claimed = TRUE, claimed_by_user_id = $1, claimed_by_email = $2, claimed_at = NOW(), claim_disabled = TRUE, updated_at = NOW() WHERE id = 1;`,
        [userId, email]
      );
      await client.query('COMMIT');

      await recordLoginAudit({
        userId,
        email,
        action: 'SUPER_ADMIN_CLAIMED',
        status: 'SUCCESS',
        domain: host,
        ipAddress: ip,
        userAgent: req.headers['user-agent'],
        details: 'Initial Super Admin claimed ownership; public claiming disabled.',
      });

      const sess = await createDatabaseSession(userUid, email, 'admin');
      res.cookie('madecc_auth_session', sess.sessionToken, cookieOpts(req, 7 * 24 * 60 * 60 * 1000));
      const access = await resolveUserRolesAndPermissions(userId, 'admin', 'SUPER_ADMIN');
      return res.json({
        success: true,
        sessionToken: sess.sessionToken,
        user: { id: userId, uid: userUid, email, name: fullName, role: 'admin', adminRole: 'SUPER_ADMIN' },
        access,
        message: 'Super Admin ownership claimed successfully. Public claiming is now permanently disabled.',
      });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[CLAIM_COMPLETE_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Failed to complete Super Admin claiming.' });
    } finally {
      client.release();
    }
  });

  // One-time Super Admin claiming via environment-configured SUPER_ADMIN_TEMP_PASSWORD
  // Requires: unclaimed DB + allowlisted email + matching server env temp password
  //           + strong permanent password different from the temp password.
  app.post('/api/enterprise-auth/claim/temp-password', async (req, res) => {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(`claim-temp:${ip}`, 8, 15 * 60 * 1000)) {
        return res.status(429).json({ success: false, error: 'Too many claiming attempts. Please wait 15 minutes.' });
      }
      const activePool = pool || getOrInitPool();
      if (!activePool) {
        return res.status(503).json({ success: false, error: 'Neon PostgreSQL database is not configured (DATABASE_URL missing).' });
      }

      const email = String(req.body?.email || '').toLowerCase().trim();
      const tempPassword = String(req.body?.tempPassword || '');
      const fullName = String(req.body?.fullName || 'Super Admin').trim().slice(0, 120) || 'Super Admin';
      const newPassword = String(req.body?.newPassword || '');
      const host = getRequestHostname(req.headers);

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return res.status(400).json({ success: false, error: 'Enter a valid administrator email address.' });
      }

      const expectedTemp = getSuperAdminTempPassword();
      if (!expectedTemp) {
        return res.status(503).json({
          success: false,
          code: 'TEMP_PASSWORD_MISSING',
          error: 'Temporary-password claiming is disabled because SUPER_ADMIN_TEMP_PASSWORD is not configured (min 12 characters) in the server environment variables.',
        });
      }

      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.valid) {
        return res.status(400).json({ success: false, error: pwCheck.errors.join(' ') });
      }
      if (constantTimeStringMatch(newPassword, expectedTemp)) {
        return res.status(400).json({ success: false, error: 'Your new permanent password cannot match the temporary password.' });
      }

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({
          success: false,
          code: 'AUTH_SCHEMA_UNAVAILABLE',
          error: 'Could not verify the authentication tables in Neon PostgreSQL. Confirm DATABASE_URL points to a writable database and retry.',
        });
      }

      if (!constantTimeStringMatch(tempPassword, expectedTemp)) {
        await recordLoginAudit({
          email,
          action: 'CLAIM_TEMP_PASSWORD',
          status: 'FAILED',
          domain: host,
          ipAddress: ip,
          userAgent: req.headers['user-agent'],
          details: 'Invalid temporary password supplied during claim.',
        });
        return res.status(403).json({ success: false, error: 'Invalid email address or temporary password.' });
      }

      // Hash with Argon2id before acquiring row locks so platform_ownership isn't locked during CPU work.
      const passwordHash = hashPasswordArgon2id(newPassword);

      const executeClaimTx = async (): Promise<
        | { ok: false; status: number; code: string; error: string }
        | { ok: true; userId: number; userUid: string }
      > => {
        const client = await activePool.connect();
        try {
          await client.query('BEGIN');
          let lockRes = await client.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 FOR UPDATE;`);
          if (!lockRes.rows[0]) {
            await client.query(`INSERT INTO platform_ownership (id, claimed, claim_disabled) VALUES (1, FALSE, FALSE) ON CONFLICT (id) DO NOTHING;`);
            lockRes = await client.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 FOR UPDATE;`);
          }
          if (lockRes.rows[0]?.claimed || lockRes.rows[0]?.claim_disabled) {
            await client.query('ROLLBACK');
            await recordLoginAudit({
              email,
              action: 'CLAIM_TEMP_PASSWORD',
              status: 'BLOCKED',
              domain: host,
              ipAddress: ip,
              userAgent: req.headers['user-agent'],
              details: 'Blocked temp-password claim after ownership already claimed.',
            });
            return {
              ok: false,
              status: 403,
              code: 'ALREADY_CLAIMED',
              error: 'Super Admin ownership has already been claimed. Public claiming is permanently disabled.',
            };
          }

          const allowRes = await client.query(
            `SELECT id, email FROM super_admin_claim_allowlist WHERE LOWER(email) = $1 AND is_active = TRUE LIMIT 1;`,
            [email]
          );
          if (allowRes.rows.length === 0) {
            await client.query('ROLLBACK');
            await recordLoginAudit({
              email,
              action: 'CLAIM_TEMP_PASSWORD',
              status: 'BLOCKED',
              domain: host,
              ipAddress: ip,
              userAgent: req.headers['user-agent'],
              details: 'Email not on super_admin_claim_allowlist.',
            });
            return {
              ok: false,
              status: 403,
              code: 'EMAIL_NOT_ALLOWLISTED',
              error: 'This email address is not authorized to claim the Super Admin portal.',
            };
          }

          const userHasLegacyPwCol = Boolean(
            (await client.query(
              `SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'password_hash' LIMIT 1;`
            )).rows[0]
          );

          const existingUser = await client.query(`SELECT id, uid FROM users WHERE LOWER(email) = $1 LIMIT 1;`, [email]);
          let userId: number;
          let userUid: string;
          if (existingUser.rows[0]) {
            userId = Number(existingUser.rows[0].id);
            userUid = String(existingUser.rows[0].uid);
            if (userHasLegacyPwCol) {
              await client.query(
                `UPDATE users SET name = $1, role = 'admin', admin_role = 'SUPER_ADMIN', password_hash = $3 WHERE id = $2;`,
                [fullName, userId, passwordHash]
              );
            } else {
              await client.query(
                `UPDATE users SET name = $1, role = 'admin', admin_role = 'SUPER_ADMIN' WHERE id = $2;`,
                [fullName, userId]
              );
            }
          } else {
            const uid = `neon_${crypto.randomUUID()}`;
            const ins = userHasLegacyPwCol
              ? await client.query(
                  `INSERT INTO users (uid, email, name, role, admin_role, password_hash, theme, created_at) VALUES ($1, $2, $3, 'admin', 'SUPER_ADMIN', $4, 'dark', NOW()) RETURNING id, uid;`,
                  [uid, email, fullName, passwordHash]
                )
              : await client.query(
                  `INSERT INTO users (uid, email, name, role, admin_role, theme, created_at) VALUES ($1, $2, $3, 'admin', 'SUPER_ADMIN', 'dark', NOW()) RETURNING id, uid;`,
                  [uid, email, fullName]
                );
            userId = Number(ins.rows[0].id);
            userUid = String(ins.rows[0].uid);
          }

          // Clear any orphaned credential row holding the same email for a different user_id
          await client.query(`DELETE FROM user_credentials WHERE LOWER(email) = $1 AND user_id <> $2;`, [email, userId]);

          // Upsert Super Admin credential safely (works even if a legacy table lacked UNIQUE(user_id))
          const updatedCred = await client.query(
            `UPDATE user_credentials
             SET email = $2,
                 password_hash = $3,
                 hash_algorithm = 'argon2id',
                 must_change_password = FALSE,
                 password_changed_at = NOW(),
                 email_verified_at = NOW(),
                 status = 'ACTIVE',
                 failed_attempts = 0,
                 locked_until = NULL,
                 updated_at = NOW()
             WHERE user_id = $1;`,
            [userId, email, passwordHash]
          );
          if ((updatedCred.rowCount ?? 0) === 0) {
            await client.query(
              `INSERT INTO user_credentials (user_id, email, password_hash, hash_algorithm, must_change_password, password_changed_at, email_verified_at, status, failed_attempts, locked_until, created_at, updated_at)
               VALUES ($1, $2, $3, 'argon2id', FALSE, NOW(), NOW(), 'ACTIVE', 0, NULL, NOW(), NOW());`,
              [userId, email, passwordHash]
            );
          }

          // Assign super_admin role safely without failing if unique index differs
          const superRoleRes = await client.query(`SELECT id FROM roles WHERE slug = 'super_admin' LIMIT 1;`);
          const superRoleId = superRoleRes.rows[0]?.id;
          if (superRoleId) {
            const existingUr = await client.query(
              `UPDATE user_roles SET is_primary = TRUE WHERE user_id = $1 AND role_id = $2;`,
              [userId, superRoleId]
            );
            if ((existingUr.rowCount ?? 0) === 0) {
              await client.query(
                `INSERT INTO user_roles (user_id, role_id, is_primary, assigned_by, created_at)
                 VALUES ($1, $2, TRUE, 'temp_password_claim', NOW());`,
                [userId, superRoleId]
              );
            }
          }

          await client.query(`UPDATE super_admin_claim_allowlist SET claimed_at = NOW() WHERE LOWER(email) = $1;`, [email]);
          await client.query(
            `UPDATE platform_ownership SET claimed = TRUE, claimed_by_user_id = $1, claimed_by_email = $2, claimed_at = NOW(), claim_disabled = TRUE, updated_at = NOW() WHERE id = 1;`,
            [userId, email]
          );
          await client.query('COMMIT');
          return { ok: true, userId, userUid };
        } catch (txErr) {
          await client.query('ROLLBACK').catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      };

      let txOutcome: { ok: false; status: number; code: string; error: string } | { ok: true; userId: number; userUid: string };
      try {
        txOutcome = await executeClaimTx();
      } catch (firstErr: any) {
        const pgCode = String(firstErr?.code || '');
        if (pgCode === '42703' || pgCode === '42P01' || pgCode === '23502') {
          console.warn('[CLAIM_TEMP_PASSWORD_SCHEMA_RETRY]', pgCode, firstErr?.table || '', firstErr?.column || '', firstErr?.message || firstErr);
          resetEnterpriseTablesCacheForTests();
          const healed = await ensureEnterpriseAuthTables();
          if (!healed) {
            throw firstErr;
          }
          txOutcome = await executeClaimTx();
        } else {
          throw firstErr;
        }
      }

      if (txOutcome.ok === false) {
        return res.status(txOutcome.status).json({
          success: false,
          code: txOutcome.code,
          error: txOutcome.error,
        });
      }

      const { userId, userUid } = txOutcome;

      // Post-COMMIT operations must never turn a completed ownership claim into an HTTP 500
      await recordLoginAudit({
        userId,
        email,
        action: 'SUPER_ADMIN_CLAIMED',
        status: 'SUCCESS',
        domain: host,
        ipAddress: ip,
        userAgent: req.headers['user-agent'],
        details: 'Super Admin claimed ownership with temporary password and replaced it with a permanent Argon2id password; public claiming permanently disabled.',
      }).catch(() => {});

      const fallbackAccess = {
        roles: [{ id: 0, slug: 'super_admin', name: 'Super Admin', portalSlug: 'admin', department: 'Executive', isPrimary: true, tenantId: null }],
        permissions: ENTERPRISE_PORTALS.map((p) => p.requiredPermission).concat(['ownership:manage', 'platform:manage', 'roles:manage', 'domains:manage', 'staff:manage', 'audit:view', 'sessions:revoke']),
        primaryPortalSlug: 'admin',
        primaryPortalPath: '/enterprise-control',
        availablePortals: ENTERPRISE_PORTALS,
        isSuperAdmin: true,
      };
      const access = await resolveUserRolesAndPermissions(userId, 'admin', 'SUPER_ADMIN').catch((accErr) => {
        console.warn('[CLAIM_TEMP_PASSWORD_ACCESS_WARN]', accErr);
        return fallbackAccess;
      });
      const sess = await createDatabaseSession(userUid, email, 'admin');
      res.cookie('madecc_auth_session', sess.sessionToken, cookieOpts(req, 7 * 24 * 60 * 60 * 1000));

      return res.json({
        success: true,
        sessionToken: sess.sessionToken,
        mustChangePassword: false,
        user: { id: userId, uid: userUid, email, name: fullName, role: 'admin', adminRole: 'SUPER_ADMIN' },
        access,
        redirectPath: '/enterprise-control',
        message: 'Super Admin ownership claimed and permanent password saved. Public claiming is now permanently disabled.',
      });
    } catch (err: any) {
      const pgCode = String(err?.code || '');
      console.error('[CLAIM_TEMP_PASSWORD_ERROR]', pgCode, err?.constraint || '', err?.column || '', err?.table || '', err?.message || err);
      if (pgCode === '42703' || pgCode === '42P01') {
        const rawMsg = String(err?.message || '');
        const colMatch = rawMsg.match(/column "([a-zA-Z0-9_]+)"(?: of relation "([a-zA-Z0-9_]+)")? does not exist/i);
        const colDotMatch = rawMsg.match(/column ([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+) does not exist/i);
        const tblMatch = rawMsg.match(/relation "([a-zA-Z0-9_]+)" does not exist/i);
        const safeTarget = colMatch
          ? (colMatch[2] ? `${colMatch[2]}.${colMatch[1]}` : colMatch[1])
          : colDotMatch
            ? `${colDotMatch[1]}.${colDotMatch[2]}`
            : tblMatch
              ? tblMatch[1]
              : '';
        return res.status(500).json({
          success: false,
          code: 'AUTH_SCHEMA_MISMATCH',
          missing: safeTarget || undefined,
          error: safeTarget
            ? `Neon PostgreSQL schema mismatch (${pgCode}): missing ${safeTarget}. Verify the users and user_credentials tables are writable and retry.`
            : `Neon PostgreSQL schema mismatch (${pgCode}) while saving Super Admin credentials. Verify the users and user_credentials tables are writable and retry.`,
        });
      }
      if (pgCode === '23502') {
        const safeTbl = /^[a-zA-Z0-9_]+$/.test(String(err?.table || '')) ? String(err.table) : '';
        const safeCol = /^[a-zA-Z0-9_]+$/.test(String(err?.column || '')) ? String(err.column) : '';
        const msgMatch = String(err?.message || '').match(/null value in column "([a-zA-Z0-9_]+)"(?: of relation "([a-zA-Z0-9_]+)")?/i);
        const target =
          safeTbl && safeCol
            ? `${safeTbl}.${safeCol}`
            : msgMatch
              ? (msgMatch[2] ? `${msgMatch[2]}.${msgMatch[1]}` : msgMatch[1])
              : safeCol;
        return res.status(500).json({
          success: false,
          code: 'NOT_NULL_VIOLATION',
          missing: target || undefined,
          error: target
            ? `Neon PostgreSQL rejected a required column (${target}) with code 23502 while saving Super Admin credentials. Retry after redeploying.`
            : 'Neon PostgreSQL rejected a required column (code 23502) while saving Super Admin credentials. Retry after redeploying.',
        });
      }
      if (pgCode === '23505') {
        return res.status(409).json({
          success: false,
          code: 'ACCOUNT_CONFLICT',
          error: 'An existing administrator record conflicted with this email or account ID in Neon PostgreSQL.',
        });
      }
      if (pgCode === '42501') {
        return res.status(503).json({
          success: false,
          code: 'DATABASE_PERMISSION_DENIED',
          error: 'Neon PostgreSQL denied write permissions for the authentication tables.',
        });
      }
      if (pgCode === '08001' || pgCode === '08006' || pgCode === 'ECONNREFUSED' || pgCode === 'ETIMEDOUT' || pgCode === '57P01') {
        return res.status(503).json({
          success: false,
          code: 'DATABASE_UNAVAILABLE',
          error: 'Could not maintain a connection to Neon PostgreSQL while claiming Super Admin ownership. Please retry.',
        });
      }
      return res.status(500).json({
        success: false,
        code: pgCode ? `DB_${pgCode}` : 'CLAIM_TEMP_PASSWORD_FAILED',
        error: pgCode
          ? `Failed to complete temporary-password claiming (database code ${pgCode}). Please retry.`
          : 'Failed to complete temporary-password claiming.',
      });
    }
  });

  // =========================================================================
  // 3. NEON POSTGRESQL AUTHORITATIVE LOGIN / LOGOUT / SESSION ME
  // =========================================================================
  app.post('/api/enterprise-auth/login', async (req, res) => {
    try {
      const ip = getClientIp(req);
      const email = String(req.body?.email || '').toLowerCase().trim();
      const password = String(req.body?.password || '');
      const host = getRequestHostname(req.headers);

      if (!checkRateLimit(`login:${ip}:${email}`, 10, 15 * 60 * 1000)) {
        return res.status(429).json({ success: false, error: 'Too many login attempts. Please wait 15 minutes and try again.' });
      }

      const activePool = pool || getOrInitPool();
      if (!activePool) {
        return res.status(503).json({ success: false, error: 'Authentication database (Neon PostgreSQL) is not connected.' });
      }
      if (!email || !password) {
        return res.status(400).json({ success: false, error: 'Email and password are required.' });
      }

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({
          success: false,
          code: 'AUTH_SCHEMA_UNAVAILABLE',
          error: 'Could not verify the authentication tables in Neon PostgreSQL. Confirm DATABASE_URL points to a writable database and retry.',
        });
      }

      const rowRes = await activePool.query(
        `SELECT u.id, u.uid, u.email, u.name, u.role, u.admin_role,
                c.password_hash, c.status AS cred_status, c.failed_attempts, c.locked_until, c.must_change_password
         FROM users u
         INNER JOIN user_credentials c ON c.user_id = u.id
         WHERE LOWER(u.email) = $1
         LIMIT 1;`,
        [email]
      );
      const rec = rowRes.rows[0];
      if (!rec) {
        // First-time Super Admin sign-in using env-configured SUPER_ADMIN_TEMP_PASSWORD.
        // Only succeeds when platform_ownership is still unclaimed AND email is on allowlist.
        const expectedTemp = getSuperAdminTempPassword();
        if (expectedTemp && constantTimeStringMatch(password, expectedTemp)) {
          const client = await activePool.connect();
          try {
            await client.query('BEGIN');
            const lockRes = await client.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 FOR UPDATE;`);
            const isClaimed = Boolean(lockRes.rows[0]?.claimed || lockRes.rows[0]?.claim_disabled);
            const allowRes = !isClaimed
              ? await client.query(
                  `SELECT id, email FROM super_admin_claim_allowlist WHERE LOWER(email) = $1 AND is_active = TRUE LIMIT 1;`,
                  [email]
                )
              : { rows: [] };
            if (!isClaimed && allowRes.rows.length > 0) {
              const existingUser = await client.query(`SELECT id, uid, name FROM users WHERE LOWER(email) = $1 LIMIT 1;`, [email]);
              let userId: number;
              let userUid: string;
              let userName = 'Super Admin';
              if (existingUser.rows[0]) {
                userId = Number(existingUser.rows[0].id);
                userUid = String(existingUser.rows[0].uid);
                userName = String(existingUser.rows[0].name || 'Super Admin');
                await client.query(
                  `UPDATE users SET role = 'admin', admin_role = 'SUPER_ADMIN' WHERE id = $1;`,
                  [userId]
                );
              } else {
                const uid = `neon_${crypto.randomUUID()}`;
                const ins = await client.query(
                  `INSERT INTO users (uid, email, name, role, admin_role) VALUES ($1, $2, $3, 'admin', 'SUPER_ADMIN') RETURNING id, uid, name;`,
                  [uid, email, userName]
                );
                userId = Number(ins.rows[0].id);
                userUid = String(ins.rows[0].uid);
                userName = String(ins.rows[0].name || 'Super Admin');
              }

              const tempHash = hashPasswordArgon2id(expectedTemp);
              await client.query(
                `INSERT INTO user_credentials (user_id, email, password_hash, hash_algorithm, must_change_password, email_verified_at, status, last_login_at, failed_attempts, locked_until, updated_at)
                 VALUES ($1, $2, $3, 'argon2id', TRUE, NOW(), 'ACTIVE', NOW(), 0, NULL, NOW())
                 ON CONFLICT (user_id) DO UPDATE SET
                   email = EXCLUDED.email,
                   password_hash = EXCLUDED.password_hash,
                   hash_algorithm = 'argon2id',
                   must_change_password = TRUE,
                   email_verified_at = NOW(),
                   status = 'ACTIVE',
                   last_login_at = NOW(),
                   failed_attempts = 0,
                   locked_until = NULL,
                   updated_at = NOW();`,
                [userId, email, tempHash]
              );
              await client.query(
                `INSERT INTO user_roles (user_id, role_id, is_primary, assigned_by)
                 SELECT $1, id, TRUE, 'temp_password_login' FROM roles WHERE slug = 'super_admin'
                 ON CONFLICT (user_id, role_id) DO UPDATE SET is_primary = TRUE;`,
                [userId]
              );
              await client.query('COMMIT');

              await recordLoginAudit({
                userId,
                email,
                action: 'SUPER_ADMIN_TEMP_LOGIN',
                status: 'SUCCESS',
                domain: host,
                ipAddress: ip,
                userAgent: req.headers['user-agent'],
                details: 'Initial allowlisted Super Admin signed in with temporary password; permanent password change required before dashboard access.',
              });

              const access = await resolveUserRolesAndPermissions(userId, 'admin', 'SUPER_ADMIN');
              const sess = await createDatabaseSession(userUid, email, 'admin');
              res.cookie('madecc_auth_session', sess.sessionToken, cookieOpts(req, 7 * 24 * 60 * 60 * 1000));
              return res.json({
                success: true,
                sessionToken: sess.sessionToken,
                mustChangePassword: true,
                user: {
                  id: userId,
                  uid: userUid,
                  email,
                  name: userName,
                  role: 'admin',
                  adminRole: 'SUPER_ADMIN',
                },
                access,
                redirectPath: '/enterprise-control',
              });
            }
            await client.query('ROLLBACK');
          } catch (tempErr) {
            await client.query('ROLLBACK').catch(() => {});
            console.error('[TEMP_LOGIN_PROVISION_ERROR]', tempErr);
          } finally {
            client.release();
          }
        }
        await recordLoginAudit({ email, action: 'LOGIN', status: 'FAILED', domain: host, ipAddress: ip, userAgent: req.headers['user-agent'], details: 'No Neon credential record found.' });
        return res.status(401).json({ success: false, error: 'Invalid email address or password.' });
      }

      if (rec.cred_status !== 'ACTIVE') {
        await recordLoginAudit({ userId: rec.id, email, action: 'LOGIN', status: 'BLOCKED', domain: host, ipAddress: ip, details: `Account status is ${rec.cred_status}.` });
        return res.status(403).json({
          success: false,
          error: rec.cred_status === 'PENDING_INVITE'
            ? 'Your account has not been activated yet. Check your invitation email to set your password.'
            : 'Your account is suspended or deactivated. Contact the administrator.',
        });
      }

      if (rec.locked_until && new Date(rec.locked_until).getTime() > Date.now()) {
        await recordLoginAudit({ userId: rec.id, email, action: 'LOGIN', status: 'BLOCKED', domain: host, ipAddress: ip, details: 'Account temporarily locked due to repeated failures.' });
        return res.status(423).json({ success: false, error: 'Account is temporarily locked after repeated failed attempts. Try again in 15 minutes or reset your password.' });
      }

      const ok = verifyPasswordArgon2id(password, rec.password_hash);
      if (!ok) {
        const nextFails = Number(rec.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await activePool.query(
          `UPDATE user_credentials SET failed_attempts = $1, locked_until = $2, updated_at = NOW() WHERE user_id = $3;`,
          [nextFails, lockUntil, rec.id]
        );
        await recordLoginAudit({ userId: rec.id, email, action: 'LOGIN', status: 'FAILED', domain: host, ipAddress: ip, userAgent: req.headers['user-agent'], details: `Invalid password (attempt ${nextFails}).` });
        return res.status(401).json({ success: false, error: 'Invalid email address or password.' });
      }

      await activePool.query(
        `UPDATE user_credentials SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW() WHERE user_id = $1;`,
        [rec.id]
      );

      const access = await resolveUserRolesAndPermissions(Number(rec.id), rec.role, rec.admin_role);
      const sess = await createDatabaseSession(String(rec.uid), String(rec.email), String(rec.role));
      res.cookie('madecc_auth_session', sess.sessionToken, cookieOpts(req, 7 * 24 * 60 * 60 * 1000));

      await recordLoginAudit({
        userId: Number(rec.id),
        email,
        action: 'LOGIN',
        status: 'SUCCESS',
        domain: host,
        ipAddress: ip,
        userAgent: req.headers['user-agent'],
        details: `Authenticated via Neon Argon2id; redirected to ${access.primaryPortalPath}.`,
      });

      return res.json({
        success: true,
        sessionToken: sess.sessionToken,
        mustChangePassword: Boolean(rec.must_change_password),
        user: {
          id: Number(rec.id),
          uid: String(rec.uid),
          email: String(rec.email),
          name: String(rec.name),
          role: String(rec.role),
          adminRole: rec.admin_role || null,
        },
        access,
        redirectPath: access.primaryPortalPath,
      });
    } catch (err: any) {
      console.error('[ENTERPRISE_LOGIN_ERROR]', err?.code || '', err?.message || err);
      return res.status(500).json({
        success: false,
        code: 'LOGIN_ERROR',
        error: 'Unable to sign in right now due to a server or database error. Please retry shortly.',
      });
    }
  });

  app.post('/api/enterprise-auth/logout', async (req, res) => {
    try {
      const token = extractSessionToken(req);
      if (token) {
        await revokeDatabaseSession(token);
      }
    } catch (err: any) {
      console.warn('[ENTERPRISE_LOGOUT_WARN]', err?.message || err);
    }
    res.clearCookie('madecc_auth_session', cookieOpts(req));
    return res.json({ success: true, message: 'Signed out safely.' });
  });

  app.get('/api/enterprise-auth/me', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    return res.json({
      success: true,
      mustChangePassword: user.mustChangePassword,
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        name: user.name,
        role: user.role,
        adminRole: user.adminRole,
      },
      access: user.access,
    });
  });

  // =========================================================================
  // 4. PASSWORD RESET, CHANGE & STAFF INVITATION ACCEPTANCE
  // =========================================================================
  app.post('/api/enterprise-auth/password/forgot', async (req, res) => {
    try {
      const ip = getClientIp(req);
      if (!checkRateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000)) {
        return res.status(429).json({ success: false, error: 'Too many requests. Please wait 15 minutes.' });
      }
      const email = String(req.body?.email || '').toLowerCase().trim();
      const host = getRequestHostname(req.headers);
      const origin = getRequestOrigin(req);
      const safeRedirect = (await validateRedirectUri(req.body?.redirectUri, origin)) || origin;
      const genericMsg = 'If an active account matches that email address, a password reset link has been sent.';

      const activePool = pool || getOrInitPool();
      if (!activePool || !email) {
        return res.json({ success: true, message: genericMsg });
      }

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({
          success: false,
          code: 'AUTH_SCHEMA_UNAVAILABLE',
          error: 'Could not verify the authentication tables in Neon PostgreSQL. Confirm DATABASE_URL points to a writable database and retry.',
        });
      }

      const userRes = await activePool.query(
        `SELECT u.id, u.email, u.name
         FROM users u
         INNER JOIN user_credentials c ON c.user_id = u.id
         WHERE LOWER(u.email) = $1 OR LOWER(c.email) = $1
         LIMIT 1;`,
        [email]
      );
      const user = userRes.rows[0];
      if (!user) {
        await recordLoginAudit({ email, action: 'PASSWORD_RESET_REQUEST', status: 'INFO', domain: host, ipAddress: ip, details: 'Requested for non-existent email (anti-enumeration).' });
        return res.json({ success: true, message: genericMsg });
      }

      const rawToken = generateSecureToken(32);
      const tokenHash = hashTokenSha256(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await activePool.query(
        `INSERT INTO password_reset_tokens (user_id, email, token_hash, requested_domain, redirect_uri, expires_at, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6, $7);`,
        [user.id, email, tokenHash, host, safeRedirect, expiresAt, ip]
      );

      const resetLink = `${new URL(safeRedirect).origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const domainCtx = await resolveDomainContextFromHost(host);
      const sent = await sendEmail(
        email,
        `${domainCtx.siteName} — Reset Your Password`,
        `Hello ${user.name},\n\nUse this single-use link to reset your password (expires in 1 hour):\n${resetLink}\n\nIf you did not request this, ignore this email.`,
        `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 10px;color:#0f172a;">Password Reset Request</h2>
          <p style="font-size:15px;color:#334155;">Hello <strong>${escapeHtml(user.name)}</strong>, click the button below to choose a new password for <strong>${escapeHtml(domainCtx.siteName)}</strong>.</p>
          <p style="text-align:center;margin:24px 0;"><a href="${escapeHtml(resetLink)}" style="background:#f59e0b;color:#0f172a;font-weight:700;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Reset Password</a></p>
          <p style="font-size:12px;color:#64748b;">This single-use link expires in 1 hour.</p>
        </div>`
      );

      await recordLoginAudit({
        userId: Number(user.id),
        email,
        action: 'PASSWORD_RESET_REQUEST',
        status: sent?.ok ? 'SUCCESS' : 'FAILED',
        domain: host,
        ipAddress: ip,
        details: sent?.ok ? 'Reset link dispatched via SMTP.' : `SMTP send failed: ${sent?.error || 'not configured'}`,
      });

      if (!sent?.ok) {
        await activePool.query(`DELETE FROM password_reset_tokens WHERE token_hash = $1;`, [tokenHash]).catch(() => {});
        return res.status(503).json({
          success: false,
          code: sent?.code || 'SMTP_SEND_FAILED',
          error: formatSmtpFailureMessage(sent),
        });
      }
      return res.json({ success: true, message: genericMsg });
    } catch (err: any) {
      console.error('[PASSWORD_FORGOT_ERROR]', err?.code || '', err?.message || err);
      return res.status(500).json({
        success: false,
        error: 'Unable to process password reset request right now. Please try again later.',
      });
    }
  });

  app.post('/api/enterprise-auth/password/reset', async (req, res) => {
    try {
      const ip = getClientIp(req);
      const token = String(req.body?.token || '').trim();
      const newPassword = String(req.body?.password || '');
      const host = getRequestHostname(req.headers);

      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.valid) {
        return res.status(400).json({ success: false, error: pwCheck.errors.join(' ') });
      }
      const expectedTemp = getSuperAdminTempPassword();
      if (expectedTemp && constantTimeStringMatch(newPassword, expectedTemp)) {
        return res.status(400).json({ success: false, error: 'You cannot reuse the temporary bootstrap password as your permanent password.' });
      }
      const activePool = pool || getOrInitPool();
      if (!activePool || !token) {
        return res.status(400).json({ success: false, error: 'Invalid or missing reset token.' });
      }

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({ success: false, error: 'Authentication tables are not ready in Neon PostgreSQL.' });
      }
      const tokRes = await activePool.query(
        `SELECT id, user_id, email, expires_at, used_at FROM password_reset_tokens WHERE token_hash = $1 LIMIT 1;`,
        [hashTokenSha256(token)]
      );
      const tok = tokRes.rows[0];
      if (!tok || tok.used_at || new Date(tok.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ success: false, error: 'This password reset link is invalid or has expired.' });
      }

      const newHash = hashPasswordArgon2id(newPassword);
      await activePool.query(
        `UPDATE user_credentials SET password_hash = $1, hash_algorithm = 'argon2id', must_change_password = FALSE, password_changed_at = NOW(), failed_attempts = 0, locked_until = NULL, status = 'ACTIVE', updated_at = NOW() WHERE user_id = $2;`,
        [newHash, tok.user_id]
      );
      await activePool.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1;`, [tok.id]);
      await revokeDatabaseSession(undefined, String(tok.email));

      await recordLoginAudit({
        userId: Number(tok.user_id),
        email: String(tok.email),
        action: 'PASSWORD_RESET_COMPLETED',
        status: 'SUCCESS',
        domain: host,
        ipAddress: ip,
        details: 'Password updated with Argon2id; all prior sessions revoked.',
      });

      return res.json({ success: true, message: 'Password reset successfully. Please sign in with your new password.' });
    } catch (err: any) {
      console.error('[PASSWORD_RESET_ERROR]', err?.code || '', err?.message || err);
      return res.status(500).json({ success: false, error: 'Unable to reset password right now. Please try again.' });
    }
  });

  app.post('/api/enterprise-auth/password/change', requireNeonAuth, async (req, res) => {
    try {
      const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.valid) {
        return res.status(400).json({ success: false, error: pwCheck.errors.join(' ') });
      }
      if (!currentPassword) {
        return res.status(400).json({ success: false, error: 'Current password is required.' });
      }
      if (constantTimeStringMatch(currentPassword, newPassword)) {
        return res.status(400).json({ success: false, error: 'Your new password must be different from your current password.' });
      }
      const expectedTemp = getSuperAdminTempPassword();
      if (expectedTemp && constantTimeStringMatch(newPassword, expectedTemp)) {
        return res.status(400).json({ success: false, error: 'Your permanent password cannot match the temporary password.' });
      }

      const activePool = pool || getOrInitPool();
      if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({ success: false, error: 'Authentication tables are not ready in Neon PostgreSQL.' });
      }

      const credRes = await activePool.query(`SELECT password_hash FROM user_credentials WHERE user_id = $1 LIMIT 1;`, [user.id]);
      if (!credRes.rows[0] || !verifyPasswordArgon2id(currentPassword, credRes.rows[0].password_hash)) {
        return res.status(400).json({ success: false, error: 'Current password is incorrect.' });
      }

      const nextHash = hashPasswordArgon2id(newPassword);
      let ownershipJustClaimed = false;
      const client = await activePool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `UPDATE user_credentials
           SET password_hash = $1, hash_algorithm = 'argon2id', must_change_password = FALSE,
               password_changed_at = NOW(), failed_attempts = 0, locked_until = NULL, status = 'ACTIVE', updated_at = NOW()
           WHERE user_id = $2;`,
          [nextHash, user.id]
        );
        if (user.access.isSuperAdmin) {
          const lockRes = await client.query(`SELECT claimed, claim_disabled FROM platform_ownership WHERE id = 1 FOR UPDATE;`);
          if (!lockRes.rows[0]?.claimed && !lockRes.rows[0]?.claim_disabled) {
            await client.query(
              `UPDATE super_admin_claim_allowlist SET claimed_at = NOW() WHERE LOWER(email) = $1;`,
              [user.email.toLowerCase().trim()]
            );
            await client.query(
              `UPDATE platform_ownership
               SET claimed = TRUE, claimed_by_user_id = $1, claimed_by_email = $2, claimed_at = NOW(), claim_disabled = TRUE, updated_at = NOW()
               WHERE id = 1;`,
              [user.id, user.email.toLowerCase().trim()]
            );
            ownershipJustClaimed = true;
          }
        }
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      } finally {
        client.release();
      }

      // Revoke any other active sessions for this account while keeping the current session alive
      const currentToken = extractSessionToken(req) || '';
      if (currentToken) {
        await activePool.query(
          `UPDATE auth_sessions SET is_active = FALSE, revoked_at = NOW()
           WHERE LOWER(email) = $1 AND is_active = TRUE AND session_token <> $2;`,
          [user.email.toLowerCase().trim(), currentToken]
        ).catch(() => {});
      }

      if (ownershipJustClaimed) {
        await recordLoginAudit({
          userId: user.id,
          email: user.email,
          action: 'SUPER_ADMIN_CLAIMED',
          status: 'SUCCESS',
          domain: getRequestHostname(req.headers),
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
          details: 'Super Admin replaced temporary password with a permanent Argon2id password; public claiming permanently disabled.',
        });
      }
      await recordLoginAudit({
        userId: user.id,
        email: user.email,
        action: 'PASSWORD_CHANGED',
        status: 'SUCCESS',
        domain: getRequestHostname(req.headers),
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'],
        details: ownershipJustClaimed ? 'Mandatory initial password change completed.' : 'User changed password.',
      });

      return res.json({
        success: true,
        mustChangePassword: false,
        ownershipClaimed: ownershipJustClaimed,
        message: ownershipJustClaimed
          ? 'Permanent password saved and Super Admin claiming is now permanently locked.'
          : 'Password updated successfully.',
      });
    } catch (err: any) {
      console.error('[PASSWORD_CHANGE_ERROR]', err?.code || '', err?.message || err);
      return res.status(500).json({ success: false, error: 'Unable to update password right now. Please try again.' });
    }
  });

  app.post('/api/enterprise-auth/invite/accept', async (req, res) => {
    try {
      const token = String(req.body?.token || '').trim();
      const password = String(req.body?.password || '');
      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.valid) {
        return res.status(400).json({ success: false, error: pwCheck.errors.join(' ') });
      }
      const activePool = pool || getOrInitPool();
      if (!activePool || !token) {
        return res.status(400).json({ success: false, error: 'Invalid invitation link.' });
      }

      const tablesReady = await ensureEnterpriseAuthTables();
      if (!tablesReady) {
        return res.status(503).json({ success: false, error: 'Authentication tables are not ready in Neon PostgreSQL.' });
      }
      const tokRes = await activePool.query(
        `SELECT id, user_id, email, expires_at, used_at FROM email_verification_tokens WHERE token_hash = $1 AND purpose = 'STAFF_INVITE' LIMIT 1;`,
        [hashTokenSha256(token)]
      );
      const tok = tokRes.rows[0];
      if (!tok || tok.used_at || new Date(tok.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ success: false, error: 'Invitation link is invalid or expired. Ask the Super Admin to resend your invitation.' });
      }

      const passwordHash = hashPasswordArgon2id(password);
      await activePool.query(
        `INSERT INTO user_credentials (user_id, email, password_hash, hash_algorithm, email_verified_at, password_changed_at, status, updated_at)
         VALUES ($1, $2, $3, 'argon2id', NOW(), NOW(), 'ACTIVE', NOW())
         ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, email_verified_at = NOW(), password_changed_at = NOW(), status = 'ACTIVE', updated_at = NOW();`,
        [tok.user_id, tok.email, passwordHash]
      );
      await activePool.query(`UPDATE staff_profiles SET status = 'ACTIVE', updated_at = NOW() WHERE user_id = $1;`, [tok.user_id]);
      await activePool.query(`UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1;`, [tok.id]);

      const userRow = await activePool.query(`SELECT id, uid, email, name, role, admin_role FROM users WHERE id = $1 LIMIT 1;`, [tok.user_id]);
      const u = userRow.rows[0];
      const access = await resolveUserRolesAndPermissions(Number(u.id), u.role, u.admin_role);
      const sess = await createDatabaseSession(String(u.uid), String(u.email), String(u.role));
      res.cookie('madecc_auth_session', sess.sessionToken, cookieOpts(req, 7 * 24 * 60 * 60 * 1000));

      await recordLoginAudit({ userId: Number(u.id), email: String(u.email), action: 'STAFF_INVITE_ACCEPTED', status: 'SUCCESS', domain: getRequestHostname(req.headers), ipAddress: getClientIp(req), details: `Activated account; assigned portal ${access.primaryPortalPath}.` });

      return res.json({
        success: true,
        sessionToken: sess.sessionToken,
        user: { id: Number(u.id), uid: String(u.uid), email: String(u.email), name: String(u.name), role: String(u.role), adminRole: u.admin_role || null },
        access,
        redirectPath: access.primaryPortalPath,
      });
    } catch (err: any) {
      console.error('[INVITE_ACCEPT_ERROR]', err?.code || '', err?.message || err);
      return res.status(500).json({ success: false, error: 'Unable to activate staff account right now. Please try again.' });
    }
  });

  // =========================================================================
  // 5. SHORT-LIVED CROSS-DOMAIN AUTH CODE EXCHANGE (NO COOKIE SHARING ASSUMED)
  // =========================================================================
  app.post('/api/enterprise-auth/cross-domain/issue', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const rawTarget = String(req.body?.redirectUri || '').trim();
    if (!rawTarget) {
      return res.status(400).json({ success: false, error: 'Target redirectUri is required.' });
    }
    const validated = await validateRedirectUri(rawTarget, getRequestOrigin(req));
    if (!validated) {
      return res.status(403).json({ success: false, error: 'Target domain is not registered or allowed for cross-domain authentication.' });
    }
    const targetHost = new URL(validated).hostname.toLowerCase();
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });

    const code = generateSecureToken(24);
    const expiresAt = new Date(Date.now() + 60 * 1000); // 60 seconds single-use
    await activePool.query(
      `INSERT INTO cross_domain_auth_codes (code_hash, user_id, email, target_domain, redirect_uri, portal_slug, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7);`,
      [hashTokenSha256(code), user.id, user.email, targetHost, validated, user.access.primaryPortalSlug, expiresAt]
    );
    return res.json({ success: true, code, expiresAt: expiresAt.toISOString(), targetDomain: targetHost, redirectUri: validated });
  });

  app.post('/api/enterprise-auth/cross-domain/exchange', async (req, res) => {
    const code = String(req.body?.code || '').trim();
    const host = getRequestHostname(req.headers);
    const activePool = pool || getOrInitPool();
    if (!activePool || !code) {
      return res.status(400).json({ success: false, error: 'Invalid authorization code.' });
    }
    const rowRes = await activePool.query(
      `SELECT id, user_id, email, target_domain, expires_at, used_at FROM cross_domain_auth_codes WHERE code_hash = $1 LIMIT 1;`,
      [hashTokenSha256(code)]
    );
    const row = rowRes.rows[0];
    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      return res.status(400).json({ success: false, error: 'Authorization code is invalid or expired.' });
    }
    if (host && normalizeHostname(row.target_domain) !== host) {
      return res.status(403).json({ success: false, error: 'Authorization code was issued for a different domain.' });
    }
    await activePool.query(`UPDATE cross_domain_auth_codes SET used_at = NOW() WHERE id = $1;`, [row.id]);
    const uRes = await activePool.query(`SELECT id, uid, email, name, role, admin_role FROM users WHERE id = $1 LIMIT 1;`, [row.user_id]);
    const u = uRes.rows[0];
    if (!u) return res.status(404).json({ success: false, error: 'Account not found.' });

    const sess = await createDatabaseSession(String(u.uid), String(u.email), String(u.role));
    res.cookie('madecc_auth_session', sess.sessionToken, cookieOpts(req, 7 * 24 * 60 * 60 * 1000));
    const access = await resolveUserRolesAndPermissions(Number(u.id), u.role, u.admin_role);
    return res.json({ success: true, sessionToken: sess.sessionToken, user: u, access, redirectPath: access.primaryPortalPath });
  });

  // =========================================================================
  // 6. SUPER ADMIN: OWNERSHIP ALLOWLIST, ROLES, PERMISSIONS & AUDIT LOGS
  // =========================================================================
  app.get('/api/enterprise-admin/claim-allowlist', requireEnterprisePermission('ownership:manage'), async (_req, res) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.json({ success: true, items: [], ownership: null });
    await ensureEnterpriseAuthTables();
    const [listRes, ownRes] = await Promise.all([
      activePool.query(`SELECT * FROM super_admin_claim_allowlist ORDER BY created_at ASC;`),
      activePool.query(`SELECT * FROM platform_ownership WHERE id = 1 LIMIT 1;`),
    ]);
    res.json({ success: true, items: listRes.rows, ownership: ownRes.rows[0] || null });
  });

  app.post('/api/enterprise-admin/claim-allowlist', requireEnterprisePermission('ownership:manage'), async (req, res) => {
    const actor: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const email = String(req.body?.email || '').toLowerCase().trim();
    const notes = String(req.body?.notes || '').trim().slice(0, 300);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Enter a valid email address.' });
    }
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    const ins = await activePool.query(
      `INSERT INTO super_admin_claim_allowlist (email, notes, is_active, added_by)
       VALUES ($1, $2, TRUE, $3)
       ON CONFLICT (email) DO UPDATE SET is_active = TRUE, notes = EXCLUDED.notes
       RETURNING *;`,
      [email, notes, actor.email]
    );
    await recordLoginAudit({ userId: actor.id, email: actor.email, action: 'ALLOWLIST_ADDED', status: 'SUCCESS', details: `Added ${email} to authorized admin list.` });
    res.json({ success: true, item: ins.rows[0] });
  });

  app.delete('/api/enterprise-admin/claim-allowlist/:id', requireEnterprisePermission('ownership:manage'), async (req, res) => {
    const actor: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const id = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    const cur = await activePool.query(`SELECT email, claimed_at FROM super_admin_claim_allowlist WHERE id = $1 LIMIT 1;`, [id]);
    if (!cur.rows[0]) return res.status(404).json({ success: false, error: 'Entry not found.' });
    if (cur.rows[0].claimed_at) {
      return res.status(400).json({ success: false, error: 'Cannot remove an email that has already claimed ownership.' });
    }
    await activePool.query(`DELETE FROM super_admin_claim_allowlist WHERE id = $1;`, [id]);
    await recordLoginAudit({ userId: actor.id, email: actor.email, action: 'ALLOWLIST_REMOVED', status: 'SUCCESS', details: `Removed ${cur.rows[0].email}.` });
    res.json({ success: true });
  });

  app.get('/api/enterprise-admin/permissions', requireEnterprisePermission('roles:manage'), async (_req, res) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.json({ success: true, permissions: [], portals: ENTERPRISE_PORTALS });
    await ensureEnterpriseAuthTables();
    const pRes = await activePool.query(`SELECT * FROM permissions ORDER BY module ASC, code ASC;`);
    res.json({ success: true, permissions: pRes.rows, portals: ENTERPRISE_PORTALS });
  });

  app.get('/api/enterprise-admin/roles', requireEnterprisePermission('roles:manage'), async (_req, res) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.json({ success: true, roles: [] });
    await ensureEnterpriseAuthTables();
    const rRes = await activePool.query(`SELECT * FROM roles ORDER BY is_system DESC, name ASC;`);
    const rpRes = await activePool.query(
      `SELECT rp.role_id, p.code FROM role_permissions rp INNER JOIN permissions p ON p.id = rp.permission_id;`
    );
    const map = new Map<number, string[]>();
    for (const row of rpRes.rows) {
      const list = map.get(Number(row.role_id)) || [];
      list.push(String(row.code));
      map.set(Number(row.role_id), list);
    }
    res.json({
      success: true,
      roles: rRes.rows.map((r: any) => ({ ...r, permissions: map.get(Number(r.id)) || [] })),
    });
  });

  app.post('/api/enterprise-admin/roles', requireEnterprisePermission('roles:manage'), async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const rawSlug = String(req.body?.slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const department = String(req.body?.department || 'General').trim();
    const portalSlug = String(req.body?.portalSlug || 'staff').trim();
    const description = String(req.body?.description || '').trim();
    const permissionCodes: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

    if (!name || !rawSlug) return res.status(400).json({ success: false, error: 'Role name is required.' });
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });

    const rRes = await activePool.query(
      `INSERT INTO roles (slug, name, description, department, portal_slug, is_system, is_active)
       VALUES ($1, $2, $3, $4, $5, FALSE, TRUE) RETURNING *;`,
      [rawSlug, name, description, department, portalSlug]
    );
    const roleId = rRes.rows[0].id;
    if (permissionCodes.length > 0) {
      await activePool.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, id FROM permissions WHERE code = ANY($2::text[])
         ON CONFLICT DO NOTHING;`,
        [roleId, permissionCodes]
      );
    }
    res.json({ success: true, role: { ...rRes.rows[0], permissions: permissionCodes } });
  });

  app.put('/api/enterprise-admin/roles/:id', requireEnterprisePermission('roles:manage'), async (req, res) => {
    const roleId = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : undefined;
    const description = req.body?.description !== undefined ? String(req.body.description).trim() : undefined;
    const department = req.body?.department !== undefined ? String(req.body.department).trim() : undefined;
    const portalSlug = req.body?.portalSlug !== undefined ? String(req.body.portalSlug).trim() : undefined;
    const permissionCodes: string[] | undefined = Array.isArray(req.body?.permissions) ? req.body.permissions : undefined;

    await activePool.query(
      `UPDATE roles SET
         name = COALESCE($1, name),
         description = COALESCE($2, description),
         department = COALESCE($3, department),
         portal_slug = COALESCE($4, portal_slug),
         updated_at = NOW()
       WHERE id = $5;`,
      [name ?? null, description ?? null, department ?? null, portalSlug ?? null, roleId]
    );

    if (permissionCodes) {
      await activePool.query(`DELETE FROM role_permissions WHERE role_id = $1;`, [roleId]);
      if (permissionCodes.length > 0) {
        await activePool.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT $1, id FROM permissions WHERE code = ANY($2::text[])
           ON CONFLICT DO NOTHING;`,
          [roleId, permissionCodes]
        );
      }
    }
    res.json({ success: true, message: 'Role updated.' });
  });

  app.get('/api/enterprise-admin/audit-logs', requireEnterprisePermission('audit:view'), async (req, res) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.json({ success: true, logs: [], activeSessions: [] });
    await ensureEnterpriseAuthTables();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));
    const [logsRes, sessRes] = await Promise.all([
      activePool.query(`SELECT * FROM login_audit_logs ORDER BY created_at DESC LIMIT $1;`, [limit]),
      activePool.query(`SELECT id, user_id, email, role, is_active, expires_at, created_at FROM auth_sessions WHERE is_active = TRUE AND expires_at > NOW() ORDER BY created_at DESC LIMIT 100;`),
    ]);
    res.json({ success: true, logs: logsRes.rows, activeSessions: sessRes.rows });
  });

  app.post('/api/enterprise-admin/sessions/:id/revoke', requireEnterprisePermission('sessions:revoke'), async (req, res) => {
    const id = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    await activePool.query(`UPDATE auth_sessions SET is_active = FALSE, revoked_at = NOW() WHERE id = $1;`, [id]);
    res.json({ success: true, message: 'Session revoked.' });
  });

  // =========================================================================
  // 7. SUPER ADMIN: STAFF ACCOUNT PROVISIONING & INVITATIONS
  // =========================================================================
  app.get('/api/enterprise-admin/staff', requireEnterprisePermission('staff:manage'), async (_req, res) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.json({ success: true, staff: [] });
    await ensureEnterpriseAuthTables();
    const staffRes = await activePool.query(
      `SELECT sp.*, uc.last_login_at, uc.status AS credential_status
       FROM staff_profiles sp
       LEFT JOIN user_credentials uc ON uc.user_id = sp.user_id
       ORDER BY sp.created_at DESC;`
    );
    const urRes = await activePool.query(
      `SELECT ur.user_id, r.id AS role_id, r.slug, r.name, r.portal_slug, ur.is_primary
       FROM user_roles ur INNER JOIN roles r ON r.id = ur.role_id;`
    );
    const roleMap = new Map<number, any[]>();
    for (const r of urRes.rows) {
      const list = roleMap.get(Number(r.user_id)) || [];
      list.push(r);
      roleMap.set(Number(r.user_id), list);
    }
    res.json({
      success: true,
      staff: staffRes.rows.map((s: any) => ({ ...s, roles: roleMap.get(Number(s.user_id)) || [] })),
    });
  });

  app.post('/api/enterprise-admin/staff', requireEnterprisePermission('staff:manage'), async (req, res) => {
    const actor: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const email = String(req.body?.email || '').toLowerCase().trim();
    const fullName = String(req.body?.fullName || '').trim();
    const employeeNumber = String(req.body?.employeeNumber || `MDC-${Date.now().toString().slice(-6)}`).trim().toUpperCase();
    const department = String(req.body?.department || 'General').trim();
    const position = String(req.body?.position || 'Staff Member').trim();
    const jobDescription = String(req.body?.jobDescription || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const activationDate = req.body?.activationDate ? String(req.body.activationDate).trim() : new Date().toISOString().slice(0, 10);
    const roleSlugs: string[] = Array.isArray(req.body?.roleSlugs) && req.body.roleSlugs.length > 0 ? req.body.roleSlugs : ['general_staff'];
    const sendInvite = req.body?.sendInvite !== false;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || fullName.length < 2) {
      return res.status(400).json({ success: false, error: 'Valid email and full name are required.' });
    }
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });

    await ensureEnterpriseAuthTables();
    const dupCheck = await activePool.query(
      `SELECT id FROM staff_profiles WHERE LOWER(email) = $1 OR UPPER(employee_number) = $2 LIMIT 1;`,
      [email, employeeNumber]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(409).json({ success: false, error: 'A staff record with this email or employee ID already exists.' });
    }

    const rRes = await activePool.query(`SELECT id, slug, portal_slug FROM roles WHERE slug = ANY($1::text[]);`, [roleSlugs]);
    if (rRes.rows.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one valid role.' });
    }
    const primaryPortalSlug = String(rRes.rows[0].portal_slug || 'staff');

    const uCheck = await activePool.query(`SELECT id, uid FROM users WHERE LOWER(email) = $1 LIMIT 1;`, [email]);
    let userId: number;
    if (uCheck.rows[0]) {
      userId = Number(uCheck.rows[0].id);
    } else {
      const uid = `neon_${crypto.randomUUID()}`;
      const insUser = await activePool.query(
        `INSERT INTO users (uid, email, name, role, admin_role) VALUES ($1, $2, $3, 'staff', 'STANDARD') RETURNING id;`,
        [uid, email, fullName]
      );
      userId = Number(insUser.rows[0].id);
    }

    const spRes = await activePool.query(
      `INSERT INTO staff_profiles (user_id, employee_number, full_name, email, department, position, job_description, portal_slug, activation_date, phone, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING_INVITE', $11) RETURNING *;`,
      [userId, employeeNumber, fullName, email, department, position, jobDescription, primaryPortalSlug, activationDate, phone, actor.email]
    );

    // Prevent non-super-admins from assigning super_admin
    for (let i = 0; i < rRes.rows.length; i++) {
      const roleRow = rRes.rows[i];
      if (roleRow.slug === 'super_admin' && !actor.access.isSuperAdmin) continue;
      await activePool.query(
        `INSERT INTO user_roles (user_id, role_id, is_primary, assigned_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, role_id) DO UPDATE SET is_primary = EXCLUDED.is_primary;`,
        [userId, roleRow.id, i === 0, actor.email]
      );
    }

    let inviteSent = false;
    let inviteNote = '';
    if (sendInvite) {
      const rawToken = generateSecureToken(32);
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
      await activePool.query(
        `INSERT INTO email_verification_tokens (user_id, email, purpose, token_hash, requested_domain, expires_at)
         VALUES ($1, $2, 'STAFF_INVITE', $3, $4, $5);`,
        [userId, email, hashTokenSha256(rawToken), getRequestHostname(req.headers), expiresAt]
      );
      const inviteUrl = `${getRequestOrigin(req)}/accept-invite?token=${encodeURIComponent(rawToken)}`;
      const domainCtx = await resolveDomainContextFromHost(getRequestHostname(req.headers));
      const mailRes = await sendEmail(
        email,
        `${domainCtx.siteName} — Activate Your Staff Account (${employeeNumber})`,
        `Hello ${fullName},\n\nAn account has been created for you at ${domainCtx.siteName}.\nEmployee ID: ${employeeNumber}\nDepartment: ${department}\nPosition: ${position}\n\nActivate your account and set your password (expires in 72 hours):\n${inviteUrl}`,
        `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 12px;color:#0f172a;">Welcome to ${escapeHtml(domainCtx.siteName)}</h2>
          <p style="font-size:15px;color:#334155;">Hello <strong>${escapeHtml(fullName)}</strong>, your staff account is ready to activate.</p>
          <p style="font-size:14px;color:#475569;"><strong>Employee ID:</strong> ${escapeHtml(employeeNumber)}<br/><strong>Department:</strong> ${escapeHtml(department)}<br/><strong>Position:</strong> ${escapeHtml(position)}</p>
          <p style="text-align:center;margin:24px 0;"><a href="${escapeHtml(inviteUrl)}" style="background:#f59e0b;color:#0f172a;font-weight:700;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Activate Account &amp; Set Password</a></p>
          <p style="font-size:12px;color:#64748b;">This single-use link expires in 72 hours. No permanent password is sent by email.</p>
        </div>`
      );
      inviteSent = Boolean(mailRes?.ok);
      inviteNote = inviteSent ? 'Invitation email sent.' : 'Account created, but SMTP invitation email could not be sent (check SMTP settings).';
    }

    await recordLoginAudit({ userId: actor.id, email: actor.email, action: 'STAFF_PROVISIONED', status: 'SUCCESS', details: `Created staff ${email} (${employeeNumber}) with roles [${roleSlugs.join(', ')}].` });

    res.json({ success: true, staff: spRes.rows[0], inviteSent, message: inviteNote || 'Staff account created.' });
  });

  app.put('/api/enterprise-admin/staff/:id', requireEnterprisePermission('staff:manage'), async (req, res) => {
    const actor: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const id = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });

    const cur = await activePool.query(`SELECT * FROM staff_profiles WHERE id = $1 LIMIT 1;`, [id]);
    if (!cur.rows[0]) return res.status(404).json({ success: false, error: 'Staff profile not found.' });
    const sp = cur.rows[0];

    const status = req.body?.status ? String(req.body.status).toUpperCase() : undefined;
    const department = req.body?.department !== undefined ? String(req.body.department).trim() : undefined;
    const position = req.body?.position !== undefined ? String(req.body.position).trim() : undefined;
    const jobDescription = req.body?.jobDescription !== undefined ? String(req.body.jobDescription).trim() : undefined;
    const roleSlugs: string[] | undefined = Array.isArray(req.body?.roleSlugs) ? req.body.roleSlugs : undefined;

    await activePool.query(
      `UPDATE staff_profiles SET
         department = COALESCE($1, department),
         position = COALESCE($2, position),
         job_description = COALESCE($3, job_description),
         status = COALESCE($4, status),
         updated_at = NOW()
       WHERE id = $5;`,
      [department ?? null, position ?? null, jobDescription ?? null, status ?? null, id]
    );

    if (status === 'SUSPENDED' || status === 'ARCHIVED' || status === 'DEACTIVATED') {
      await activePool.query(`UPDATE user_credentials SET status = $1, updated_at = NOW() WHERE user_id = $2;`, [status, sp.user_id]);
      await revokeDatabaseSession(undefined, String(sp.email));
    } else if (status === 'ACTIVE') {
      await activePool.query(`UPDATE user_credentials SET status = 'ACTIVE', updated_at = NOW() WHERE user_id = $1;`, [sp.user_id]);
    }

    if (roleSlugs && roleSlugs.length > 0) {
      const rRes = await activePool.query(`SELECT id, slug, portal_slug FROM roles WHERE slug = ANY($1::text[]);`, [roleSlugs]);
      await activePool.query(`DELETE FROM user_roles WHERE user_id = $1;`, [sp.user_id]);
      for (let i = 0; i < rRes.rows.length; i++) {
        if (rRes.rows[i].slug === 'super_admin' && !actor.access.isSuperAdmin) continue;
        await activePool.query(
          `INSERT INTO user_roles (user_id, role_id, is_primary, assigned_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING;`,
          [sp.user_id, rRes.rows[i].id, i === 0, actor.email]
        );
      }
      if (rRes.rows[0]) {
        await activePool.query(`UPDATE staff_profiles SET portal_slug = $1 WHERE id = $2;`, [rRes.rows[0].portal_slug, id]);
      }
    }

    res.json({ success: true, message: 'Staff profile updated.' });
  });

  app.post('/api/enterprise-admin/staff/:id/send-invite', requireEnterprisePermission('staff:manage'), async (req, res) => {
    const id = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    const spRes = await activePool.query(`SELECT * FROM staff_profiles WHERE id = $1 LIMIT 1;`, [id]);
    const sp = spRes.rows[0];
    if (!sp) return res.status(404).json({ success: false, error: 'Staff profile not found.' });

    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    await activePool.query(
      `INSERT INTO email_verification_tokens (user_id, email, purpose, token_hash, requested_domain, expires_at)
       VALUES ($1, $2, 'STAFF_INVITE', $3, $4, $5);`,
      [sp.user_id, sp.email, hashTokenSha256(rawToken), getRequestHostname(req.headers), expiresAt]
    );
    const inviteUrl = `${getRequestOrigin(req)}/accept-invite?token=${encodeURIComponent(rawToken)}`;
    const sent = await sendEmail(
      sp.email,
      `Activate Your MADECC GROUP Staff Account (${sp.employee_number})`,
      `Hello ${sp.full_name},\n\nUse this single-use link to activate your account and set your password:\n${inviteUrl}`,
      `<p>Hello <strong>${escapeHtml(sp.full_name)}</strong>,</p><p><a href="${escapeHtml(inviteUrl)}">Activate your staff account and set your password</a> (expires in 72 hours).</p>`
    );
    if (!sent?.ok) {
      return res.status(503).json({ success: false, error: 'SMTP failed to send invitation. Check Email (SMTP) settings.' });
    }
    res.json({ success: true, message: `Invitation resent to ${sp.email}.` });
  });

  // =========================================================================
  // 8. MULTI-DOMAIN MANAGEMENT & REAL DNS TXT VERIFICATION
  // =========================================================================
  app.get('/api/enterprise-admin/domains', requireEnterprisePermission('domains:manage'), async (_req, res) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.json({ success: true, domains: [] });
    await ensureEnterpriseAuthTables();
    const dRes = await activePool.query(
      `SELECT ds.*, t.name AS tenant_name,
              (SELECT status FROM domain_verification_records dvr WHERE dvr.domain_id = ds.id ORDER BY dvr.created_at DESC LIMIT 1) AS verification_status,
              (SELECT record_host FROM domain_verification_records dvr WHERE dvr.domain_id = ds.id ORDER BY dvr.created_at DESC LIMIT 1) AS verification_host,
              (SELECT record_value FROM domain_verification_records dvr WHERE dvr.domain_id = ds.id ORDER BY dvr.created_at DESC LIMIT 1) AS verification_value
       FROM domain_settings ds
       LEFT JOIN tenants t ON t.id = ds.tenant_id
       ORDER BY ds.is_primary DESC, ds.created_at DESC;`
    );
    res.json({ success: true, domains: dRes.rows });
  });

  app.post('/api/enterprise-admin/domains', requireEnterprisePermission('domains:manage'), async (req, res) => {
    const actor: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const domain = normalizeHostname(req.body?.domain);
    if (!domain || !domain.includes('.')) {
      return res.status(400).json({ success: false, error: 'Enter a valid domain name (e.g. subsidiary.example.com).' });
    }
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    await ensureEnterpriseAuthTables();

    const tenantId = req.body?.tenantId ? Number(req.body.tenantId) : 1;
    const isPrimary = Boolean(req.body?.isPrimary);
    const verifyToken = `madecc-verify=${crypto.randomBytes(16).toString('hex')}`;

    const tdRes = await activePool.query(
      `INSERT INTO tenant_domains (tenant_id, domain, domain_type, status, ssl_status, verification_token, verified_at)
       VALUES ($1, $2, $3, 'PENDING_DNS', 'PENDING', $4, NULL)
       ON CONFLICT (domain) DO UPDATE SET updated_at = NOW()
       RETURNING id;`,
      [tenantId, domain, isPrimary ? 'PRIMARY' : 'CUSTOM', verifyToken]
    );
    const tenantDomainId = Number(tdRes.rows[0].id);

    const dsRes = await activePool.query(
      `INSERT INTO domain_settings (
         tenant_domain_id, domain, tenant_id, is_primary, is_active, default_portal_slug,
         redirect_to_domain, require_https, site_name, tagline, seo_title, seo_description,
         email_sender_name, email_sender_address, ga4_measurement_id, adsense_publisher_id, updated_by
       ) VALUES ($1,$2,$3,$4,TRUE,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (domain) DO UPDATE SET
         site_name = EXCLUDED.site_name,
         tagline = EXCLUDED.tagline,
         default_portal_slug = EXCLUDED.default_portal_slug,
         redirect_to_domain = EXCLUDED.redirect_to_domain,
         seo_title = EXCLUDED.seo_title,
         seo_description = EXCLUDED.seo_description,
         email_sender_name = EXCLUDED.email_sender_name,
         email_sender_address = EXCLUDED.email_sender_address,
         ga4_measurement_id = EXCLUDED.ga4_measurement_id,
         adsense_publisher_id = EXCLUDED.adsense_publisher_id,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING *;`,
      [
        tenantDomainId,
        domain,
        tenantId,
        isPrimary,
        String(req.body?.defaultPortalSlug || 'home'),
        req.body?.redirectToDomain ? normalizeHostname(req.body.redirectToDomain) : null,
        req.body?.requireHttps !== false,
        String(req.body?.siteName || 'MADECC GROUP'),
        String(req.body?.tagline || ''),
        String(req.body?.seoTitle || ''),
        String(req.body?.seoDescription || ''),
        String(req.body?.emailSenderName || 'MADECC GROUP'),
        String(req.body?.emailSenderAddress || ''),
        String(req.body?.ga4MeasurementId || ''),
        String(req.body?.adsensePublisherId || ''),
        actor.email,
      ]
    );
    const domainId = Number(dsRes.rows[0].id);
    const recHost = `_madecc-verify.${domain}`;
    await activePool.query(
      `INSERT INTO domain_verification_records (domain_id, domain, method, record_host, record_value, status)
       VALUES ($1, $2, 'DNS_TXT', $3, $4, 'PENDING');`,
      [domainId, domain, recHost, verifyToken]
    );

    res.json({
      success: true,
      domain: dsRes.rows[0],
      verification: { method: 'DNS_TXT', host: recHost, value: verifyToken, status: 'PENDING' },
    });
  });

  app.post('/api/enterprise-admin/domains/:id/verify', requireEnterprisePermission('domains:manage'), async (req, res) => {
    const id = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    const recRes = await activePool.query(
      `SELECT * FROM domain_verification_records WHERE domain_id = $1 ORDER BY created_at DESC LIMIT 1;`,
      [id]
    );
    const rec = recRes.rows[0];
    if (!rec) return res.status(404).json({ success: false, error: 'Verification record not found.' });

    const check = await verifyDomainDnsTxtRecord(rec.record_host, rec.record_value);
    if (check.verified) {
      await activePool.query(
        `UPDATE domain_verification_records SET status = 'VERIFIED', last_checked_at = NOW(), verified_at = NOW(), last_error = NULL WHERE id = $1;`,
        [rec.id]
      );
      await activePool.query(
        `UPDATE tenant_domains SET status = 'ACTIVE', verified_at = NOW(), updated_at = NOW() WHERE LOWER(domain) = LOWER($1);`,
        [rec.domain]
      );
      await activePool.query(`UPDATE domain_settings SET ssl_status = 'VERIFY_HOST_TLS', is_active = TRUE, updated_at = NOW() WHERE id = $1;`, [id]);
    } else {
      await activePool.query(
        `UPDATE domain_verification_records SET status = 'FAILED', last_checked_at = NOW(), last_error = $1 WHERE id = $2;`,
        [check.error || 'TXT mismatch', rec.id]
      );
    }
    res.json({ success: true, verified: check.verified, error: check.error, foundValues: check.foundValues });
  });

  app.put('/api/enterprise-admin/domains/:id/settings', requireEnterprisePermission('domains:manage'), async (req, res) => {
    const actor: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const id = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database unavailable.' });
    const b = req.body || {};
    await activePool.query(
      `UPDATE domain_settings SET
         is_active = COALESCE($1, is_active),
         default_portal_slug = COALESCE($2, default_portal_slug),
         redirect_to_domain = $3,
         require_https = COALESCE($4, require_https),
         site_name = COALESCE($5, site_name),
         tagline = COALESCE($6, tagline),
         seo_title = COALESCE($7, seo_title),
         seo_description = COALESCE($8, seo_description),
         email_sender_name = COALESCE($9, email_sender_name),
         email_sender_address = COALESCE($10, email_sender_address),
         ga4_measurement_id = COALESCE($11, ga4_measurement_id),
         adsense_publisher_id = COALESCE($12, adsense_publisher_id),
         updated_by = $13,
         updated_at = NOW()
       WHERE id = $14;`,
      [
        b.isActive ?? null,
        b.defaultPortalSlug ?? null,
        b.redirectToDomain ? normalizeHostname(b.redirectToDomain) : null,
        b.requireHttps ?? null,
        b.siteName ?? null,
        b.tagline ?? null,
        b.seoTitle ?? null,
        b.seoDescription ?? null,
        b.emailSenderName ?? null,
        b.emailSenderAddress ?? null,
        b.ga4MeasurementId ?? null,
        b.adsensePublisherId ?? null,
        actor.email,
        id,
      ]
    );
    res.json({ success: true, message: 'Domain settings saved to Neon PostgreSQL.' });
  });

  // =========================================================================
  // 9. SERVER-AUTHORITATIVE ROLE-BASED PORTAL OVERVIEW API
  // =========================================================================
  app.get('/api/portal/:portalSlug/overview', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const portalDef = ENTERPRISE_PORTALS.find((p) => p.slug === slug);
    if (!portalDef) {
      return res.status(404).json({ success: false, error: 'Portal not found.' });
    }
    const isLegacyPrimary = user.role === 'admin' && isAuthorizedAdminEmail(user.email);
    if (!user.access.isSuperAdmin && !isLegacyPrimary && !user.access.permissions.includes(portalDef.requiredPermission)) {
      await recordLoginAudit({
        userId: user.id,
        email: user.email,
        action: 'PORTAL_ACCESS_DENIED',
        status: 'BLOCKED',
        domain: getRequestHostname(req.headers),
        details: `Denied access to portal /portal/${slug} (missing ${portalDef.requiredPermission}).`,
      });
      return res.status(403).json({
        success: false,
        error: `You do not have permission to access the ${portalDef.label}.`,
      });
    }

    const activePool = pool || getOrInitPool();
    const metrics: { label: string; value: string | number; hint?: string }[] = [];
    const records: { title: string; subtitle: string; status: string; date?: string }[] = [];

    if (activePool) {
      const safeCount = async (sqlText: string): Promise<number> => {
        try {
          const r = await activePool.query(sqlText);
          return Number(r.rows[0]?.cnt ?? 0);
        } catch {
          return 0;
        }
      };
      const safeRows = async (sqlText: string): Promise<any[]> => {
        try {
          const r = await activePool.query(sqlText);
          return r.rows;
        } catch {
          return [];
        }
      };

      if (slug === 'hr') {
        const total = await safeCount(`SELECT COUNT(*)::int AS cnt FROM staff_profiles;`);
        const active = await safeCount(`SELECT COUNT(*)::int AS cnt FROM staff_profiles WHERE status = 'ACTIVE';`);
        const pending = await safeCount(`SELECT COUNT(*)::int AS cnt FROM staff_profiles WHERE status = 'PENDING_INVITE';`);
        metrics.push({ label: 'Total Staff', value: total }, { label: 'Active Accounts', value: active }, { label: 'Pending Invites', value: pending });
        for (const r of await safeRows(`SELECT full_name, department, position, status, created_at FROM staff_profiles ORDER BY created_at DESC LIMIT 12;`)) {
          records.push({ title: r.full_name, subtitle: `${r.department} • ${r.position}`, status: r.status, date: r.created_at });
        }
      } else if (slug === 'finance') {
        const receipts = await safeCount(`SELECT COUNT(*)::int AS cnt FROM signed_receipts;`);
        const contracts = await safeCount(`SELECT COUNT(*)::int AS cnt FROM signed_contracts;`);
        const orders = await safeCount(`SELECT COUNT(*)::int AS cnt FROM sales_orders;`);
        metrics.push({ label: 'Issued Receipts', value: receipts }, { label: 'Signed Contracts', value: contracts }, { label: 'Store Orders', value: orders });
        for (const r of await safeRows(`SELECT receipt_no, client_name, amount_paid, status, created_at FROM signed_receipts ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: `Receipt ${r.receipt_no || ''}`, subtitle: `${r.client_name || 'Client'} • ${r.amount_paid || 0} XAF`, status: r.status || 'ISSUED', date: r.created_at });
        }
      } else if (slug === 'projects' || slug === 'construction') {
        const projCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM projects;`);
        const quoteCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM quote_requests;`);
        const boqCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM boqs;`);
        metrics.push({ label: 'Projects', value: projCount }, { label: 'Quote Requests', value: quoteCount }, { label: 'BOQ Records', value: boqCount });
        for (const r of await safeRows(`SELECT title, location, status, created_at FROM projects ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: r.title, subtitle: r.location || 'Cameroon', status: r.status || 'active', date: r.created_at });
        }
      } else if (slug === 'procurement' || slug === 'inventory') {
        const suppliers = await safeCount(`SELECT COUNT(*)::int AS cnt FROM supplier_applications;`);
        const subs = await safeCount(`SELECT COUNT(*)::int AS cnt FROM subcontractor_applications;`);
        const tenders = await safeCount(`SELECT COUNT(*)::int AS cnt FROM tenders;`);
        metrics.push({ label: 'Supplier Applications', value: suppliers }, { label: 'Subcontractors', value: subs }, { label: 'Active Tenders', value: tenders });
        for (const r of await safeRows(`SELECT company_name, supplier_category, status, created_at FROM supplier_applications ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: r.company_name, subtitle: r.supplier_category || 'Supplier', status: r.status || 'SUBMITTED', date: r.created_at });
        }
      } else if (slug === 'real-estate') {
        const props = await safeCount(`SELECT COUNT(*)::int AS cnt FROM real_estate_projects;`);
        metrics.push({ label: 'Properties & Projects', value: props });
        for (const r of await safeRows(`SELECT title, location, development_stage, created_at FROM real_estate_projects ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: r.title, subtitle: r.location || 'Cameroon', status: r.development_stage || 'PROPOSED', date: r.created_at });
        }
      } else if (slug === 'marketing') {
        const posts = await safeCount(`SELECT COUNT(*)::int AS cnt FROM blog_posts;`);
        const subs = await safeCount(`SELECT COUNT(*)::int AS cnt FROM newsletter_subscribers;`);
        const reviews = await safeCount(`SELECT COUNT(*)::int AS cnt FROM reviews;`);
        metrics.push({ label: 'Blog Articles', value: posts }, { label: 'Subscribers', value: subs }, { label: 'Client Reviews', value: reviews });
        for (const r of await safeRows(`SELECT title, category, publish_status, created_at FROM blog_posts ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: r.title, subtitle: r.category || 'Article', status: r.publish_status || 'DRAFT', date: r.created_at });
        }
      } else if (slug === 'support') {
        const msgs = await safeCount(`SELECT COUNT(*)::int AS cnt FROM contact_messages;`);
        const appts = await safeCount(`SELECT COUNT(*)::int AS cnt FROM appointments;`);
        const faqs = await safeCount(`SELECT COUNT(*)::int AS cnt FROM faqs;`);
        metrics.push({ label: 'Inquiries', value: msgs }, { label: 'Consultations', value: appts }, { label: 'FAQ Entries', value: faqs });
        for (const r of await safeRows(`SELECT name, subject, status, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: r.subject || 'Inquiry', subtitle: r.name || 'Visitor', status: r.status || 'unread', date: r.created_at });
        }
      } else if (slug === 'it') {
        const domCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM domain_settings;`);
        const sessCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM auth_sessions WHERE is_active = TRUE AND expires_at > NOW();`);
        const failCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM login_audit_logs WHERE status = 'FAILED';`);
        metrics.push({ label: 'Registered Domains', value: domCount }, { label: 'Active Sessions', value: sessCount }, { label: 'Failed Logins', value: failCount });
        for (const r of await safeRows(`SELECT action, email, status, created_at FROM login_audit_logs ORDER BY created_at DESC LIMIT 12;`)) {
          records.push({ title: r.action, subtitle: r.email || 'system', status: r.status, date: r.created_at });
        }
      } else {
        const annCount = await safeCount(`SELECT COUNT(*)::int AS cnt FROM staff_announcements;`);
        metrics.push({ label: 'Announcements', value: annCount }, { label: 'Your Roles', value: user.access.roles.length || 1 });
        for (const r of await safeRows(`SELECT title, department, priority, created_at FROM staff_announcements ORDER BY created_at DESC LIMIT 10;`)) {
          records.push({ title: r.title, subtitle: r.department || 'ALL', status: r.priority || 'NORMAL', date: r.created_at });
        }
      }
    }

    res.json({
      success: true,
      portal: portalDef,
      user: { name: user.name, email: user.email, roles: user.access.roles },
      metrics,
      records,
      databaseConnected: Boolean(activePool),
    });
  });
}

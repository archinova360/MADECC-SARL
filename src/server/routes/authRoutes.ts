import crypto from 'crypto';
import express from 'express';
import { getOrCreateUser, requireAuth, requireAdmin, requireStaffOrAdmin } from '../../middleware/auth.ts';
import { db } from '../../db/index.ts';
import { users, userSyncData } from '../../db/schema.ts';
import { eq, desc, and } from 'drizzle-orm';
import { verifyPassword, signReviewerToken } from '../../lib/reviewerAuth.ts';
import { reviewerCredentials } from '../../db/schema.ts';
import { logAudit } from '../../lib/audit.ts';
import { sendNotificationEmail, sendEmail } from '../../lib/email.ts';
import { createDatabaseSession, revokeDatabaseSession, validateDatabaseSession } from '../../lib/sessionService.ts';
import { recordAuthSecurityEvent } from '../securityMonitorService.ts';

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
  return (process.env.ADMIN_EMAIL || 'kreboya603@gmail.com').toLowerCase().trim();
}

function isHttpsRequest(req: express.Request): boolean {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production');
}

function getSessionCookieOptions(req: express.Request, maxAge?: number): express.CookieOptions {
  const isHttps = isHttpsRequest(req);
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    ...(typeof maxAge === 'number' ? { maxAge } : {}),
  };
}

export function setupAuthRoutes(app: express.Express) {
  // --- AUTH ENDPOINTS ---
  // ==========================================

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

  // Dedicated Meta Reviewer Email-Password Login Endpoint (bcrypt DB hash or env META_REVIEWER_PASSWORD only)
  app.post('/api/auth/reviewer-login', async (req, res) => {
    try {
      const normalizedEmail = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const reviewerEmail = (process.env.META_REVIEWER_EMAIL || 'meta-reviewer@madeccgroup.online').toLowerCase().trim();

      if (!normalizedEmail || !rawPassword || normalizedEmail !== reviewerEmail) {
        void recordAuthSecurityEvent(req, {
          eventCategory: 'AUTH_FAILURE',
          threatType: 'INVALID_REVIEWER_CREDENTIALS',
          httpStatus: 401,
          actorEmail: normalizedEmail || null,
          reason: 'Failed reviewer credential verification',
        });
        return res.status(401).json({ success: false, error: 'Invalid email or password.' });
      }

      let passwordMatches = false;
      let existingCred: any = null;

      if (db) {
        try {
          const creds = await db
            .select()
            .from(reviewerCredentials)
            .where(eq(reviewerCredentials.email, reviewerEmail))
            .limit(1);
          if (creds.length > 0) {
            existingCred = creds[0];
            if (existingCred.isActive === false) {
              return res.status(403).json({ success: false, error: 'Reviewer account is currently disabled by administrator.' });
            }
            if (existingCred.passwordHash) {
              passwordMatches = await verifyPassword(rawPassword, existingCred.passwordHash);
            }
          }
        } catch (dbErr) {
          console.warn('[REVIEWER_DB_VERIFY_WARN]', dbErr);
        }
      }

      // Only allow initial env password verification if no DB password hash exists yet
      if (!passwordMatches && !existingCred) {
        const envPassword = (process.env.META_REVIEWER_PASSWORD || '').trim();
        if (envPassword.length >= 12 && envPassword !== 'your_secure_meta_reviewer_password_here') {
          passwordMatches = constantTimeSecretMatch(rawPassword, envPassword);
        }
      }

      if (passwordMatches) {
        const reviewerUser = await getOrCreateUser('meta-reviewer-uid', reviewerEmail, 'Meta App Review Tester');

        if (db) {
          try {
            if (!existingCred) {
              const { hashPassword } = await import('../../lib/reviewerAuth.ts');
              const hash = await hashPassword(rawPassword);
              await db.insert(reviewerCredentials).values({
                email: reviewerEmail,
                passwordHash: hash,
                displayName: 'Meta App Review Tester',
                role: 'social_media_reviewer',
                isActive: true,
                lastLoginAt: new Date(),
              });
            } else {
              await db
                .update(reviewerCredentials)
                .set({ lastLoginAt: new Date() })
                .where(eq(reviewerCredentials.id, existingCred.id));
            }
          } catch (_) {}
        }

        const token = signReviewerToken({
          uid: 'meta-reviewer-uid',
          email: reviewerEmail,
          role: 'social_media_reviewer',
          name: 'Meta App Review Tester',
        });

        await logAudit('meta-reviewer-uid', reviewerEmail, 'REVIEWER_LOGIN', 'Meta App Reviewer authenticated successfully');

        res.cookie('madecc_reviewer_session', token, getSessionCookieOptions(req, 7 * 24 * 60 * 60 * 1000));
        res.cookie('madecc_auth_session', token, getSessionCookieOptions(req, 7 * 24 * 60 * 60 * 1000));

        return res.json({
          success: true,
          token,
          user: reviewerUser,
        });
      }

      void recordAuthSecurityEvent(req, {
        eventCategory: 'AUTH_FAILURE',
        threatType: 'INVALID_REVIEWER_CREDENTIALS',
        httpStatus: 401,
        actorEmail: normalizedEmail || null,
        reason: 'Failed reviewer credential verification',
      });
      return res.status(401).json({ success: false, error: 'Invalid reviewer email or password. Please verify credentials.' });
    } catch (err: any) {
      console.error('[REVIEWER_LOGIN_ERROR]', err);
      return res.status(500).json({ success: false, error: 'Login verification failed' });
    }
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
      const adminSubject = `[MADECC GROUP] Reviewer / Meta Credentials Access Request: ${name || 'Anonymous'}`;
      const adminText = `A reviewer or app auditor has requested system credentials:\n\nName: ${name || 'N/A'}\nOrganization: ${organization || 'Meta App Review'}\nEmail: ${email || 'N/A'}\nPhone: ${phone || 'N/A'}\nIP: ${clientIp}\n\nMessage / Request:\n"${message || 'Standard access request'}"\n\nPlease verify in the admin panel or contact the reviewer.`;
      const adminHtml = `
        <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <h2 style="color: #f59e0b; border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-top: 0; font-size: 20px;">Reviewer Credentials Access Request</h2>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Name:</strong> ${name || 'N/A'}</p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Organization:</strong> ${organization || 'Meta App Review'}</p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Email:</strong> <a href="mailto:${email}" style="color: #f59e0b;">${email || 'N/A'}</a></p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Phone:</strong> ${phone || 'N/A'}</p>
          <p style="font-size: 14px; margin: 8px 0;"><strong>Client IP:</strong> ${clientIp}</p>
          <div style="background-color: #f8fafc; border-left: 4px solid #f59e0b; padding: 14px; border-radius: 4px; margin: 18px 0;">
            <p style="margin: 0; line-height: 1.6; color: #334155;"><strong>Message:</strong><br/>${message || 'Standard access request'}</p>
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
        const clientHtml = `
          <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
            <h2 style="color: #0f172a; border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-top: 0; font-size: 20px;">MADECC GROUP Reviewer Access</h2>
            <p style="font-size: 14px; line-height: 1.6;">Dear <strong>${name || 'Reviewer'}</strong>,</p>
            <p style="font-size: 14px; line-height: 1.6; color: #334155;">
              Thank you for contacting MADECC GROUP. We have received your request for testing credentials.
            </p>
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
              <p style="margin: 0 0 6px 0; font-size: 13px; color: #64748b;">Direct Administrator Contacts:</p>
              <p style="margin: 0 0 4px 0; font-size: 13px;"><strong>Email:</strong> <a href="mailto:kreboya603@gmail.com" style="color: #f59e0b;">kreboya603@gmail.com</a></p>
              <p style="margin: 0; font-size: 13px;"><strong>WhatsApp:</strong> +237 671 063 511 / +237 640 194 505</p>
            </div>
            <p style="font-size: 13px; line-height: 1.6; color: #475569;">
              You will receive your authorized session parameters promptly.
            </p>
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
            <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">MADECC GROUP S.A.R.L. &bull; Yaounde &amp; Douala, Cameroon</p>
          </div>
        `;
        sendEmail(email.trim(), clientSubject, clientText, clientHtml).catch(err => {
          console.error('Failed to send reviewer confirmation email:', err);
        });
      }

      return res.json({
        success: true,
        message: 'Your reviewer credentials request has been logged. Please contact administrator Eric directly via WhatsApp or Email for instant verification.',
        contacts: {
          email: 'kreboya603@gmail.com',
          whatsappPrimary: '+237 671 063 511',
          whatsappSecondary: '+237 640 194 505',
          whatsappLink: 'https://wa.me/237671063511?text=' + encodeURIComponent('Hello MADECC Administrator, I am an authorized Meta / Facebook App Reviewer requesting login credentials for Social Media Studio testing.'),
          emailLink: 'mailto:kreboya603@gmail.com?subject=' + encodeURIComponent('Meta App Reviewer Access Credentials Request') + '&body=' + encodeURIComponent(`Dear MADECC Administrator,\n\nI am requesting login credentials for the Meta App Review process.\n\nReviewer Name: ${name || ''}\nOrganization: ${organization || 'Meta App Review'}\nEmail: ${email || ''}\nMessage: ${message || ''}\n\nThank you!`)
        }
      });
    } catch (err: any) {
      console.error('[REVIEWER_REQUEST_ERROR]', err);
      return res.status(500).json({ success: false, error: err.message || 'Failed to process request' });
    }
  });

  // Universal Login Endpoint (strictly server-configured ADMIN_ACCESS_KEY or DB-verified reviewer)
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password, secretKey } = req.body || {};
      const key = typeof secretKey === 'string' ? secretKey.trim() : '';

      if (key) {
        const configuredKey = getConfiguredAdminAccessKey();
        if (configuredKey && constantTimeSecretMatch(key, configuredKey)) {
          const adminEmail = getPrimaryAdminEmail();
          const adminUser = await getOrCreateUser('admin-madecc-uid', adminEmail, 'MADECC Admin');
          if (!adminUser || adminUser.role !== 'admin') {
            return res.status(403).json({ success: false, error: 'Forbidden: Administrator role required.' });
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

      if (typeof email === 'string' && typeof password === 'string' && email.trim() && password.trim()) {
        const normalizedEmail = email.toLowerCase().trim();
        const rawPassword = password.trim();
        const reviewerEmail = (process.env.META_REVIEWER_EMAIL || 'meta-reviewer@madeccgroup.online').toLowerCase().trim();

        if (normalizedEmail === reviewerEmail && db) {
          let passwordMatches = false;
          try {
            const creds = await db
              .select()
              .from(reviewerCredentials)
              .where(eq(reviewerCredentials.email, reviewerEmail))
              .limit(1);
            if (creds.length > 0) {
              if (creds[0].isActive === false) {
                return res.status(403).json({ success: false, error: 'Reviewer account is disabled.' });
              }
              if (creds[0].passwordHash) {
                passwordMatches = await verifyPassword(rawPassword, creds[0].passwordHash);
              }
            } else {
              const envPassword = (process.env.META_REVIEWER_PASSWORD || '').trim();
              if (envPassword.length >= 12 && envPassword !== 'your_secure_meta_reviewer_password_here') {
                passwordMatches = constantTimeSecretMatch(rawPassword, envPassword);
              }
            }
          } catch (_) {}

          if (passwordMatches) {
            const reviewerUser = await getOrCreateUser('meta-reviewer-uid', reviewerEmail, 'Meta App Review Tester');
            const token = signReviewerToken({
              uid: 'meta-reviewer-uid',
              email: reviewerEmail,
              role: 'social_media_reviewer',
              name: 'Meta App Review Tester',
            });
            res.cookie('madecc_reviewer_session', token, getSessionCookieOptions(req, 7 * 24 * 60 * 60 * 1000));
            res.cookie('madecc_auth_session', token, getSessionCookieOptions(req, 7 * 24 * 60 * 60 * 1000));
            return res.json({
              success: true,
              token,
              user: reviewerUser,
            });
          }
        }
      }

      void recordAuthSecurityEvent(req, {
        eventCategory: 'AUTH_FAILURE',
        threatType: 'INVALID_LOGIN_CREDENTIALS',
        httpStatus: 401,
        actorEmail: typeof email === 'string' ? email.toLowerCase().trim() : null,
        reason: 'Failed login attempt on /api/auth/login',
      });
      return res.status(401).json({ success: false, error: 'Invalid credentials. Access Denied.' });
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
        const dbUser = await getOrCreateUser(
          dbSession.userId,
          dbSession.email,
          dbSession.role === 'admin' ? 'MADECC Admin' : (dbSession.email.split('@')[0] || 'User')
        );
        return res.status(200).json({ authenticated: true, user: dbUser });
      }

      if (token.startsWith('MADECC_AUTH_') || token.toUpperCase().startsWith('ADMIN_BYPASS:')) {
        return res.status(200).json({ authenticated: false, user: null });
      }

      if (token.startsWith('META_REVIEWER_SESSION:')) {
        const { verifyReviewerToken } = await import('../../lib/reviewerAuth.ts');
        const verified = verifyReviewerToken(token);
        if (verified.valid && verified.payload) {
          const dbUser = await getOrCreateUser(
            verified.payload.uid || 'meta-reviewer-uid',
            verified.payload.email,
            verified.payload.name || 'Meta App Review Tester'
          );
          return res.status(200).json({ authenticated: true, user: dbUser });
        }
        return res.status(200).json({ authenticated: false, user: null });
      }

      try {
        const { adminAuth } = await import('../../lib/firebase-admin.ts');
        const decodedToken = await adminAuth.verifyIdToken(token);
        const dbUser = await getOrCreateUser(
          decodedToken.uid,
          decodedToken.email || '',
          decodedToken.name || decodedToken.email?.split('@')[0] || 'User'
        );
        return res.status(200).json({ authenticated: true, user: dbUser });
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

  // Role management restricted strictly to authenticated administrators (prevents client self-promotion)
  app.put('/api/auth/role', requireAdmin, async (req: any, res) => {
    const { role, targetUserId } = req.body || {};
    if (!['admin', 'staff', 'client'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    const idToUpdate = Number.isInteger(Number(targetUserId)) && Number(targetUserId) > 0
      ? Number(targetUserId)
      : req.dbUser.id;
    try {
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



}

import crypto from 'crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureSaasTables, DEFAULT_SAAS_PAYMENT_CONFIG } from '../../db/ensureSaasTables.ts';
import { ensureApiPlatformTables } from '../../db/ensureApiPlatformTables.ts';
import { ensureEnterpriseAuthTables } from '../../db/ensureEnterpriseAuthTables.ts';
import { createDatabaseSession } from '../../lib/sessionService.ts';
import {
  resolveAuthenticatedEnterpriseUser,
  type AuthenticatedEnterpriseUser,
} from '../enterprise/enterpriseAuthRoutes.ts';
import {
  constantTimeStringMatch,
  hashPasswordArgon2id,
  hashTokenSha256,
  validatePasswordStrength,
  verifyPasswordArgon2id,
} from '../enterprise/passwordService.ts';
import { isRegisteredActiveDomain, normalizeHostname } from '../enterprise/enterpriseIdentityService.ts';
import { SMTP_CANONICAL_USER } from '../mailService.ts';
import {
  buildTenantBrandedEmailHtml,
  retryQueuedEmails,
  sendLoggedEmail,
} from '../saas/smtpLoggerService.ts';
import {
  assertTenantModuleAccess,
  assertTenantQuota,
  assertTenantWritable,
  createTenantNotification,
  getLifecyclePolicy,
  getTenantEntitlementsAndUsage,
  restoreTenantAfterVerifiedPayment,
  runLifecycleSweep,
  saveLifecyclePolicy,
} from '../saas/subscriptionEnforcement.ts';

const NEUTRAL_STARTER_TEMPLATES = new Set([
  'modern-corporate',
  'minimal-editorial',
  'bold-industrial',
  'clean-academy',
]);

// In-memory sliding-window rate limiter for public SaaS registration & enquiries
const publicRateMap = new Map<string, { count: number; resetAt: number }>();
function checkPublicRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = publicRateMap.get(key);
  if (!entry || entry.resetAt <= now) {
    publicRateMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function sanitizeText(val: unknown, maxLen = 500): string {
  return String(val ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeUrl(val: unknown, allowRelative = true): string {
  const s = String(val ?? '').trim().slice(0, 1000);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (allowRelative && s.startsWith('/') && !s.startsWith('//')) return s;
  return '';
}

function sanitizeHexColor(val: unknown, fallback: string): string {
  const s = String(val ?? '').trim();
  return /^#[0-9a-f]{3,8}$/i.test(s) ? s : fallback;
}

function slugify(raw: string): string {
  const s = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || `workspace-${crypto.randomBytes(3).toString('hex')}`;
}

function getCookieOpts(req: Request, maxAge?: number): express.CookieOptions {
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

async function isSameOriginSafe(req: Request): Promise<boolean> {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
  // Bearer token mutations are inherently exempt from browser cookie CSRF
  if (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')) {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return true;
  const originHost = normalizeHostname(origin);
  if (!originHost) return false;
  const reqHost = normalizeHostname(
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]
      : String(req.headers.host || '')
  );
  if (reqHost && originHost === reqHost) return true;
  return isRegisteredActiveDomain(originHost);
}

export interface AuthedPortalRequest extends Request {
  enterpriseUser?: AuthenticatedEnterpriseUser;
  tenantMembershipRole?: string;
}

export async function requireEnterpriseUser(req: AuthedPortalRequest, res: Response, next: NextFunction) {
  try {
    if (!(await isSameOriginSafe(req))) {
      return res.status(403).json({ error: 'Cross-origin state-changing request rejected.' });
    }
    const user = await resolveAuthenticatedEnterpriseUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in with your account.' });
    }
    req.enterpriseUser = user;
    next();
  } catch (err) {
    console.error('[PORTAL_AUTH_ERR]', err);
    return res.status(500).json({ error: 'Failed to verify authentication session.' });
  }
}

export async function requireSuperAdminUser(req: AuthedPortalRequest, res: Response, next: NextFunction) {
  try {
    if (!(await isSameOriginSafe(req))) {
      return res.status(403).json({ error: 'Cross-origin state-changing request rejected.' });
    }
    const user = await resolveAuthenticatedEnterpriseUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Super Admin authentication required.' });
    }
    if (!user.access.isSuperAdmin) {
      return res.status(403).json({ error: 'Forbidden: Super Admin privileges required.' });
    }
    req.enterpriseUser = user;
    next();
  } catch (err) {
    console.error('[SUPER_ADMIN_AUTH_ERR]', err);
    return res.status(500).json({ error: 'Failed to verify Super Admin privileges.' });
  }
}

export async function userCanAccessTenant(
  user: AuthenticatedEnterpriseUser,
  tenantId: number
): Promise<{ allowed: boolean; role: string }> {
  if (user.access.isSuperAdmin) {
    return { allowed: true, role: 'SUPER_ADMIN' };
  }
  const activePool = pool || getOrInitPool();
  if (!activePool) return { allowed: false, role: '' };
  await ensureSaasTables();

  const ownerRes = await activePool.query(
    `SELECT owner_user_id, email FROM tenants WHERE id = $1 LIMIT 1`,
    [tenantId]
  );
  const t = ownerRes.rows[0];
  if (!t) return { allowed: false, role: '' };
  if (t.owner_user_id && Number(t.owner_user_id) === user.id) {
    return { allowed: true, role: 'OWNER' };
  }
  const memRes = await activePool.query(
    `SELECT role, status FROM tenant_memberships
     WHERE tenant_id = $1 AND (LOWER(email) = $2 OR user_id = $3 OR user_id = $4)
     AND status IN ('ACTIVE','INVITED')
     LIMIT 1`,
    [tenantId, user.email.toLowerCase(), user.uid, String(user.id)]
  );
  if (memRes.rows[0]) {
    return { allowed: true, role: String(memRes.rows[0].role || 'MEMBER').toUpperCase() };
  }
  return { allowed: false, role: '' };
}

export function requireTenantAccess(paramName = 'tenantId') {
  return async (req: AuthedPortalRequest, res: Response, next: NextFunction) => {
    try {
      if (!(await isSameOriginSafe(req))) {
        return res.status(403).json({ error: 'Cross-origin state-changing request rejected.' });
      }
      const user = await resolveAuthenticatedEnterpriseUser(req);
      if (!user) {
        return res.status(401).json({ error: 'Authentication required. Please sign in to access your Tenant Portal.' });
      }
      const tenantId = Number(req.params[paramName] || req.body?.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        return res.status(400).json({ error: 'Invalid tenant identifier.' });
      }
      const access = await userCanAccessTenant(user, tenantId);
      if (!access.allowed) {
        return res.status(403).json({ error: 'Forbidden: you do not have access to this tenant workspace.' });
      }
      req.enterpriseUser = user;
      req.tenantMembershipRole = access.role;
      next();
    } catch (err) {
      console.error('[TENANT_ACCESS_ERR]', err);
      return res.status(500).json({ error: 'Failed to authorize tenant access.' });
    }
  };
}

function makeInvoiceNumber(): string {
  return `INV-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function makeTicketNumber(): string {
  return `TKT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

async function getAdminAlertEmail(): Promise<string> {
  const activePool = pool || getOrInitPool();
  if (activePool) {
    try {
      const res = await activePool.query(
        `SELECT value FROM saas_platform_settings WHERE key = 'saas_payment_config' LIMIT 1`
      );
      const email = res.rows[0]?.value?.contactEmail;
      if (typeof email === 'string' && email.includes('@')) return email.trim();
    } catch {
      // fall through
    }
  }
  return process.env.ADMIN_ALERT_EMAIL || DEFAULT_SAAS_PAYMENT_CONFIG.contactEmail || SMTP_CANONICAL_USER;
}

function formatWebsiteRow(r: any) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    slug: r.slug,
    businessName: r.business_name,
    tagline: r.tagline || '',
    logoUrl: r.logo_url || '',
    faviconUrl: r.favicon_url || '',
    themeTemplate: r.theme_template || 'modern-corporate',
    primaryColor: r.primary_color || '#0f172a',
    secondaryColor: r.secondary_color || '#f59e0b',
    accentColor: r.accent_color || '#0284c7',
    fontFamily: r.font_family || 'Inter',
    heroTitle: r.hero_title || '',
    heroSubtitle: r.hero_subtitle || '',
    heroCtaText: r.hero_cta_text || 'Get in Touch',
    heroCtaLink: r.hero_cta_link || '#contact',
    heroImageUrl: r.hero_image_url || '',
    aboutContent: r.about_content || '',
    services: Array.isArray(r.services_json) ? r.services_json : [],
    gallery: Array.isArray(r.gallery_json) ? r.gallery_json : [],
    blog: Array.isArray(r.blog_json) ? r.blog_json : [],
    testimonials: Array.isArray(r.testimonials_json) ? r.testimonials_json : [],
    faqs: Array.isArray(r.faqs_json) ? r.faqs_json : [],
    contactEmail: r.contact_email || '',
    contactPhone: r.contact_phone || '',
    whatsappNumber: r.whatsapp_number || '',
    address: r.address || '',
    city: r.city || '',
    country: r.country || '',
    socialLinks: r.social_links_json && typeof r.social_links_json === 'object' ? r.social_links_json : {},
    navLinks: Array.isArray(r.nav_links_json) ? r.nav_links_json : [],
    footerText: r.footer_text || '',
    seoTitle: r.seo_title || '',
    seoDescription: r.seo_description || '',
    ogImageUrl: r.og_image_url || '',
    adsensePublisherId: r.adsense_publisher_id || '',
    customDomain: r.custom_domain || '',
    published: Boolean(r.published),
    maintenanceMode: Boolean(r.maintenance_mode),
    maintenanceMessage: r.maintenance_message || 'We are currently updating our website. Please check back shortly.',
    publishedAt: r.published_at,
    updatedAt: r.updated_at,
  };
}

function buildNeutralWebsiteDefaults(params: {
  businessName: string;
  slug: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  template: string;
}) {
  const safeTemplate = NEUTRAL_STARTER_TEMPLATES.has(params.template)
    ? params.template
    : 'modern-corporate';
  return {
    themeTemplate: safeTemplate,
    heroTitle: `Welcome to ${params.businessName}`,
    heroSubtitle: 'Configure this headline, your services, branding colors, and contact details from your Tenant Portal.',
    aboutContent: `${params.businessName} is an independent organization. Update this section inside your Tenant Portal under Website Builder to tell visitors about your mission, history, and leadership.`,
    footerText: `© ${new Date().getUTCFullYear()} ${params.businessName}. All rights reserved.`,
    seoTitle: `${params.businessName} — Official Website`,
    seoDescription: `Official website of ${params.businessName}. Contact us to learn more about our services and offerings.`,
  };
}

export function setupTenantPortalRoutes(app: express.Express) {
  // Cold-start guard
  app.use(['/api/tenant-portal', '/api/public/site', '/api/saas/admin', '/api/saas/register'], async (_req, _res, next) => {
    try {
      await ensureSaasTables();
      await ensureEnterpriseAuthTables();
    } catch (err) {
      console.warn('[PORTAL_ENSURE_WARN]', err);
    }
    next();
  });

  // =========================================================================
  // 1. PUBLIC SELF-SERVICE TENANT REGISTRATION (NEVER AUTO-ACTIVATES PAID PLAN)
  // =========================================================================
  app.post('/api/saas/register', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkPublicRateLimit(`reg:${ip}`, 8, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many registration attempts. Please try again in 15 minutes.' });
    }

    const body = req.body || {};
    // Honeypot spam trap
    if (body.website_hp || body.honeypot) {
      return res.status(200).json({ success: true, message: 'Registration received.' });
    }

    const businessName = sanitizeText(body.name || body.businessName, 140);
    const fullName = sanitizeText(body.fullName || body.ownerName || businessName, 120);
    const email = sanitizeText(body.email, 200).toLowerCase();
    const password = String(body.password || '');
    const phone = sanitizeText(body.phone, 50);
    const address = sanitizeText(body.address, 250);
    const city = sanitizeText(body.city, 100);
    const country = sanitizeText(body.country || 'Cameroon', 80);
    const planCode = sanitizeText(body.planCode || 'STARTER', 40).toUpperCase();
    const billingCycle = String(body.billingCycle || 'MONTHLY').toUpperCase() === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
    const paymentMethod = sanitizeText(body.paymentMethod || 'MTN_MOMO', 40).toUpperCase();
    const paymentReference = sanitizeText(body.paymentReference, 120);
    const senderPhone = sanitizeText(body.senderPhone || phone, 50);
    const proofUrl = sanitizeUrl(body.proofUrl, false);
    const template = sanitizeText(body.websiteTemplate || 'modern-corporate', 40);
    const requestedSlug = slugify(sanitizeText(body.slug || businessName, 60));

    if (!businessName || businessName.length < 2) {
      return res.status(400).json({ error: 'Organization / business name is required.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid business email address is required.' });
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.errors.join(' ') || 'Password does not meet security requirements.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    const client = await activePool.connect();
    try {
      await client.query('BEGIN');

      const planRes = await client.query(
        `SELECT * FROM plans WHERE UPPER(code) = $1 AND status = 'ACTIVE' LIMIT 1`,
        [planCode]
      );
      if (!planRes.rows[0]) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Selected subscription plan "${planCode}" is not available.` });
      }
      const plan = planRes.rows[0];
      const amount = billingCycle === 'ANNUAL' ? Number(plan.annual_price) : Number(plan.monthly_price);
      const currency = String(plan.currency || 'XAF');

      // Resolve or create Neon user account (prevent hijacking existing accounts)
      let userId: number;
      let userUid: string;
      const existingUser = await client.query(
        `SELECT id, uid, role, name FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [email]
      );

      if (existingUser.rows[0]) {
        userId = Number(existingUser.rows[0].id);
        userUid = String(existingUser.rows[0].uid);
        const credRes = await client.query(
          `SELECT password_hash FROM user_credentials WHERE user_id = $1 LIMIT 1`,
          [userId]
        );
        if (credRes.rows[0]?.password_hash) {
          const ok = await verifyPasswordArgon2id(password, credRes.rows[0].password_hash);
          if (!ok) {
            await client.query('ROLLBACK');
            return res.status(409).json({
              error: 'An account with this email already exists. Please sign in or enter the existing account password to add a workspace.',
            });
          }
        } else {
          const pwHash = await hashPasswordArgon2id(password);
          await client.query(
            `INSERT INTO user_credentials (user_id, email, password_hash, status, email_verified, must_change_password)
             VALUES ($1, $2, $3, 'ACTIVE', TRUE, FALSE)
             ON CONFLICT (user_id) DO UPDATE SET password_hash = $3, status = 'ACTIVE', updated_at = NOW()`,
            [userId, email, pwHash]
          );
        }
      } else {
        userUid = `usr_${crypto.randomBytes(10).toString('hex')}`;
        const insUser = await client.query(
          `INSERT INTO users (uid, email, name, role, email_verified, created_at)
           VALUES ($1, $2, $3, 'CLIENT', FALSE, NOW())
           RETURNING id, uid`,
          [userUid, email, fullName]
        );
        userId = Number(insUser.rows[0].id);
        const pwHash = await hashPasswordArgon2id(password);
        await client.query(
          `INSERT INTO user_credentials (user_id, email, password_hash, status, email_verified, must_change_password)
           VALUES ($1, $2, $3, 'ACTIVE', FALSE, FALSE)`,
          [userId, email, pwHash]
        );
      }

      // Ensure unique slug
      let finalSlug = requestedSlug;
      const slugCheck = await client.query(`SELECT id FROM tenants WHERE slug = $1 LIMIT 1`, [finalSlug]);
      if (slugCheck.rows[0]) {
        finalSlug = `${requestedSlug}-${crypto.randomBytes(2).toString('hex')}`;
      }

      const policy = await getLifecyclePolicy(client);
      const defaults = buildNeutralWebsiteDefaults({
        businessName,
        slug: finalSlug,
        email,
        phone,
        city,
        country,
        template: template || policy.defaultStarterTemplate,
      });

      // Create tenant in PENDING_APPROVAL + read-only state (never auto-activated!)
      const tenantRes = await client.query(
        `INSERT INTO tenants (
           name, slug, legal_name, primary_domain, status, subscription_status,
           publish_status, plan_code, currency, phone, email, address, country,
           owner_user_id, is_read_only, website_template, website_published,
           maintenance_mode, settings, ai_credits_balance, is_flagship
         ) VALUES (
           $1, $2, $3, $4, 'PENDING_APPROVAL', 'PENDING_APPROVAL',
           'DRAFT', $5, $6, $7, $8, $9, $10,
           $11, TRUE, $12, FALSE,
           FALSE, $13::jsonb, 0, FALSE
         ) RETURNING *`,
        [
          businessName,
          finalSlug,
          businessName,
          `/site/${finalSlug}`,
          planCode,
          currency,
          phone,
          email,
          [address, city].filter(Boolean).join(', '),
          country,
          userId,
          defaults.themeTemplate,
          JSON.stringify({
            primaryColor: '#0f172a',
            secondaryColor: '#f59e0b',
            accentColor: '#0284c7',
            fontFamily: 'Inter',
            tagline: '',
            currency,
          }),
        ]
      );
      const tenant = tenantRes.rows[0];

      // Owner membership
      await client.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, email, full_name, role, status, invited_by)
         VALUES ($1, $2, $3, $4, 'OWNER', 'ACTIVE', 'self-registration')`,
        [tenant.id, userUid, email, fullName]
      );

      // Provision neutral, independently branded public website (zero MADECC branding copied)
      await client.query(
        `INSERT INTO tenant_websites (
           tenant_id, slug, business_name, tagline, theme_template,
           hero_title, hero_subtitle, about_content, contact_email, contact_phone,
           whatsapp_number, address, city, country, footer_text, seo_title, seo_description,
           published, maintenance_mode
         ) VALUES (
           $1, $2, $3, '', $4,
           $5, $6, $7, $8, $9,
           $9, $10, $11, $12, $13, $14, $15,
           FALSE, FALSE
         )`,
        [
          tenant.id,
          finalSlug,
          businessName,
          defaults.themeTemplate,
          defaults.heroTitle,
          defaults.heroSubtitle,
          defaults.aboutContent,
          email,
          phone,
          address,
          city,
          country,
          defaults.footerText,
          defaults.seoTitle,
          defaults.seoDescription,
        ]
      );

      // Pending subscription record + invoice (requires real verified payment or Super Admin confirmation)
      const cycleDays = billingCycle === 'ANNUAL' ? 365 : Number(plan.billing_cycle_days || 30);
      const renewalDate = new Date(Date.now() + cycleDays * 86400000);
      const subRes = await client.query(
        `INSERT INTO subscriptions (
           tenant_id, plan_code, billing_cycle, amount, currency, status,
           payment_method, payment_reference, sender_phone, proof_url, notes, renewal_date
         ) VALUES ($1,$2,$3,$4,$5,'PENDING_CONFIRMATION',$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          tenant.id,
          planCode,
          billingCycle,
          amount,
          currency,
          paymentMethod,
          paymentReference || null,
          senderPhone || null,
          proofUrl || null,
          'Self-service tenant registration awaiting verified payment confirmation.',
          renewalDate,
        ]
      );
      const sub = subRes.rows[0];
      const invoiceNumber = makeInvoiceNumber();
      const invRes = await client.query(
        `INSERT INTO tenant_invoices (
           invoice_number, tenant_id, subscription_id, plan_code, billing_cycle,
           amount, currency, status, payment_method, payment_reference, payer_phone, proof_url, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          invoiceNumber,
          tenant.id,
          sub.id,
          planCode,
          billingCycle,
          amount,
          currency,
          paymentMethod,
          paymentReference || null,
          senderPhone || null,
          proofUrl || null,
          `Initial ${plan.name} (${billingCycle}) subscription invoice.`,
        ]
      );

      await createTenantNotification(
        tenant.id,
        {
          category: 'BILLING',
          severity: 'INFO',
          title: 'Workspace Created — Complete Payment Verification',
          message: `Invoice ${invoiceNumber} (${amount.toLocaleString()} ${currency}) has been generated for your ${plan.name} (${billingCycle}) plan. Your workspace activates once payment is verified.`,
          actionUrl: '/tenant-portal?tab=billing',
        },
        client
      );

      await client.query(
        `INSERT INTO platform_audit_logs (tenant_id, user_id, user_email, action, resource_type, resource_id, ip_address, metadata)
         VALUES ($1,$2,$3,'TENANT_SELF_REGISTERED','SAAS_TENANT',$4,$5,$6::jsonb)`,
        [
          tenant.id,
          userUid,
          email,
          String(tenant.id),
          ip,
          JSON.stringify({ planCode, billingCycle, invoiceNumber, paymentMethod }),
        ]
      );

      await client.query('COMMIT');

      // Create authenticated Neon session so registrant can immediately open /tenant-portal
      const { sessionToken } = await createDatabaseSession(userUid, email, 'CLIENT');
      res.cookie('madecc_auth_session', sessionToken, getCookieOpts(req, 7 * 24 * 60 * 60 * 1000));

      // Send confirmation email to registrant (independently branded) & alert to Super Admin
      const adminEmail = await getAdminAlertEmail();
      sendLoggedEmail({
        tenantId: tenant.id,
        category: 'TENANT_REGISTRATION_CONFIRMATION',
        to: email,
        subject: `[${businessName}] Workspace Created — Invoice ${invoiceNumber}`,
        text: `Welcome to your Tenant Portal. Invoice ${invoiceNumber} for ${plan.name} (${billingCycle}) — ${amount.toLocaleString()} ${currency} is pending verification.`,
        html: buildTenantBrandedEmailHtml({
          brand: { businessName, contactEmail: email, contactPhone: phone, address: [address, city, country].filter(Boolean).join(', ') },
          title: 'Your Tenant Portal Is Ready for Verification',
          badge: `INVOICE ${invoiceNumber}`,
          recipientName: fullName,
          leadParagraph: `Thank you for registering ${businessName}. Your isolated tenant workspace has been provisioned in Pending Verification mode.`,
          sectionsHtml: `
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;font-size:13px;line-height:1.7;">
              <div><strong>Workspace Slug:</strong> ${finalSlug}</div>
              <div><strong>Plan:</strong> ${plan.name} (${billingCycle})</div>
              <div><strong>Amount Due:</strong> ${amount.toLocaleString()} ${currency}</div>
              <div><strong>Payment Method:</strong> ${paymentMethod}</div>
              <div><strong>Invoice Number:</strong> ${invoiceNumber}</div>
              <div><strong>Status:</strong> Awaiting Payment Verification</div>
            </div>
            <p style="font-size:13px;color:#334155;margin-top:14px;">Sign in to your Tenant Portal to submit or review your payment proof. Editing, API access, and website publishing unlock automatically once payment is verified.</p>
          `,
        }),
      }).catch(() => {});

      sendLoggedEmail({
        tenantId: tenant.id,
        category: 'ADMIN_NEW_TENANT_ALERT',
        to: adminEmail,
        isAdminNotification: true,
        subject: `[SaaS Registration] ${businessName} — ${plan.name} (${invoiceNumber})`,
        text: `New tenant registration: ${businessName} (${email}). Plan: ${plan.name} ${billingCycle}, Amount: ${amount} ${currency}, Ref: ${paymentReference || 'none'}.`,
        html: buildTenantBrandedEmailHtml({
          brand: { businessName: 'Platform Administration', contactEmail: adminEmail },
          title: 'New Tenant Subscription Registration',
          badge: invoiceNumber,
          leadParagraph: `${businessName} submitted a self-service SaaS registration and requires payment verification.`,
          sectionsHtml: `
            <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:14px;font-size:13px;line-height:1.7;">
              <div><strong>Tenant:</strong> ${businessName} (ID #${tenant.id}, /${finalSlug})</div>
              <div><strong>Owner:</strong> ${fullName} (${email}, ${phone || 'no phone'})</div>
              <div><strong>Plan:</strong> ${plan.name} (${billingCycle}) — ${amount.toLocaleString()} ${currency}</div>
              <div><strong>Payment Method:</strong> ${paymentMethod} | Ref: ${paymentReference || 'Not submitted yet'}</div>
            </div>
          `,
        }),
      }).catch(() => {});

      return res.status(201).json({
        success: true,
        sessionToken,
        tenant: {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          status: tenant.status,
          subscriptionStatus: tenant.subscription_status,
          planCode: tenant.plan_code,
          isReadOnly: true,
        },
        invoice: invRes.rows[0],
        subscription: sub,
        redirectTo: '/tenant-portal',
      });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[SAAS_REGISTER_ERR]', err);
      return res.status(500).json({ error: 'Unable to complete registration. Please check your details and try again.' });
    } finally {
      client.release();
    }
  });

  // =========================================================================
  // 2. TENANT PORTAL ROUTES (/api/tenant-portal/*) — STRICT ISOLATION & RBAC
  // =========================================================================
  app.get('/api/tenant-portal/my-tenants', requireEnterpriseUser, async (req: AuthedPortalRequest, res: Response) => {
    const user = req.enterpriseUser!;
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    try {
      let rows: any[];
      if (user.access.isSuperAdmin) {
        const allRes = await activePool.query(
          `SELECT id, name, slug, logo_url, plan_code, status, subscription_status, subscription_expires_at,
                  is_read_only, is_flagship, website_published, 'SUPER_ADMIN' AS membership_role
           FROM tenants
           ORDER BY is_flagship DESC, id DESC`
        );
        rows = allRes.rows;
      } else {
        const myRes = await activePool.query(
          `SELECT DISTINCT t.id, t.name, t.slug, t.logo_url, t.plan_code, t.status, t.subscription_status,
                  t.subscription_expires_at, t.is_read_only, t.is_flagship, t.website_published,
                  COALESCE(tm.role, CASE WHEN t.owner_user_id = $1 THEN 'OWNER' ELSE 'MEMBER' END) AS membership_role
           FROM tenants t
           LEFT JOIN tenant_memberships tm
             ON tm.tenant_id = t.id
            AND (LOWER(tm.email) = $2 OR tm.user_id = $3 OR tm.user_id = $4)
            AND tm.status IN ('ACTIVE','INVITED')
           WHERE t.owner_user_id = $1 OR tm.id IS NOT NULL
           ORDER BY t.id DESC`,
          [user.id, user.email.toLowerCase(), user.uid, String(user.id)]
        );
        rows = myRes.rows;
      }

      return res.json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          isSuperAdmin: user.access.isSuperAdmin,
        },
        tenants: rows.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          logoUrl: r.logo_url,
          planCode: r.plan_code,
          status: r.status,
          subscriptionStatus: r.subscription_status || r.status,
          subscriptionExpiresAt: r.subscription_expires_at,
          isReadOnly: Boolean(r.is_read_only),
          isFlagship: Boolean(r.is_flagship),
          websitePublished: Boolean(r.website_published),
          role: r.membership_role,
        })),
      });
    } catch (err: any) {
      console.error('[MY_TENANTS_ERR]', err);
      return res.status(500).json({ error: 'Failed to load workspaces.' });
    }
  });

  app.get('/api/tenant-portal/:tenantId/overview', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const snapshot = await getTenantEntitlementsAndUsage(tenantId);
      if (!snapshot) return res.status(404).json({ error: 'Tenant not found.' });

      const [invRes, notifRes, enqRes, webRes, payCfgRes] = await Promise.all([
        activePool.query(`SELECT * FROM tenant_invoices WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 8`, [tenantId]),
        activePool.query(`SELECT COUNT(*)::int AS cnt FROM tenant_notifications WHERE tenant_id = $1 AND is_read = FALSE`, [tenantId]),
        activePool.query(`SELECT COUNT(*)::int AS cnt FROM tenant_enquiries WHERE tenant_id = $1 AND status = 'NEW'`, [tenantId]),
        activePool.query(`SELECT slug, published, maintenance_mode, updated_at FROM tenant_websites WHERE tenant_id = $1 LIMIT 1`, [tenantId]),
        activePool.query(`SELECT value FROM saas_platform_settings WHERE key = 'saas_payment_config' LIMIT 1`),
      ]);

      return res.json({
        snapshot,
        membershipRole: req.tenantMembershipRole,
        unreadNotifications: Number(notifRes.rows[0]?.cnt || 0),
        newEnquiries: Number(enqRes.rows[0]?.cnt || 0),
        websiteSummary: webRes.rows[0] || null,
        recentInvoices: invRes.rows,
        paymentConfig: payCfgRes.rows[0]?.value ? { ...DEFAULT_SAAS_PAYMENT_CONFIG, ...payCfgRes.rows[0].value } : DEFAULT_SAAS_PAYMENT_CONFIG,
      });
    } catch (err: any) {
      console.error('[PORTAL_OVERVIEW_ERR]', err);
      return res.status(500).json({ error: 'Failed to load tenant overview.' });
    }
  });

  // --- Team / Staff Management (enforces max_users + writable) ---
  app.get('/api/tenant-portal/:tenantId/members', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT id, user_id, email, full_name, role, permissions, status, invited_by, invited_at, last_active_at, created_at
       FROM tenant_memberships WHERE tenant_id = $1 ORDER BY id ASC`,
      [tenantId]
    );
    return res.json({ members: rows.rows });
  });

  app.post('/api/tenant-portal/:tenantId/members', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const role = req.tenantMembershipRole || 'MEMBER';
    if (!['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
      return res.status(403).json({ error: 'Only workspace owners or admins can invite staff members.' });
    }
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const quotaCheck = await assertTenantQuota(tenantId, 'users', 1);
    if (!quotaCheck.allowed) return res.status(quotaCheck.statusCode).json(quotaCheck);

    const email = sanitizeText(req.body?.email, 200).toLowerCase();
    const fullName = sanitizeText(req.body?.fullName, 120) || email.split('@')[0];
    const staffRole = ['ADMIN', 'MANAGER', 'EDITOR', 'MEMBER'].includes(String(req.body?.role || '').toUpperCase())
      ? String(req.body.role).toUpperCase()
      : 'MEMBER';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid staff email address is required.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    try {
      const dup = await activePool.query(
        `SELECT id FROM tenant_memberships WHERE tenant_id = $1 AND LOWER(email) = $2 LIMIT 1`,
        [tenantId, email]
      );
      if (dup.rows[0]) {
        return res.status(409).json({ error: 'This email is already a member of your workspace.' });
      }
      const ins = await activePool.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, email, full_name, role, status, invited_by, invited_at)
         VALUES ($1, $2, $3, $4, $5, 'INVITED', $6, NOW())
         RETURNING id, user_id, email, full_name, role, status, invited_at`,
        [tenantId, `inv_${crypto.randomBytes(6).toString('hex')}`, email, fullName, staffRole, req.enterpriseUser!.email]
      );

      const snap = quotaCheck.snapshot!;
      sendLoggedEmail({
        tenantId,
        category: 'STAFF_INVITATION',
        to: email,
        subject: `[${snap.tenantName}] You have been invited to join as ${staffRole}`,
        text: `${req.enterpriseUser!.name} invited you to join ${snap.tenantName} as ${staffRole}.`,
        html: buildTenantBrandedEmailHtml({
          brand: { businessName: snap.tenantName, contactEmail: snap.tenantEmail },
          title: `Invitation to ${snap.tenantName}`,
          badge: `ROLE: ${staffRole}`,
          recipientName: fullName,
          leadParagraph: `${req.enterpriseUser!.name} has invited you to access the ${snap.tenantName} workspace with the ${staffRole} role.`,
          sectionsHtml: `<p style="font-size:13px;color:#334155;">Register or sign in using <strong>${email}</strong> to access your assigned workspace modules.</p>`,
        }),
      }).catch(() => {});

      return res.status(201).json({ success: true, member: ins.rows[0] });
    } catch (err: any) {
      console.error('[MEMBER_INVITE_ERR]', err);
      return res.status(500).json({ error: 'Failed to invite team member.' });
    }
  });

  app.delete('/api/tenant-portal/:tenantId/members/:memberId', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const memberId = Number(req.params.memberId);
    if (!['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(req.tenantMembershipRole || '')) {
      return res.status(403).json({ error: 'Insufficient role permissions.' });
    }
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await activePool.query(
      `DELETE FROM tenant_memberships WHERE id = $1 AND tenant_id = $2 AND role <> 'OWNER'`,
      [memberId, tenantId]
    );
    return res.json({ success: true });
  });

  // --- Tenant Records (Customers/Students/Clients — enforces max_records, GET stays readable in read-only mode) ---
  app.get('/api/tenant-portal/:tenantId/records', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT * FROM tenant_records WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 500`,
      [tenantId]
    );
    return res.json({ records: rows.rows });
  });

  app.post('/api/tenant-portal/:tenantId/records', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const quotaCheck = await assertTenantQuota(tenantId, 'records', 1);
    if (!quotaCheck.allowed) return res.status(quotaCheck.statusCode).json(quotaCheck);

    const fullName = sanitizeText(req.body?.fullName, 160);
    if (!fullName) return res.status(400).json({ error: 'Record name is required.' });
    const recordType = sanitizeText(req.body?.recordType || 'CUSTOMER', 40).toUpperCase();
    const email = sanitizeText(req.body?.email, 200).toLowerCase();
    const phone = sanitizeText(req.body?.phone, 50);
    const referenceCode = sanitizeText(req.body?.referenceCode, 60) || `REC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const notes = sanitizeText(req.body?.notes, 2000);

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const ins = await activePool.query(
      `INSERT INTO tenant_records (tenant_id, record_type, full_name, email, phone, reference_code, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [tenantId, recordType, fullName, email, phone, referenceCode, notes, req.enterpriseUser!.email]
    );
    return res.status(201).json({ success: true, record: ins.rows[0] });
  });

  app.delete('/api/tenant-portal/:tenantId/records/:recordId', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await activePool.query(
      `UPDATE tenant_records SET status = 'ARCHIVED', updated_at = NOW() WHERE id = $1 AND tenant_id = $2`,
      [Number(req.params.recordId), tenantId]
    );
    return res.json({ success: true });
  });

  // --- Branches / Departments (enforces branches module + max_branches) ---
  app.get('/api/tenant-portal/:tenantId/branches', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT * FROM tenant_branches WHERE tenant_id = $1 ORDER BY id ASC`,
      [tenantId]
    );
    return res.json({ branches: rows.rows });
  });

  app.post('/api/tenant-portal/:tenantId/branches', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const modCheck = await assertTenantModuleAccess(tenantId, 'branches');
    if (!modCheck.allowed) return res.status(modCheck.statusCode).json(modCheck);
    const quotaCheck = await assertTenantQuota(tenantId, 'branches', 1);
    if (!quotaCheck.allowed) return res.status(quotaCheck.statusCode).json(quotaCheck);

    const name = sanitizeText(req.body?.name, 140);
    if (!name) return res.status(400).json({ error: 'Branch name is required.' });
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const ins = await activePool.query(
      `INSERT INTO tenant_branches (tenant_id, name, code, city, address, phone, email, manager_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        tenantId,
        name,
        sanitizeText(req.body?.code, 30),
        sanitizeText(req.body?.city, 80),
        sanitizeText(req.body?.address, 200),
        sanitizeText(req.body?.phone, 50),
        sanitizeText(req.body?.email, 160),
        sanitizeText(req.body?.managerName, 120),
      ]
    );
    return res.status(201).json({ success: true, branch: ins.rows[0] });
  });

  app.delete('/api/tenant-portal/:tenantId/branches/:branchId', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await activePool.query(
      `DELETE FROM tenant_branches WHERE id = $1 AND tenant_id = $2`,
      [Number(req.params.branchId), tenantId]
    );
    return res.json({ success: true });
  });

  // --- Independent Public Website Builder ---
  app.get('/api/tenant-portal/:tenantId/website', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const webRes = await activePool.query(`SELECT * FROM tenant_websites WHERE tenant_id = $1 LIMIT 1`, [tenantId]);
    if (webRes.rows[0]) {
      return res.json({ website: formatWebsiteRow(webRes.rows[0]) });
    }
    const tRes = await activePool.query(`SELECT name, slug, email, phone, address, country, website_template FROM tenants WHERE id = $1 LIMIT 1`, [tenantId]);
    if (!tRes.rows[0]) return res.status(404).json({ error: 'Tenant not found.' });
    const t = tRes.rows[0];
    const defaults = buildNeutralWebsiteDefaults({
      businessName: t.name,
      slug: t.slug,
      email: t.email || '',
      phone: t.phone || '',
      city: '',
      country: t.country || '',
      template: t.website_template || 'modern-corporate',
    });
    const ins = await activePool.query(
      `INSERT INTO tenant_websites (
         tenant_id, slug, business_name, theme_template, hero_title, hero_subtitle,
         about_content, contact_email, contact_phone, address, country,
         footer_text, seo_title, seo_description, published, maintenance_mode
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,FALSE,FALSE)
       RETURNING *`,
      [
        tenantId, t.slug, t.name, defaults.themeTemplate, defaults.heroTitle,
        defaults.heroSubtitle, defaults.aboutContent, t.email || '', t.phone || '',
        t.address || '', t.country || '', defaults.footerText, defaults.seoTitle, defaults.seoDescription,
      ]
    );
    return res.json({ website: formatWebsiteRow(ins.rows[0]) });
  });

  app.put('/api/tenant-portal/:tenantId/website', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const modCheck = await assertTenantModuleAccess(tenantId, 'website');
    if (!modCheck.allowed) return res.status(modCheck.statusCode).json(modCheck);

    const b = req.body || {};
    const template = NEUTRAL_STARTER_TEMPLATES.has(String(b.themeTemplate || ''))
      ? String(b.themeTemplate)
      : 'modern-corporate';

    const cleanArray = (arr: unknown, max: number) =>
      Array.isArray(arr) ? arr.slice(0, max) : [];

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    try {
      const upd = await activePool.query(
        `UPDATE tenant_websites SET
           business_name = $1,
           tagline = $2,
           logo_url = $3,
           favicon_url = $4,
           theme_template = $5,
           primary_color = $6,
           secondary_color = $7,
           accent_color = $8,
           font_family = $9,
           hero_title = $10,
           hero_subtitle = $11,
           hero_cta_text = $12,
           hero_cta_link = $13,
           hero_image_url = $14,
           about_content = $15,
           services_json = $16::jsonb,
           gallery_json = $17::jsonb,
           blog_json = $18::jsonb,
           testimonials_json = $19::jsonb,
           faqs_json = $20::jsonb,
           contact_email = $21,
           contact_phone = $22,
           whatsapp_number = $23,
           address = $24,
           city = $25,
           country = $26,
           social_links_json = $27::jsonb,
           nav_links_json = $28::jsonb,
           footer_text = $29,
           seo_title = $30,
           seo_description = $31,
           og_image_url = $32,
           adsense_publisher_id = $33,
           custom_domain = $34,
           maintenance_mode = $35,
           maintenance_message = $36,
           updated_at = NOW()
         WHERE tenant_id = $37
         RETURNING *`,
        [
          sanitizeText(b.businessName, 140) || 'My Organization',
          sanitizeText(b.tagline, 200),
          sanitizeUrl(b.logoUrl),
          sanitizeUrl(b.faviconUrl),
          template,
          sanitizeHexColor(b.primaryColor, '#0f172a'),
          sanitizeHexColor(b.secondaryColor, '#f59e0b'),
          sanitizeHexColor(b.accentColor, '#0284c7'),
          sanitizeText(b.fontFamily || 'Inter', 60),
          sanitizeText(b.heroTitle, 200),
          sanitizeText(b.heroSubtitle, 500),
          sanitizeText(b.heroCtaText || 'Get in Touch', 60),
          sanitizeUrl(b.heroCtaLink) || '#contact',
          sanitizeUrl(b.heroImageUrl),
          sanitizeText(b.aboutContent, 6000),
          JSON.stringify(cleanArray(b.services, 24)),
          JSON.stringify(cleanArray(b.gallery, 30)),
          JSON.stringify(cleanArray(b.blog, 24)),
          JSON.stringify(cleanArray(b.testimonials, 20)),
          JSON.stringify(cleanArray(b.faqs, 30)),
          sanitizeText(b.contactEmail, 200),
          sanitizeText(b.contactPhone, 60),
          sanitizeText(b.whatsappNumber, 40),
          sanitizeText(b.address, 250),
          sanitizeText(b.city, 100),
          sanitizeText(b.country, 80),
          JSON.stringify(b.socialLinks && typeof b.socialLinks === 'object' ? b.socialLinks : {}),
          JSON.stringify(cleanArray(b.navLinks, 12)),
          sanitizeText(b.footerText, 300),
          sanitizeText(b.seoTitle, 160),
          sanitizeText(b.seoDescription, 320),
          sanitizeUrl(b.ogImageUrl),
          sanitizeText(b.adsensePublisherId, 60),
          normalizeHostname(b.customDomain),
          Boolean(b.maintenanceMode),
          sanitizeText(b.maintenanceMessage || 'We are currently updating our website. Please check back shortly.', 300),
          tenantId,
        ]
      );
      if (!upd.rows[0]) return res.status(404).json({ error: 'Website configuration not found.' });
      await activePool.query(
        `UPDATE tenants SET website_template = $1, maintenance_mode = $2, updated_at = NOW() WHERE id = $3`,
        [template, Boolean(b.maintenanceMode), tenantId]
      );
      return res.json({ success: true, website: formatWebsiteRow(upd.rows[0]) });
    } catch (err: any) {
      console.error('[WEBSITE_UPDATE_ERR]', err);
      return res.status(500).json({ error: 'Failed to save website configuration.' });
    }
  });

  app.post('/api/tenant-portal/:tenantId/website/publish', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const publish = req.body?.published !== false;
    if (publish) {
      const writeCheck = await assertTenantWritable(tenantId);
      if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    }
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const upd = await activePool.query(
      `UPDATE tenant_websites
       SET published = $1, published_at = CASE WHEN $1 THEN NOW() ELSE published_at END, updated_at = NOW()
       WHERE tenant_id = $2 RETURNING *`,
      [publish, tenantId]
    );
    await activePool.query(
      `UPDATE tenants SET website_published = $1, updated_at = NOW() WHERE id = $2`,
      [publish, tenantId]
    );
    return res.json({ success: true, website: upd.rows[0] ? formatWebsiteRow(upd.rows[0]) : null });
  });

  // --- Website Enquiries ---
  app.get('/api/tenant-portal/:tenantId/enquiries', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT * FROM tenant_enquiries WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [tenantId]
    );
    return res.json({ enquiries: rows.rows });
  });

  app.put('/api/tenant-portal/:tenantId/enquiries/:enquiryId', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const status = ['NEW', 'READ', 'REPLIED', 'CLOSED'].includes(String(req.body?.status || '').toUpperCase())
      ? String(req.body.status).toUpperCase()
      : 'READ';
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await activePool.query(
      `UPDATE tenant_enquiries SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
      [status, Number(req.params.enquiryId), tenantId]
    );
    return res.json({ success: true });
  });

  // --- Billing, Renewal Checkout & Invoices (NEVER self-activates paid plans!) ---
  app.get('/api/tenant-portal/:tenantId/billing/invoices', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const [invRes, subRes, plansRes, payCfgRes] = await Promise.all([
      activePool.query(`SELECT * FROM tenant_invoices WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 50`, [tenantId]),
      activePool.query(`SELECT * FROM subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 20`, [tenantId]),
      activePool.query(`SELECT * FROM plans WHERE status = 'ACTIVE' AND is_public = TRUE ORDER BY display_order ASC`),
      activePool.query(`SELECT value FROM saas_platform_settings WHERE key = 'saas_payment_config' LIMIT 1`),
    ]);
    return res.json({
      invoices: invRes.rows,
      subscriptions: subRes.rows,
      plans: plansRes.rows,
      paymentConfig: payCfgRes.rows[0]?.value ? { ...DEFAULT_SAAS_PAYMENT_CONFIG, ...payCfgRes.rows[0].value } : DEFAULT_SAAS_PAYMENT_CONFIG,
    });
  });

  app.post('/api/tenant-portal/:tenantId/billing/checkout', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const planCode = sanitizeText(req.body?.planCode, 40).toUpperCase();
    const billingCycle = String(req.body?.billingCycle || 'MONTHLY').toUpperCase() === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
    const paymentMethod = sanitizeText(req.body?.paymentMethod || 'MTN_MOMO', 40).toUpperCase();
    const paymentReference = sanitizeText(req.body?.paymentReference, 120);
    const payerPhone = sanitizeText(req.body?.payerPhone, 50);
    const proofUrl = sanitizeUrl(req.body?.proofUrl, false);
    const notes = sanitizeText(req.body?.notes, 500);

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    const client = await activePool.connect();
    try {
      await client.query('BEGIN');
      const [tRes, pRes] = await Promise.all([
        client.query(`SELECT * FROM tenants WHERE id = $1 LIMIT 1`, [tenantId]),
        client.query(`SELECT * FROM plans WHERE UPPER(code) = $1 AND status = 'ACTIVE' LIMIT 1`, [planCode]),
      ]);
      const tenant = tRes.rows[0];
      const plan = pRes.rows[0];
      if (!tenant) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Tenant not found.' });
      }
      if (!plan) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Selected plan is unavailable.' });
      }

      const amount = billingCycle === 'ANNUAL' ? Number(plan.annual_price) : Number(plan.monthly_price);
      const currency = String(plan.currency || 'XAF');
      const cycleDays = billingCycle === 'ANNUAL' ? 365 : Number(plan.billing_cycle_days || 30);
      const renewalDate = new Date(Date.now() + cycleDays * 86400000);
      const invoiceNumber = makeInvoiceNumber();

      const subRes = await client.query(
        `INSERT INTO subscriptions (
           tenant_id, plan_code, billing_cycle, amount, currency, status,
           payment_method, payment_reference, sender_phone, proof_url, notes, renewal_date
         ) VALUES ($1,$2,$3,$4,$5,'PENDING_CONFIRMATION',$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [tenantId, planCode, billingCycle, amount, currency, paymentMethod, paymentReference || null, payerPhone || null, proofUrl || null, notes || 'Renewal/upgrade submitted via Tenant Portal', renewalDate]
      );
      const invRes = await client.query(
        `INSERT INTO tenant_invoices (
           invoice_number, tenant_id, subscription_id, plan_code, billing_cycle,
           amount, currency, status, payment_method, payment_reference, payer_phone, proof_url, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',$8,$9,$10,$11,$12)
         RETURNING *`,
        [invoiceNumber, tenantId, subRes.rows[0].id, planCode, billingCycle, amount, currency, paymentMethod, paymentReference || null, payerPhone || null, proofUrl || null, notes || null]
      );

      await createTenantNotification(
        tenantId,
        {
          category: 'BILLING',
          severity: 'INFO',
          title: `Payment Proof Received — ${invoiceNumber}`,
          message: `Your ${plan.name} (${billingCycle}) request for ${amount.toLocaleString()} ${currency} is pending payment verification.`,
        },
        client
      );
      await client.query('COMMIT');

      const adminEmail = await getAdminAlertEmail();
      if (tenant.email) {
        sendLoggedEmail({
          tenantId,
          category: 'PAYMENT_PROOF_SUBMITTED',
          to: tenant.email,
          subject: `[${tenant.name}] Payment Proof Received (${invoiceNumber})`,
          text: `We received your payment request ${invoiceNumber} for ${plan.name} (${billingCycle}) — ${amount.toLocaleString()} ${currency}. It is pending verification.`,
          html: buildTenantBrandedEmailHtml({
            brand: { businessName: tenant.name, contactEmail: tenant.email },
            title: 'Payment Submission Received',
            badge: `INVOICE ${invoiceNumber}`,
            leadParagraph: 'Your renewal/upgrade request has been logged and is awaiting payment verification.',
            sectionsHtml: `<p style="font-size:13px;color:#334155;"><strong>Plan:</strong> ${plan.name} (${billingCycle})<br/><strong>Amount:</strong> ${amount.toLocaleString()} ${currency}<br/><strong>Method:</strong> ${paymentMethod}<br/><strong>Reference:</strong> ${paymentReference || 'Pending'}</p>`,
          }),
        }).catch(() => {});
      }
      sendLoggedEmail({
        tenantId,
        category: 'ADMIN_PAYMENT_VERIFICATION_ALERT',
        to: adminEmail,
        isAdminNotification: true,
        subject: `[Payment Verification] ${tenant.name} — ${invoiceNumber} (${amount.toLocaleString()} ${currency})`,
        text: `Tenant ${tenant.name} submitted payment proof ${invoiceNumber} via ${paymentMethod}. Ref: ${paymentReference || 'N/A'}.`,
        html: buildTenantBrandedEmailHtml({
          brand: { businessName: 'Platform Billing Verification', contactEmail: adminEmail },
          title: 'Payment Verification Required',
          badge: invoiceNumber,
          leadParagraph: `${tenant.name} submitted a subscription payment proof in the Tenant Portal.`,
          sectionsHtml: `<p style="font-size:13px;color:#334155;"><strong>Plan:</strong> ${plan.name} (${billingCycle})<br/><strong>Amount:</strong> ${amount.toLocaleString()} ${currency}<br/><strong>Method:</strong> ${paymentMethod}<br/><strong>Reference:</strong> ${paymentReference || 'Not provided'}<br/><strong>Payer Phone:</strong> ${payerPhone || 'Not provided'}</p>`,
        }),
      }).catch(() => {});

      return res.status(201).json({
        success: true,
        message: 'Payment request submitted. Your subscription will activate automatically once payment is verified.',
        invoice: invRes.rows[0],
        subscription: subRes.rows[0],
      });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[BILLING_CHECKOUT_ERR]', err);
      return res.status(500).json({ error: 'Failed to submit payment request.' });
    } finally {
      client.release();
    }
  });

  // --- Tenant API Keys & Usage Logs (enforces api module + active sub; secret shown ONCE!) ---
  app.get('/api/tenant-portal/:tenantId/api/keys', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables().catch(() => {});
    const keysRes = await activePool.query(
      `SELECT id, name, key_id, secret_prefix, environment, permissions, rate_limit_per_minute,
              monthly_quota, status, last_used_at, expires_at, created_at
       FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [tenantId]
    );
    return res.json({ keys: keysRes.rows });
  });

  app.post('/api/tenant-portal/:tenantId/api/keys', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const modCheck = await assertTenantModuleAccess(tenantId, 'api');
    if (!modCheck.allowed) return res.status(modCheck.statusCode).json(modCheck);

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables();

    const snap = modCheck.snapshot!;
    const existingKeys = await activePool.query(
      `SELECT COUNT(*)::int AS cnt FROM api_keys WHERE tenant_id = $1 AND status = 'ACTIVE'`,
      [tenantId]
    );
    const maxKeys = Number(snap.customRestrictions?.maxApiKeys ?? 5);
    if (maxKeys > 0 && Number(existingKeys.rows[0]?.cnt || 0) >= maxKeys) {
      return res.status(429).json({ error: `Your plan allows up to ${maxKeys} active API keys. Revoke an unused key first.` });
    }

    const name = sanitizeText(req.body?.name || 'Production API Key', 100);
    const env = String(req.body?.environment || 'production') === 'sandbox' ? 'sandbox' : 'production';
    const keyId = `mdk_${env === 'sandbox' ? 'sbx' : 'live'}_${crypto.randomBytes(6).toString('hex')}`;
    const rawSecret = `mds_${crypto.randomBytes(24).toString('base64url')}`;
    const secretHash = hashTokenSha256(rawSecret);
    const secretPrefix = rawSecret.slice(0, 10);
    const permissions = Array.isArray(req.body?.permissions)
      ? req.body.permissions.slice(0, 12).map((p: any) => sanitizeText(p, 60)).filter(Boolean)
      : ['boq:calculate', 'budget:calculate', 'costs:read'];

    const ins = await activePool.query(
      `INSERT INTO api_keys (
         tenant_id, customer_email, name, key_id, secret_hash, secret_prefix,
         environment, permissions, rate_limit_per_minute, monthly_quota, status, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,'ACTIVE',$11)
       RETURNING id, name, key_id, secret_prefix, environment, permissions, rate_limit_per_minute, monthly_quota, status, expires_at, created_at`,
      [
        tenantId,
        snap.tenantEmail || req.enterpriseUser!.email,
        name,
        keyId,
        secretHash,
        secretPrefix,
        env,
        JSON.stringify(permissions),
        snap.apiRateLimitPerMin,
        snap.quotas.apiRequests.limit,
        snap.subscriptionExpiresAt ? new Date(snap.subscriptionExpiresAt) : null,
      ]
    );

    return res.status(201).json({
      success: true,
      apiKey: ins.rows[0],
      // Shown once — never stored in plaintext or returned again
      secretOnce: rawSecret,
    });
  });

  app.delete('/api/tenant-portal/:tenantId/api/keys/:keyId', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables();
    await activePool.query(
      `UPDATE api_keys SET status = 'REVOKED', updated_at = NOW() WHERE id = $1 AND tenant_id = $2`,
      [Number(req.params.keyId), tenantId]
    );
    return res.json({ success: true });
  });

  app.get('/api/tenant-portal/:tenantId/api/logs', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables().catch(() => {});
    const logsRes = await activePool.query(
      `SELECT id, key_id, endpoint, method, status_code, latency_ms, error_message, timestamp
       FROM api_requests_log WHERE tenant_id = $1 ORDER BY timestamp DESC LIMIT 100`,
      [tenantId]
    );
    return res.json({ logs: logsRes.rows });
  });

  // --- Tenant Communications (enforces emails / whatsapp_sms quota) ---
  app.post('/api/tenant-portal/:tenantId/communications/send', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const writeCheck = await assertTenantWritable(tenantId);
    if (!writeCheck.allowed) return res.status(writeCheck.statusCode).json(writeCheck);
    const modCheck = await assertTenantModuleAccess(tenantId, 'communications');
    if (!modCheck.allowed) return res.status(modCheck.statusCode).json(modCheck);
    const quotaCheck = await assertTenantQuota(tenantId, 'emails', 1);
    if (!quotaCheck.allowed) return res.status(quotaCheck.statusCode).json(quotaCheck);

    const recipient = sanitizeText(req.body?.to, 200).toLowerCase();
    const subject = sanitizeText(req.body?.subject, 200);
    const message = sanitizeText(req.body?.message, 4000);
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return res.status(400).json({ error: 'Valid recipient email is required.' });
    }
    if (!subject || !message) {
      return res.status(400).json({ error: 'Subject and message body are required.' });
    }

    const snap = quotaCheck.snapshot!;
    const dispatch = await sendLoggedEmail({
      tenantId,
      category: 'TENANT_COMMUNICATION',
      to: recipient,
      subject,
      text: message,
      replyTo: snap.tenantEmail || undefined,
      html: buildTenantBrandedEmailHtml({
        brand: { businessName: snap.tenantName, contactEmail: snap.tenantEmail },
        title: subject,
        leadParagraph: message,
        sectionsHtml: '',
      }),
    });

    if (!dispatch.ok) {
      return res.status(502).json({
        success: false,
        error: dispatch.configured
          ? 'Message queued for retry because the SMTP server returned a temporary error.'
          : 'SMTP email server is not configured yet in this environment.',
      });
    }
    return res.json({ success: true, messageId: dispatch.messageId });
  });

  // --- Support Tickets ---
  app.get('/api/tenant-portal/:tenantId/support', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT * FROM tenant_support_tickets WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [tenantId]
    );
    return res.json({ tickets: rows.rows });
  });

  app.post('/api/tenant-portal/:tenantId/support', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const subject = sanitizeText(req.body?.subject, 180);
    const message = sanitizeText(req.body?.message, 4000);
    const category = sanitizeText(req.body?.category || 'GENERAL', 40).toUpperCase();
    const priority = ['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(String(req.body?.priority || '').toUpperCase())
      ? String(req.body.priority).toUpperCase()
      : 'NORMAL';
    if (!subject || !message) return res.status(400).json({ error: 'Subject and message are required.' });

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const ticketNumber = makeTicketNumber();
    const ins = await activePool.query(
      `INSERT INTO tenant_support_tickets (ticket_number, tenant_id, created_by_email, subject, category, priority, message)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [ticketNumber, tenantId, req.enterpriseUser!.email, subject, category, priority, message]
    );

    const adminEmail = await getAdminAlertEmail();
    sendLoggedEmail({
      tenantId,
      category: 'SUPPORT_TICKET_ALERT',
      to: adminEmail,
      isAdminNotification: true,
      subject: `[Support ${ticketNumber}] ${subject} (${priority})`,
      text: `Tenant #${tenantId} (${req.enterpriseUser!.email}): ${message}`,
      html: buildTenantBrandedEmailHtml({
        brand: { businessName: 'Platform Support Desk', contactEmail: adminEmail },
        title: `New Support Ticket ${ticketNumber}`,
        badge: `${category} • ${priority}`,
        leadParagraph: `From: ${req.enterpriseUser!.email} (Tenant #${tenantId})`,
        sectionsHtml: `<p style="font-size:14px;color:#334155;white-space:pre-line;">${message.replace(/[<>]/g, '')}</p>`,
      }),
    }).catch(() => {});

    return res.status(201).json({ success: true, ticket: ins.rows[0] });
  });

  // --- Notifications ---
  app.get('/api/tenant-portal/:tenantId/notifications', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT * FROM tenant_notifications WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 60`,
      [tenantId]
    );
    return res.json({ notifications: rows.rows });
  });

  app.post('/api/tenant-portal/:tenantId/notifications/mark-read', requireTenantAccess(), async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.tenantId);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await activePool.query(`UPDATE tenant_notifications SET is_read = TRUE WHERE tenant_id = $1`, [tenantId]);
    return res.json({ success: true });
  });

  // =========================================================================
  // 3. PUBLIC TENANT WEBSITE ROUTES (100% INDEPENDENT BRANDING)
  // =========================================================================
  app.get('/api/public/site/:slug', async (req: Request, res: Response) => {
    const slug = slugify(String(req.params.slug || ''));
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const siteRes = await activePool.query(
        `SELECT w.*, t.subscription_status, t.status AS tenant_status, t.is_flagship
         FROM tenant_websites w
         JOIN tenants t ON t.id = w.tenant_id
         WHERE LOWER(w.slug) = $1
         LIMIT 1`,
        [slug]
      );
      const row = siteRes.rows[0];
      if (!row) {
        return res.status(404).json({ error: 'Website not found.' });
      }
      if (!row.published) {
        return res.status(404).json({ error: 'This website has not been published yet.' });
      }
      const paused = !row.is_flagship && ['SUSPENDED', 'EXPIRED'].includes(String(row.subscription_status || '').toUpperCase());
      if (row.maintenance_mode || paused) {
        return res.status(503).json({
          maintenance: true,
          businessName: row.business_name,
          logoUrl: row.logo_url || '',
          primaryColor: row.primary_color || '#0f172a',
          secondaryColor: row.secondary_color || '#f59e0b',
          message: paused
            ? 'This website is temporarily paused. Please check back later.'
            : row.maintenance_message || 'We are currently updating our website. Please check back shortly.',
        });
      }
      const formatted = formatWebsiteRow(row);
      return res.json({ website: formatted });
    } catch (err: any) {
      console.error('[PUBLIC_SITE_ERR]', err);
      return res.status(500).json({ error: 'Failed to load website.' });
    }
  });

  app.post('/api/public/site/:slug/enquiry', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const slug = slugify(String(req.params.slug || ''));
    if (!checkPublicRateLimit(`enq:${slug}:${ip}`, 10, 10 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many enquiries sent. Please try again shortly.' });
    }
    const b = req.body || {};
    if (b.website_hp || b.honeypot) {
      return res.json({ success: true, message: 'Thank you for your message.' });
    }

    const senderName = sanitizeText(b.name || b.senderName, 140);
    const senderEmail = sanitizeText(b.email || b.senderEmail, 200).toLowerCase();
    const senderPhone = sanitizeText(b.phone || b.senderPhone, 60);
    const subject = sanitizeText(b.subject || 'Website Contact Enquiry', 180);
    const message = sanitizeText(b.message, 4000);
    if (!senderName || !senderEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail) || !message) {
      return res.status(400).json({ error: 'Name, valid email address, and message are required.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const siteRes = await activePool.query(
        `SELECT tenant_id, business_name, contact_email, contact_phone, primary_color, secondary_color, address
         FROM tenant_websites WHERE LOWER(slug) = $1 AND published = TRUE LIMIT 1`,
        [slug]
      );
      const site = siteRes.rows[0];
      if (!site) return res.status(404).json({ error: 'Published website not found.' });

      const dedupeHash = hashTokenSha256(`${site.tenant_id}:${senderEmail}:${message.slice(0, 200)}`);
      const dupCheck = await activePool.query(
        `SELECT id FROM tenant_enquiries WHERE tenant_id = $1 AND dedupe_hash = $2 AND created_at > NOW() - INTERVAL '1 hour' LIMIT 1`,
        [site.tenant_id, dedupeHash]
      );
      if (dupCheck.rows[0]) {
        return res.json({ success: true, duplicate: true, message: 'Your enquiry has already been received.' });
      }

      const ins = await activePool.query(
        `INSERT INTO tenant_enquiries (tenant_id, source, sender_name, sender_email, sender_phone, subject, message, dedupe_hash, ip_address, smtp_notified)
         VALUES ($1,'WEBSITE_CONTACT',$2,$3,$4,$5,$6,$7,$8,TRUE)
         RETURNING id, created_at`,
        [site.tenant_id, senderName, senderEmail, senderPhone, subject, message, dedupeHash, ip]
      );

      const brand = {
        businessName: String(site.business_name),
        primaryColor: String(site.primary_color || '#0f172a'),
        secondaryColor: String(site.secondary_color || '#f59e0b'),
        contactEmail: String(site.contact_email || ''),
        contactPhone: String(site.contact_phone || ''),
        address: String(site.address || ''),
      };

      // Submitter confirmation email (tenant-branded, zero MADECC branding)
      sendLoggedEmail({
        tenantId: site.tenant_id,
        category: 'WEBSITE_ENQUIRY_CONFIRMATION',
        to: senderEmail,
        subject: `[${brand.businessName}] We received your message`,
        text: `Thank you ${senderName}, ${brand.businessName} received your message: "${subject}".`,
        replyTo: brand.contactEmail || undefined,
        html: buildTenantBrandedEmailHtml({
          brand,
          title: 'Thank You for Reaching Out',
          recipientName: senderName,
          leadParagraph: `We have received your message regarding "${subject}" and a representative from ${brand.businessName} will respond shortly.`,
          sectionsHtml: `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;font-size:13px;color:#334155;">${message.replace(/[<>]/g, '')}</div>`,
        }),
      }).catch(() => {});

      // Tenant owner notification
      if (brand.contactEmail) {
        sendLoggedEmail({
          tenantId: site.tenant_id,
          category: 'WEBSITE_ENQUIRY_TENANT_ALERT',
          to: brand.contactEmail,
          subject: `[New Enquiry] ${subject} — ${senderName}`,
          text: `From: ${senderName} (${senderEmail}, ${senderPhone || 'no phone'})\n\n${message}`,
          replyTo: senderEmail,
          html: buildTenantBrandedEmailHtml({
            brand,
            title: 'New Website Enquiry',
            badge: 'LEAD NOTIFICATION',
            leadParagraph: `${senderName} (${senderEmail}${senderPhone ? ` • ${senderPhone}` : ''}) sent an enquiry through your public website.`,
            sectionsHtml: `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;font-size:13px;color:#0f172a;"><strong>Subject:</strong> ${subject.replace(/[<>]/g, '')}<br/><br/>${message.replace(/[<>]/g, '')}</div>`,
          }),
        }).catch(() => {});
      }

      return res.status(201).json({ success: true, enquiryId: ins.rows[0].id, message: 'Thank you! Your message has been sent.' });
    } catch (err: any) {
      console.error('[PUBLIC_ENQUIRY_ERR]', err);
      return res.status(500).json({ error: 'Unable to submit enquiry right now.' });
    }
  });

  // =========================================================================
  // 4. SUPER ADMIN SAAS GOVERNANCE ROUTES (/api/saas/admin/*)
  // =========================================================================
  app.get('/api/saas/admin/lifecycle-policy', requireSuperAdminUser, async (_req: Request, res: Response) => {
    const policy = await getLifecyclePolicy();
    return res.json({ policy });
  });

  app.put('/api/saas/admin/lifecycle-policy', requireSuperAdminUser, async (req: AuthedPortalRequest, res: Response) => {
    try {
      const policy = await saveLifecyclePolicy(req.body || {}, req.enterpriseUser!.email);
      return res.json({ success: true, policy });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Failed to save lifecycle policy.' });
    }
  });

  // Accepts Super Admin session OR Authorization: Bearer $CRON_SECRET for Vercel Cron
  app.post('/api/saas/admin/lifecycle/run-sweep', async (req: AuthedPortalRequest, res: Response) => {
    const cronSecret = process.env.CRON_SECRET || '';
    const authHdr = String(req.headers.authorization || '');
    const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
    const cronOk = cronSecret.length >= 16 && bearer.length > 0 && constantTimeStringMatch(bearer, cronSecret);

    if (!cronOk) {
      const user = await resolveAuthenticatedEnterpriseUser(req);
      if (!user || !user.access.isSuperAdmin) {
        return res.status(401).json({ error: 'Super Admin session or valid cron bearer token required.' });
      }
    }
    try {
      const result = await runLifecycleSweep();
      return res.json({ success: true, result });
    } catch (err: any) {
      console.error('[LIFECYCLE_SWEEP_ERR]', err);
      return res.status(500).json({ error: 'Lifecycle sweep failed.' });
    }
  });

  app.get('/api/saas/admin/email-logs', requireSuperAdminUser, async (req: Request, res: Response) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const statusFilter = sanitizeText(req.query.status, 30).toUpperCase();
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 100)));
    const rows = statusFilter
      ? await activePool.query(
          `SELECT id, tenant_id, category, recipient, subject, status, provider_source, message_id, attempts, error_message, last_attempt_at, created_at
           FROM email_delivery_logs WHERE status = $1 ORDER BY created_at DESC LIMIT $2`,
          [statusFilter, limit]
        )
      : await activePool.query(
          `SELECT id, tenant_id, category, recipient, subject, status, provider_source, message_id, attempts, error_message, last_attempt_at, created_at
           FROM email_delivery_logs ORDER BY created_at DESC LIMIT $1`,
          [limit]
        );
    return res.json({ logs: rows.rows });
  });

  app.post('/api/saas/admin/email-logs/retry', requireSuperAdminUser, async (_req: Request, res: Response) => {
    const result = await retryQueuedEmails(25);
    return res.json({ success: true, result });
  });

  app.get('/api/saas/admin/support-tickets', requireSuperAdminUser, async (_req: Request, res: Response) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT st.*, t.name AS tenant_name, t.slug AS tenant_slug
       FROM tenant_support_tickets st
       LEFT JOIN tenants t ON t.id = st.tenant_id
       ORDER BY st.created_at DESC LIMIT 200`
    );
    return res.json({ tickets: rows.rows });
  });

  app.post('/api/saas/admin/support-tickets/:id/reply', requireSuperAdminUser, async (req: AuthedPortalRequest, res: Response) => {
    const reply = sanitizeText(req.body?.reply, 4000);
    const nextStatus = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(String(req.body?.status || '').toUpperCase())
      ? String(req.body.status).toUpperCase()
      : 'RESOLVED';
    if (!reply) return res.status(400).json({ error: 'Reply text is required.' });
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const upd = await activePool.query(
      `UPDATE tenant_support_tickets
       SET admin_reply = $1, status = $2, replied_by = $3, replied_at = NOW(), updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [reply, nextStatus, req.enterpriseUser!.email, Number(req.params.id)]
    );
    const t = upd.rows[0];
    if (!t) return res.status(404).json({ error: 'Support ticket not found.' });
    await createTenantNotification(t.tenant_id, {
      category: 'SUPPORT',
      severity: 'INFO',
      title: `Support Reply: ${t.ticket_number}`,
      message: reply.slice(0, 220),
      actionUrl: '/tenant-portal?tab=support',
    });
    sendLoggedEmail({
      tenantId: t.tenant_id,
      category: 'SUPPORT_TICKET_REPLY',
      to: t.created_by_email,
      subject: `[Support ${t.ticket_number}] Update on "${t.subject}"`,
      text: reply,
      html: buildTenantBrandedEmailHtml({
        brand: { businessName: 'Platform Support Desk', contactEmail: await getAdminAlertEmail() },
        title: `Update on Ticket ${t.ticket_number}`,
        badge: nextStatus,
        leadParagraph: `Status: ${nextStatus}`,
        sectionsHtml: `<p style="font-size:14px;color:#334155;white-space:pre-line;">${reply.replace(/[<>]/g, '')}</p>`,
      }),
    }).catch(() => {});
    return res.json({ success: true, ticket: t });
  });

  app.get('/api/saas/admin/tenants/:id/quotas', requireSuperAdminUser, async (req: Request, res: Response) => {
    const snap = await getTenantEntitlementsAndUsage(Number(req.params.id));
    if (!snap) return res.status(404).json({ error: 'Tenant not found.' });
    return res.json({ snapshot: snap });
  });

  app.post('/api/saas/admin/tenants/:id/override', requireSuperAdminUser, async (req: AuthedPortalRequest, res: Response) => {
    const tenantId = Number(req.params.id);
    const action = String(req.body?.action || '').toUpperCase();
    const reason = sanitizeText(req.body?.reason, 300);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables().catch(() => {});

    const client = await activePool.connect();
    try {
      await client.query('BEGIN');
      if (action === 'SUSPEND' || action === 'READ_ONLY') {
        const nextStatus = action === 'READ_ONLY' ? 'READ_ONLY' : 'SUSPENDED';
        await client.query(
          `UPDATE tenants SET status = CASE WHEN $1='SUSPENDED' THEN 'SUSPENDED' ELSE status END,
                              subscription_status = $1, is_read_only = TRUE,
                              suspended_reason = $2, suspended_at = NOW(), updated_at = NOW()
           WHERE id = $3`,
          [nextStatus, reason || `Admin override: ${nextStatus}`, tenantId]
        );
        await client.query(`UPDATE api_keys SET status = 'SUSPENDED', updated_at = NOW() WHERE tenant_id = $1 AND status = 'ACTIVE'`, [tenantId]).catch(() => {});
      } else if (action === 'REACTIVATE') {
        await client.query(
          `UPDATE tenants SET status = 'ACTIVE', subscription_status = 'ACTIVE', is_read_only = FALSE,
                              suspended_reason = NULL, suspended_at = NULL, updated_at = NOW()
           WHERE id = $1`,
          [tenantId]
        );
        await client.query(`UPDATE api_keys SET status = 'ACTIVE', updated_at = NOW() WHERE tenant_id = $1 AND status = 'SUSPENDED'`, [tenantId]).catch(() => {});
      } else if (action === 'EXTEND_EXPIRY') {
        const days = Math.max(1, Math.min(730, Number(req.body?.days || 30)));
        await client.query(
          `UPDATE tenants SET
             subscription_expires_at = GREATEST(COALESCE(subscription_expires_at, NOW()), NOW()) + ($1 || ' days')::interval,
             grace_ends_at = GREATEST(COALESCE(subscription_expires_at, NOW()), NOW()) + (($1 + 7) || ' days')::interval,
             subscription_status = 'ACTIVE', status = 'ACTIVE', is_read_only = FALSE, updated_at = NOW()
           WHERE id = $2`,
          [days, tenantId]
        );
      } else if (action === 'ASSIGN_PLAN') {
        const planCode = sanitizeText(req.body?.planCode, 40).toUpperCase();
        await client.query(`UPDATE tenants SET plan_code = $1, updated_at = NOW() WHERE id = $2`, [planCode, tenantId]);
      } else if (action === 'ADJUST_CREDITS') {
        const credits = Math.max(-100000, Math.min(1000000, Number(req.body?.credits || 0)));
        await client.query(`UPDATE tenants SET ai_credits_balance = GREATEST(0, ai_credits_balance + $1), updated_at = NOW() WHERE id = $2`, [credits, tenantId]);
      } else {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Unsupported override action.' });
      }

      await client.query(
        `INSERT INTO platform_audit_logs (tenant_id, user_id, user_email, action, resource_type, resource_id, metadata)
         VALUES ($1,$2,$3,$4,'SAAS_TENANT',$5,$6::jsonb)`,
        [tenantId, req.enterpriseUser!.uid, req.enterpriseUser!.email, `TENANT_OVERRIDE_${action}`, String(tenantId), JSON.stringify({ reason, body: req.body })]
      );
      await client.query('COMMIT');
      const snapshot = await getTenantEntitlementsAndUsage(tenantId);
      return res.json({ success: true, snapshot });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[TENANT_OVERRIDE_ERR]', err);
      return res.status(500).json({ error: 'Failed to apply tenant override.' });
    } finally {
      client.release();
    }
  });

  app.get('/api/saas/admin/invoices', requireSuperAdminUser, async (_req: Request, res: Response) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const rows = await activePool.query(
      `SELECT inv.*, t.name AS tenant_name, t.slug AS tenant_slug, t.email AS tenant_email
       FROM tenant_invoices inv
       LEFT JOIN tenants t ON t.id = inv.tenant_id
       ORDER BY inv.created_at DESC LIMIT 200`
    );
    return res.json({ invoices: rows.rows });
  });

  app.post('/api/saas/admin/subscriptions/:id/verify', requireSuperAdminUser, async (req: AuthedPortalRequest, res: Response) => {
    const subId = Number(req.params.id);
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const client = await activePool.connect();
    try {
      await client.query('BEGIN');
      const subRes = await client.query(`SELECT * FROM subscriptions WHERE id = $1 FOR UPDATE`, [subId]);
      const sub = subRes.rows[0];
      if (!sub) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Subscription not found.' });
      }
      const { tenant, newExpiresAt } = await restoreTenantAfterVerifiedPayment(client, {
        tenantId: Number(sub.tenant_id),
        planCode: String(sub.plan_code),
        billingCycle: String(sub.billing_cycle || 'MONTHLY'),
        confirmedBy: req.enterpriseUser!.email,
        subscriptionId: subId,
        amount: Number(sub.amount || 0),
        currency: String(sub.currency || 'XAF'),
        paymentReference: sub.payment_reference || null,
      });
      await client.query(
        `INSERT INTO platform_audit_logs (tenant_id, user_id, user_email, action, resource_type, resource_id, metadata)
         VALUES ($1,$2,$3,'SUBSCRIPTION_VERIFIED_RESTORED','SAAS_SUBSCRIPTION',$4,$5::jsonb)`,
        [sub.tenant_id, req.enterpriseUser!.uid, req.enterpriseUser!.email, String(subId), JSON.stringify({ planCode: sub.plan_code, newExpiresAt })]
      );
      await client.query('COMMIT');

      if (tenant.email) {
        sendLoggedEmail({
          tenantId: tenant.id,
          category: 'SUBSCRIPTION_RECEIPT',
          to: tenant.email,
          subject: `[${tenant.name}] Payment Verified — Subscription Active Until ${newExpiresAt.toISOString().slice(0, 10)}`,
          text: `Your ${sub.plan_code} (${sub.billing_cycle}) payment of ${sub.amount} ${sub.currency} has been verified.`,
          html: buildTenantBrandedEmailHtml({
            brand: { businessName: tenant.name, contactEmail: tenant.email },
            title: 'Official Payment Receipt & Activation',
            badge: 'VERIFIED & ACTIVE',
            leadParagraph: `Your payment has been confirmed by ${req.enterpriseUser!.email}. All eligible workspace modules and API credentials are now active.`,
            sectionsHtml: `<p style="font-size:13px;color:#334155;"><strong>Plan:</strong> ${sub.plan_code} (${sub.billing_cycle})<br/><strong>Amount:</strong> ${Number(sub.amount).toLocaleString()} ${sub.currency}<br/><strong>Active Until:</strong> ${newExpiresAt.toISOString().slice(0, 10)}</p>`,
          }),
        }).catch(() => {});
      }
      return res.json({ success: true, tenant, newExpiresAt: newExpiresAt.toISOString() });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[ADMIN_SUB_VERIFY_ERR]', err);
      return res.status(500).json({ error: 'Failed to verify subscription.' });
    } finally {
      client.release();
    }
  });

  app.get('/api/saas/admin/api-subscriptions', requireSuperAdminUser, async (_req: Request, res: Response) => {
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables().catch(() => {});
    const [ents, keys] = await Promise.all([
      activePool.query(
        `SELECT ae.*, t.name AS tenant_name, t.slug AS tenant_slug
         FROM api_entitlements ae
         LEFT JOIN tenants t ON t.id = ae.tenant_id
         ORDER BY ae.created_at DESC LIMIT 150`
      ),
      activePool.query(
        `SELECT ak.id, ak.tenant_id, ak.customer_email, ak.name, ak.key_id, ak.secret_prefix, ak.environment,
                ak.rate_limit_per_minute, ak.monthly_quota, ak.status, ak.last_used_at, ak.expires_at,
                t.name AS tenant_name
         FROM api_keys ak
         LEFT JOIN tenants t ON t.id = ak.tenant_id
         ORDER BY ak.created_at DESC LIMIT 150`
      ),
    ]);
    return res.json({ entitlements: ents.rows, keys: keys.rows });
  });

  app.post('/api/saas/admin/api-subscriptions/:id/action', requireSuperAdminUser, async (req: AuthedPortalRequest, res: Response) => {
    const id = Number(req.params.id);
    const targetType = String(req.body?.targetType || 'KEY').toUpperCase();
    const action = String(req.body?.action || '').toUpperCase();
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables();

    const table = targetType === 'ENTITLEMENT' ? 'api_entitlements' : 'api_keys';
    if (action === 'SUSPEND' || action === 'REVOKE' || action === 'REACTIVATE') {
      const nextStatus = action === 'REACTIVATE' ? 'ACTIVE' : action === 'REVOKE' ? 'REVOKED' : 'SUSPENDED';
      await activePool.query(`UPDATE ${table} SET status = $1, updated_at = NOW() WHERE id = $2`, [nextStatus, id]);
    } else if (action === 'RENEW') {
      const days = Math.max(1, Math.min(730, Number(req.body?.days || 30)));
      await activePool.query(
        `UPDATE ${table}
         SET status = 'ACTIVE', expires_at = GREATEST(COALESCE(expires_at, NOW()), NOW()) + ($1 || ' days')::interval, updated_at = NOW()
         WHERE id = $2`,
        [days, id]
      );
    } else if (action === 'MODIFY') {
      const rateLimit = Math.max(1, Math.min(10000, Number(req.body?.rateLimitPerMinute || 60)));
      const monthlyQuota = Number(req.body?.monthlyQuota ?? 10000);
      await activePool.query(
        `UPDATE ${table} SET rate_limit_per_minute = $1, monthly_quota = $2, updated_at = NOW() WHERE id = $3`,
        [rateLimit, monthlyQuota, id]
      );
    } else {
      return res.status(400).json({ error: 'Invalid API subscription action.' });
    }
    return res.json({ success: true });
  });

  // =========================================================================
  // 5. VERIFIED PAYMENT WEBHOOK (FAILS CLOSED IF SECRET UNSET OR INVALID SIG)
  // =========================================================================
  app.post('/api/webhooks/saas-payments/:provider', async (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    const secretMap: Record<string, string | undefined> = {
      flutterwave: process.env.FLUTTERWAVE_WEBHOOK_SECRET,
      mtn_momo: process.env.MTN_MOMO_WEBHOOK_SECRET,
      orange_money: process.env.ORANGE_MONEY_WEBHOOK_SECRET,
      stripe: process.env.STRIPE_WEBHOOK_SECRET,
    };
    if (!(provider in secretMap)) {
      return res.status(404).json({ error: 'Unsupported payment webhook provider.' });
    }
    const secret = secretMap[provider];
    if (!secret || secret.length < 16) {
      return res.status(503).json({
        error: `Webhook secret for ${provider} is not configured. Failing closed to protect subscriptions.`,
      });
    }

    const rawBody = JSON.stringify(req.body || {});
    let verified = false;
    if (provider === 'flutterwave') {
      const hdr = String(req.headers['verif-hash'] || '');
      verified = hdr.length > 0 && constantTimeStringMatch(hdr, secret);
    } else {
      const sig = String(
        req.headers['x-webhook-signature'] ||
        req.headers['x-momo-signature'] ||
        req.headers['stripe-signature'] ||
        ''
      ).replace(/^sha256=/i, '');
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      verified = sig.length > 0 && constantTimeStringMatch(sig, expected);
    }

    if (!verified) {
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }

    const body = req.body || {};
    const status = String(body.status || body.data?.status || '').toUpperCase();
    const reference = sanitizeText(body.reference || body.tx_ref || body.data?.tx_ref || body.invoiceNumber, 120);
    if (!['SUCCESSFUL', 'SUCCESS', 'PAID', 'COMPLETED'].includes(status) || !reference) {
      return res.status(200).json({ received: true, activated: false, reason: 'Non-completed event ignored.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    const client = await activePool.connect();
    try {
      await client.query('BEGIN');
      const invRes = await client.query(
        `SELECT * FROM tenant_invoices WHERE (invoice_number = $1 OR payment_reference = $1) AND status = 'PENDING' FOR UPDATE`,
        [reference]
      );
      const inv = invRes.rows[0];
      if (!inv) {
        await client.query('ROLLBACK');
        return res.status(200).json({ received: true, activated: false, reason: 'No matching pending invoice.' });
      }
      const { tenant, newExpiresAt } = await restoreTenantAfterVerifiedPayment(client, {
        tenantId: Number(inv.tenant_id),
        planCode: String(inv.plan_code),
        billingCycle: String(inv.billing_cycle || 'MONTHLY'),
        confirmedBy: `webhook:${provider}`,
        subscriptionId: inv.subscription_id ? Number(inv.subscription_id) : null,
        invoiceId: Number(inv.id),
        amount: Number(inv.amount),
        currency: String(inv.currency),
        paymentReference: reference,
      });
      await client.query('COMMIT');

      if (tenant.email) {
        sendLoggedEmail({
          tenantId: tenant.id,
          category: 'WEBHOOK_PAYMENT_RECEIPT',
          to: tenant.email,
          subject: `[${tenant.name}] Payment Confirmed (${inv.invoice_number})`,
          text: `Verified via ${provider}. Your subscription is active until ${newExpiresAt.toISOString().slice(0, 10)}.`,
          html: buildTenantBrandedEmailHtml({
            brand: { businessName: tenant.name, contactEmail: tenant.email },
            title: 'Payment Verified & Subscription Active',
            badge: `INVOICE ${inv.invoice_number}`,
            leadParagraph: `Your payment via ${provider.replace(/_/g, ' ')} has been verified automatically.`,
            sectionsHtml: `<p style="font-size:13px;color:#334155;"><strong>Plan:</strong> ${inv.plan_code}<br/><strong>Amount:</strong> ${Number(inv.amount).toLocaleString()} ${inv.currency}<br/><strong>Active Until:</strong> ${newExpiresAt.toISOString().slice(0, 10)}</p>`,
          }),
        }).catch(() => {});
      }
      return res.json({ received: true, activated: true, newExpiresAt: newExpiresAt.toISOString() });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[WEBHOOK_SAAS_PAYMENT_ERR]', err);
      return res.status(500).json({ error: 'Webhook processing failed.' });
    } finally {
      client.release();
    }
  });
}

import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import { db, pool, getOrInitPool } from '../../db/index.ts';
import {
  apiProducts,
  apiPlans,
  apiCustomers,
  apiAccessRequests,
  apiPaymentTransactions,
  apiEntitlements,
  apiKeys,
  apiRequestsLog,
  apiPlatformAuditLogs,
  costLibraryItems,
  siteSettings
} from '../../db/schema.ts';
import { eq, desc, and, or, gt, sql } from 'drizzle-orm';
import { requireAuth, requireAdmin, isAuthorizedAdminEmail } from '../../middleware/auth.ts';
import { validateDatabaseSession } from '../../lib/sessionService.ts';
import { sendNotificationEmail, sendEmail } from '../../lib/email.ts';
import { getSiteSettings } from '../../db/ensureSiteSettings.ts';
import { ensureApiPlatformTables } from '../../db/ensureApiPlatformTables.ts';
import { escapeHtml, hasActiveDatabase } from '../publishingContract.ts';
import { getTenantEntitlementsAndUsage } from '../saas/subscriptionEnforcement.ts';

const router = express.Router();

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function validateWebhookUrl(rawUrl: string): Promise<{ ok: boolean; normalized?: string; error?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'Please provide a valid URL (for example https://example.com/webhooks/madecc).' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Webhook URLs must use HTTPS for security.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { ok: false, error: 'Local or internal hostnames are not allowed for webhooks.' };
  }
  if (net.isIP(hostname) && isPrivateOrBlockedIp(hostname)) {
    return { ok: false, error: 'Private or loopback IP addresses are not allowed for webhooks.' };
  }
  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (!addresses.length || addresses.some(a => isPrivateOrBlockedIp(a.address))) {
      return { ok: false, error: 'Webhook host resolves to a restricted or private network address.' };
    }
  } catch {
    return { ok: false, error: 'Webhook hostname could not be resolved via DNS.' };
  }
  return { ok: true, normalized: parsed.toString() };
}

function parseFinitePositive(val: any, field: string, min: number, max: number): { ok: boolean; value: number; error: string } {
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, value: 0, error: `Invalid ${field}: must be a number between ${min} and ${max}.` };
  }
  return { ok: true, value: num, error: '' };
}

interface DeveloperIdentity {
  email: string;
  isAdmin: boolean;
  via: 'api_key' | 'session';
  keyRecord?: any;
  customerId?: number | null;
}

async function resolveDeveloperIdentity(req: Request): Promise<DeveloperIdentity | null> {
  // 1. Check active API key header (X-API-Key or Bearer sec_live_...)
  const rawApiKey = String(
    req.headers['x-api-key'] ||
    (String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').startsWith('sec_')
      ? String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '')
      : '')
  ).trim();

  if (rawApiKey) {
    if (!hasActiveDatabase()) return null;
    await ensureApiPlatformTables();
    const tokenHash = hashSecret(rawApiKey);
    const [keyRecord] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.secretHash, tokenHash), eq(apiKeys.status, 'ACTIVE')))
      .limit(1);
    if (keyRecord && (!keyRecord.expiresAt || new Date(keyRecord.expiresAt) >= new Date())) {
      return {
        email: String(keyRecord.customerEmail || '').toLowerCase().trim(),
        isAdmin: false,
        via: 'api_key',
        keyRecord,
        customerId: keyRecord.customerId ?? null,
      };
    }
    return null;
  }

  // 2. Check signed-in database session (cookie or Authorization Bearer)
  try {
    const authHeader = String(req.headers['authorization'] || '').trim();
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const cookieHeader = String(req.headers['cookie'] || '');
    const cookieMatch = cookieHeader.match(/(?:^|;\s*)(?:madecc_session|madecc_enterprise_session)=([^;]+)/);
    const sessionToken = bearerToken || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : '');
    if (sessionToken) {
      const dbSession = await validateDatabaseSession(sessionToken);
      if (dbSession?.user?.email) {
        const email = String(dbSession.user.email).toLowerCase().trim();
        const isAdmin = dbSession.user.role === 'admin' && (isAuthorizedAdminEmail(email) || String(dbSession.user.adminRole || '').toUpperCase() === 'SUPER_ADMIN');
        return { email, isAdmin, via: 'session' };
      }
      // Also support Neon enterprise session table
      const activePool = pool || getOrInitPool();
      if (activePool) {
        const tokenHash = hashSecret(sessionToken);
        const sRes = await activePool.query(
          `SELECT u.email, u.role, u.admin_role
           FROM user_sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
           LIMIT 1`,
          [tokenHash]
        );
        const row = sRes.rows[0];
        if (row?.email) {
          const email = String(row.email).toLowerCase().trim();
          const isAdmin = row.role === 'admin' && (isAuthorizedAdminEmail(email) || String(row.admin_role || '').toUpperCase() === 'SUPER_ADMIN');
          return { email, isAdmin, via: 'session' };
        }
      }
    }
  } catch {
    // Fall through to unauthenticated
  }
  return null;
}

async function requireDeveloperAccess(req: Request, res: Response, next: NextFunction) {
  const identity = await resolveDeveloperIdentity(req);
  if (!identity) {
    return res.status(401).json({
      error: 'Authentication required. Sign in to your account or provide a valid active API key in X-API-Key.'
    });
  }
  (req as any).devIdentity = identity;
  next();
}

const PLAN_CODE_ALIASES: Record<string, string> = {
  STARTER: 'STARTER_SANDBOX',
  DEVELOPER_FREE: 'STARTER_SANDBOX',
  PRO: 'PROFESSIONAL',
  ENTERPRISE: 'ENTERPRISE_UNLIMITED',
};

// Automatically verify API Platform tables exist on first /api/v1/* request
router.use(async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await ensureApiPlatformTables();
  } catch (err) {
    console.warn('[API_PLATFORM_MIDDLEWARE_ENSURE_WARN]', err);
  }
  next();
});

// =========================================================================
// HELPER: Hash Secrets with SHA-256
// =========================================================================
function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

const apiKeyRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkApiKeyRateLimit(keyId: string, limitPerMin: number): { allowed: boolean; retryAfterSec: number } {
  const safeLimit = Math.max(1, limitPerMin || 60);
  const now = Date.now();
  const bucket = apiKeyRateBuckets.get(keyId);
  if (!bucket || bucket.resetAt <= now) {
    apiKeyRateBuckets.set(keyId, { count: 1, resetAt: now + 60_000 });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= safeLimit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

// =========================================================================
// MIDDLEWARE: Verify Paid Developer API Key & Enforce Confirmed Payment + Quotas
// =========================================================================
export async function authenticateApiKey(req: Request, res: Response, next: NextFunction) {
  const startTime = Date.now();
  const rawHeader = (req.headers['x-api-key'] as string) || (req.headers['authorization']?.replace(/^Bearer\s+/i, ''));
  const token = (rawHeader || '').trim();

  if (!token) {
    return res.status(401).json({
      error: 'Unauthorized: Payment & Paid API Key required. Complete payment checkout first and pass X-API-Key or Authorization Bearer header.',
      documentation: 'https://madeccgroup.online/developers'
    });
  }

  try {
    await ensureApiPlatformTables();
    if (!hasActiveDatabase()) {
      return res.status(503).json({ error: 'Database unavailable to validate API credentials.' });
    }
    const tokenHash = hashSecret(token);
    const [keyRecord] = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.secretHash, tokenHash))
      .limit(1);

    if (!keyRecord) {
      return res.status(401).json({ error: 'Unauthorized: Invalid API key.' });
    }

    if (keyRecord.status !== 'ACTIVE') {
      return res.status(403).json({ error: `Forbidden: API key is ${keyRecord.status.toLowerCase()}. Contact support.` });
    }

    if (keyRecord.expiresAt && new Date(keyRecord.expiresAt) < new Date()) {
      return res.status(403).json({ error: 'Forbidden: API key has expired. Please renew your paid subscription.' });
    }

    // Per-minute sliding-window rate limit check (always enforced)
    const rateRes = checkApiKeyRateLimit(keyRecord.keyId, keyRecord.rateLimitPerMinute || 60);
    if (!rateRes.allowed) {
      res.setHeader('Retry-After', String(rateRes.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded: maximum ${keyRecord.rateLimitPerMinute || 60} requests per minute.`,
        retryAfterSeconds: rateRes.retryAfterSec,
      });
    }

    // If linked to a multi-tenant SaaS workspace, enforce tenant subscription status & monthly quota
    if (keyRecord.tenantId) {
      const snap = await getTenantEntitlementsAndUsage(Number(keyRecord.tenantId));
      if (!snap) {
        return res.status(403).json({ error: 'Forbidden: Associated tenant workspace not found.' });
      }
      if (!snap.isFlagship && snap.isSuspendedOrExpired) {
        return res.status(402).json({
          error: `Payment Required: Tenant subscription is ${snap.subscriptionStatus.replace(/_/g, ' ')}. Renew in Billing to restore API access.`,
        });
      }
      if (!snap.isFlagship && !snap.enabledModules.includes('api')) {
        return res.status(403).json({
          error: `Forbidden: API access is not included in your current ${snap.planName} plan.`,
        });
      }
      if (!snap.isFlagship && snap.quotas.apiRequests.exhausted) {
        return res.status(429).json({
          error: `Monthly API quota depleted (${snap.quotas.apiRequests.used}/${snap.quotas.apiRequests.limit}). Upgrade your subscription to continue.`,
          quota: snap.quotas.apiRequests.limit,
          used: snap.quotas.apiRequests.used,
        });
      }
    }

    // Strict Paid Entitlement Check (skip standalone developer table check only for tenant-linked active keys)
    let entitlement: any = null;
    if (keyRecord.customerId) {
      const [entRow] = await db
        .select()
        .from(apiEntitlements)
        .where(and(eq(apiEntitlements.customerId, keyRecord.customerId), eq(apiEntitlements.status, 'ACTIVE')))
        .limit(1);
      entitlement = entRow || null;

      if (!entitlement) {
        return res.status(402).json({
          error: 'Payment Required: No active paid API entitlement found for this account. Complete subscription payment first.'
        });
      }

      // Strict Paid Transaction Verification (must have confirmed payment > 0)
      const [confirmedPayment] = await db
        .select()
        .from(apiPaymentTransactions)
        .where(
          and(
            eq(apiPaymentTransactions.customerEmail, keyRecord.customerEmail),
            eq(apiPaymentTransactions.status, 'APPROVED'),
            gt(apiPaymentTransactions.amount, 0)
          )
        )
        .limit(1);

      const [confirmedPaidReq] = confirmedPayment
        ? [confirmedPayment]
        : await db
            .select()
            .from(apiAccessRequests)
            .where(
              and(
                eq(apiAccessRequests.customerEmail, keyRecord.customerEmail),
                eq(apiAccessRequests.status, 'APPROVED'),
                gt(apiAccessRequests.amount, 0)
              )
            )
            .limit(1);

      if (!confirmedPayment && !confirmedPaidReq) {
        return res.status(402).json({
          error: 'Payment Required: Unpaid or pending API key cannot access production/sandbox endpoints or SDK downloads until Admin verifies payment.'
        });
      }

      if (!entitlement.isUnlimited && entitlement.monthlyQuota > 0) {
        if (entitlement.quotaUsedThisMonth >= entitlement.monthlyQuota) {
          return res.status(429).json({
            error: 'Rate Limit Exceeded: Monthly request quota depleted. Upgrade your paid plan at https://madeccgroup.online/developers',
            quota: entitlement.monthlyQuota,
            used: entitlement.quotaUsedThisMonth
          });
        }
      }
    } else if (!keyRecord.tenantId) {
      return res.status(402).json({ error: 'Payment Required: API key is not linked to a paid plan or active tenant.' });
    }

    (req as any).apiKeyRecord = keyRecord;
    (req as any).apiEntitlement = entitlement;

    res.on('finish', async () => {
      const latency = Date.now() - startTime;
      const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
      const ipHash = crypto.createHash('md5').update(ip).digest('hex').substring(0, 10);

      try {
        await db.insert(apiRequestsLog).values({
          keyId: keyRecord.keyId,
          tenantId: keyRecord.tenantId ?? null,
          customerEmail: keyRecord.customerEmail,
          endpoint: req.baseUrl + req.path,
          method: req.method,
          statusCode: res.statusCode,
          latencyMs: latency,
          ipHash,
          userAgent: req.headers['user-agent']?.substring(0, 200) || 'unknown',
          requestSize: Number(req.headers['content-length'] || 0),
          responseSize: 0,
        });

        if (entitlement) {
          await db.update(apiEntitlements)
            .set({
              quotaUsedThisMonth: sql`${apiEntitlements.quotaUsedThisMonth} + 1`,
              updatedAt: new Date()
            })
            .where(eq(apiEntitlements.id, entitlement.id));
        }

        await db.update(apiKeys)
          .set({
            lastUsedAt: new Date(),
            lastUsedIp: ipHash
          })
          .where(eq(apiKeys.id, keyRecord.id));
      } catch (logErr) {
        console.error('Error logging API telemetry:', logErr);
      }
    });

    next();
  } catch (err: any) {
    console.error('API key auth error:', err);
    return res.status(500).json({ error: 'Internal server error validating API credentials.' });
  }
}

// GET /api/v1/health — Honest API platform status & real DB reachability check
router.get('/health', async (_req: Request, res: Response) => {
  const start = Date.now();
  let dbConnected = false;
  let productCount = 0;
  let planCount = 0;
  try {
    if (hasActiveDatabase()) {
      const [p] = await db.select({ count: sql<number>`count(*)` }).from(apiProducts).where(eq(apiProducts.enabled, true));
      const [pl] = await db.select({ count: sql<number>`count(*)` }).from(apiPlans).where(eq(apiPlans.active, true));
      dbConnected = true;
      productCount = Number(p?.count || 0);
      planCount = Number(pl?.count || 0);
    }
  } catch {
    dbConnected = false;
  }
  return res.status(dbConnected ? 200 : 503).json({
    ok: dbConnected,
    service: 'MADECC Engineering REST API',
    version: 'v1.0.0',
    database: dbConnected ? 'connected' : 'unavailable',
    activeProducts: productCount,
    activePlans: planCount,
    endpoints: [
      '/api/v1/boq/calculate',
      '/api/v1/budget/calculate',
      '/api/v1/concrete/calculate-mix',
      '/api/v1/reinforcement/calculate',
      '/api/v1/costs/materials',
      '/api/v1/eurocode/bearing-capacity',
      '/api/v1/sdk/openapi.json',
      '/api/v1/developer/usage',
      '/api/v1/developer/webhooks'
    ],
    latencyMs: Date.now() - start,
    timestamp: new Date().toISOString()
  });
});

// =========================================================================
// 1. PUBLIC API CATALOG & PRICING DISCOVERY
// =========================================================================

// GET /api/v1/products — List all API products
router.get('/products', async (req: Request, res: Response) => {
  try {
    if (!hasActiveDatabase()) {
      return res.json({ success: true, count: 0, products: [] });
    }
    await ensureApiPlatformTables();
    const products = await db.select().from(apiProducts).where(eq(apiProducts.enabled, true));
    return res.json({ success: true, count: products.length, products });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch API products' });
  }
});

// GET /api/v1/products/:slug — Get single API product with documentation
router.get('/products/:slug', async (req: Request, res: Response) => {
  try {
    if (!hasActiveDatabase()) {
      return res.status(404).json({ error: 'API product not found' });
    }
    await ensureApiPlatformTables();
    const [product] = await db.select().from(apiProducts).where(eq(apiProducts.slug, req.params.slug)).limit(1);
    if (!product) {
      return res.status(404).json({ error: 'API product not found' });
    }
    return res.json({ success: true, product });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch API product details' });
  }
});

// GET /api/v1/plans — List all paid subscription tiers (no free tier permitted)
router.get('/plans', async (req: Request, res: Response) => {
  try {
    if (!hasActiveDatabase()) {
      return res.json({ success: true, count: 0, plans: [] });
    }
    await ensureApiPlatformTables();
    const rawPlans = await db.select().from(apiPlans).where(eq(apiPlans.active, true)).orderBy(apiPlans.displayOrder);
    const plans = rawPlans.map((p) => (p.price <= 0 ? { ...p, price: 9999, requiresApproval: true } : p));
    return res.json({ success: true, count: plans.length, plans });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch API plans' });
  }
});

// GET /api/v1/company-payment-config — Returns official payment channels
router.get('/company-payment-config', async (req: Request, res: Response) => {
  try {
    const settings = await getSiteSettings();
    return res.json({
      success: true,
      company: settings?.siteName || 'MADECC GROUP',
      developer: settings?.developerName || 'Kasah Rodrick Reboya',
      location: settings?.officeAddressYaounde || 'Yaoundé, Cameroon',
      emails: {
        primary: settings?.email || 'kreboya603@gmail.com',
        secondary: settings?.secondaryEmail || 'kreboya603@gmail.com'
      },
      phones: {
        primary: settings?.phone || '+237 671 063 511',
        secondary: settings?.phoneSecondary || '+237 683 316 486',
        tertiary: settings?.phoneTertiary || '+237 640 194 505'
      },
      whatsapp: {
        primary: settings?.whatsappNumber || '+237 683 316 486',
        secondary: settings?.whatsappSecondary || '+237 671 063 511'
      },
      paymentNumbers: {
        mtnMobileMoney: ['671063511', '683316486', '671289643'],
        orangeMoney: ['689115595', '640194505']
      },
      currency: 'XAF',
      paymentInstructions: settings?.paymentInstructions || 'Send payment to any listed MTN MoMo or Orange Money number and submit your transaction reference ID.'
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch payment config' });
  }
});

// =========================================================================
// 2. DEVELOPER ONBOARDING & PURCHASE CHECKOUT
// =========================================================================

// POST /api/v1/checkout/request-access — Strict Pay-First checkout (always requires payment & admin confirmation)
router.post('/checkout/request-access', async (req: Request, res: Response) => {
  try {
    const {
      developerName,
      companyName,
      contactEmail,
      contactPhone,
      websiteUrl,
      useCaseDescription,
      planCode,
      productSlug,
      paymentMethod,
      transactionReference,
      payerPhone,
      payerName,
      paymentReceiptUrl
    } = req.body;

    if (!developerName || !companyName || !contactEmail || !planCode || !paymentMethod) {
      return res.status(400).json({ error: 'Missing required fields: developerName, companyName, contactEmail, planCode, paymentMethod.' });
    }

    const txRefClean = String(transactionReference || '').trim();
    if ((!txRefClean || txRefClean.length < 4) && !paymentReceiptUrl) {
      return res.status(400).json({
        error: 'Payment transaction reference (min 4 characters) or payment receipt upload is required before access can be requested.'
      });
    }

    if (!hasActiveDatabase()) {
      return res.status(503).json({
        success: false,
        code: 'DATABASE_UNAVAILABLE',
        error: 'Database service is not configured yet. Please configure DATABASE_URL to submit API access requests.'
      });
    }

    // Ensure api_plans & related tables exist before querying (self-heal if missing)
    const rawPlanCode = String(planCode).trim().toUpperCase();
    const mappedPlanCode = PLAN_CODE_ALIASES[rawPlanCode] || rawPlanCode;

    const lookupPlan = async () => {
      const [exact] = await db.select().from(apiPlans).where(eq(apiPlans.code, rawPlanCode)).limit(1);
      if (exact) return exact;
      if (mappedPlanCode !== rawPlanCode) {
        const [aliased] = await db.select().from(apiPlans).where(eq(apiPlans.code, mappedPlanCode)).limit(1);
        if (aliased) return aliased;
      }
      return undefined;
    };

    let plan;
    try {
      await ensureApiPlatformTables();
      plan = await lookupPlan();
    } catch (lookupErr: any) {
      const pgCode = lookupErr?.code || lookupErr?.cause?.code;
      if (pgCode === '42P01') {
        await ensureApiPlatformTables(true);
        plan = await lookupPlan();
      } else {
        throw lookupErr;
      }
    }

    if (!plan) {
      return res.status(400).json({ error: `Invalid plan code: ${planCode}` });
    }
    const effectivePrice = plan.price > 0 ? plan.price : 9999;

    // 1. Find or create Customer profile
    let [customer] = await db.select().from(apiCustomers).where(eq(apiCustomers.contactEmail, contactEmail.toLowerCase().trim())).limit(1);

    if (!customer) {
      const [newCust] = await db.insert(apiCustomers).values({
        userId: (req as any).user?.uid || `cust_${Date.now()}`,
        developerName,
        companyName,
        contactEmail: contactEmail.toLowerCase().trim(),
        contactPhone: contactPhone || '',
        websiteUrl: websiteUrl || '',
        useCaseDescription: useCaseDescription || '',
        country: 'Cameroon',
        status: 'ACTIVE'
      }).returning();
      customer = newCust;
    }

    // 2. Create PENDING Access Request (No auto-approval or free keys ever)
    const requestId = `REQ-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const [accessRequest] = await db.insert(apiAccessRequests).values({
      requestId,
      customerId: customer.id,
      customerEmail: customer.contactEmail,
      customerName: developerName,
      companyName,
      planCode: plan.code,
      productSlug: productSlug || 'all-engineering-apis',
      amount: effectivePrice,
      currency: plan.currency || 'XAF',
      paymentMethod,
      transactionReference: txRefClean || 'RECEIPT_UPLOADED',
      payerPhone: payerPhone || contactPhone || '',
      payerName: payerName || developerName,
      paymentReceiptUrl: paymentReceiptUrl || null,
      status: 'PENDING',
      adminNotes: 'Awaiting manual MTN/Orange MoMo payment verification by Administrator',
      reviewedBy: null,
      reviewedAt: null
    }).returning();

    const generatedKey = null;

    // Record PENDING transaction
    const txnId = `TXN-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    await db.insert(apiPaymentTransactions).values({
      transactionId: txnId,
      accessRequestId: accessRequest.id,
      customerEmail: customer.contactEmail,
      amount: effectivePrice,
      currency: plan.currency || 'XAF',
      paymentMethod,
      transactionRef: txRefClean || 'RECEIPT_UPLOADED',
      payerPhone: payerPhone || contactPhone || '',
      payerName: payerName || developerName,
      receiptUrl: paymentReceiptUrl || null,
      status: 'PENDING'
    });

    // Dispatch SMTP Email Notification to Admin
    const safeDevName = escapeHtml(String(developerName));
    const safeEmail = escapeHtml(String(contactEmail));
    const safePhone = escapeHtml(String(contactPhone || 'Not provided'));
    const safePlanName = escapeHtml(String(plan.name));
    const safePlanCode = escapeHtml(String(plan.code));
    const safePaymentMethod = escapeHtml(String(paymentMethod || 'N/A'));
    const safeTxRef = escapeHtml(String(transactionReference || 'N/A'));

    const adminSubject = `[MADECC API Platform] New Developer Access Request (${requestId}) - ${plan.name}`;
    const adminText = `A new API Platform access request has been submitted:\n\nDeveloper: ${developerName}\nEmail: ${contactEmail}\nPhone: ${contactPhone || 'N/A'}\nPlan: ${plan.name} (${plan.code})\nStatus: ${accessRequest.status}\nPayment Method: ${paymentMethod || 'N/A'}\nTxn Ref: ${transactionReference || 'N/A'}`;
    const adminHtml = `
      <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
        <h2 style="color: #f59e0b; border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-top: 0; font-size: 20px;">New Developer API Access Request</h2>
        <p style="font-size: 14px;"><strong>Request ID:</strong> <span style="font-family: monospace; font-weight: bold; color: #d97706;">${escapeHtml(requestId)}</span></p>
        <p style="font-size: 14px;"><strong>Developer:</strong> ${safeDevName}</p>
        <p style="font-size: 14px;"><strong>Email:</strong> <a href="mailto:${safeEmail}" style="color: #f59e0b;">${safeEmail}</a></p>
        <p style="font-size: 14px;"><strong>Phone:</strong> ${safePhone}</p>
        <p style="font-size: 14px;"><strong>Plan:</strong> ${safePlanName} (${safePlanCode})</p>
        <p style="font-size: 14px;"><strong>Status:</strong> ${escapeHtml(accessRequest.status)}</p>
        <p style="font-size: 14px;"><strong>Payment Method:</strong> ${safePaymentMethod}</p>
        <p style="font-size: 14px;"><strong>Transaction Reference:</strong> ${safeTxRef}</p>
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">MADECC GROUP Developer Services &bull; Cameroon</p>
      </div>
    `;
    sendNotificationEmail(adminSubject, adminText, adminHtml, { replyTo: contactEmail }).catch(err => {
      console.error('Failed to send admin API request notification:', err);
    });

    // Send confirmation to Developer
    if (contactEmail && contactEmail.includes('@')) {
      const devSubject = `MADECC API Access Request Received: ${requestId}`;
      const devText = `Dear ${developerName},\n\nThank you for requesting access to the MADECC Engineering API Platform. Your request reference is ${requestId}.\n\nPlan: ${plan.name}\nStatus: ${accessRequest.status}\n\nOur API governance team is processing your request.\n\nWarm regards,\nMADECC API Engineering Team`;
      const devHtml = `
        <div style="font-family: Arial, sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <h2 style="color: #0f172a; margin-top: 0; font-size: 22px; border-bottom: 2px solid #f59e0b; padding-bottom: 10px;">MADECC API Platform</h2>
          <p style="font-size: 15px;">Dear <strong>${safeDevName}</strong>,</p>
          <p style="font-size: 14px; color: #334155; line-height: 1.6;">Thank you for registering on the MADECC Civil Engineering API Platform. We have safely logged your access application.</p>
          <div style="background-color: #f8fafc; border-left: 4px solid #f59e0b; padding: 15px; margin: 15px 0;">
            <p style="margin: 0 0 6px 0; font-size: 13px;"><strong>Request Reference:</strong> <span style="font-family: monospace; color: #d97706; font-weight: bold;">${escapeHtml(requestId)}</span></p>
            <p style="margin: 0 0 6px 0; font-size: 13px;"><strong>Plan:</strong> ${safePlanName} (${safePlanCode})</p>
            <p style="margin: 0; font-size: 13px;"><strong>Status:</strong> ${escapeHtml(accessRequest.status)}</p>
          </div>
          <p style="font-size: 13px; color: #64748b; line-height: 1.5;">If you selected a paid tier, our billing team will verify your transaction reference and provision production credentials within 24 hours.</p>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
          <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
            MADECC GROUP &bull; Developer Platform &bull; NIU: P030217852934P (Registration pending)<br/>
            Tel: +237 683 316 486
          </p>
        </div>
      `;
      sendEmail(contactEmail, devSubject, devText, devHtml).catch(err => {
        console.error('Failed to send developer confirmation email:', err);
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Payment access request submitted successfully. An administrator will verify your transaction reference before activating your API key.',
      requestId,
      status: accessRequest.status,
      generatedKey,
      contactSupport: {
        whatsapp: '+237 683 316 486',
        email: 'kreboya603@gmail.com'
      }
    });
  } catch (err: any) {
    console.error('Error creating access request:', err);
    return res.status(500).json({ error: err.message || 'Failed to submit access request' });
  }
});

// GET /api/v1/developer/me — Authenticated developer profile, entitlements, keys & requests
router.get('/developer/me', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const requestedEmail = String(req.query.email || dev.email || '').toLowerCase().trim();
    if (!dev.isAdmin && requestedEmail !== dev.email) {
      return res.status(403).json({ error: 'Forbidden: You may only view your own developer account.' });
    }
    const email = dev.isAdmin && requestedEmail ? requestedEmail : dev.email;
    if (!email) {
      return res.status(400).json({ error: 'No developer email associated with this credential.' });
    }

    const [customer] = await db.select().from(apiCustomers).where(eq(apiCustomers.contactEmail, email)).limit(1);
    if (!customer) {
      return res.json({ success: true, customer: null, entitlements: [], keys: [], requests: [], totalRequestsServed: 0 });
    }

    const entitlements = await db.select().from(apiEntitlements).where(eq(apiEntitlements.customerId, customer.id));
    const keys = await db.select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyId: apiKeys.keyId,
      secretPrefix: apiKeys.secretPrefix,
      environment: apiKeys.environment,
      permissions: apiKeys.permissions,
      rateLimitPerMinute: apiKeys.rateLimitPerMinute,
      monthlyQuota: apiKeys.monthlyQuota,
      status: apiKeys.status,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt
    }).from(apiKeys).where(eq(apiKeys.customerId, customer.id)).orderBy(desc(apiKeys.createdAt));

    const requests = await db.select().from(apiAccessRequests)
      .where(eq(apiAccessRequests.customerId, customer.id))
      .orderBy(desc(apiAccessRequests.requestedAt));

    const [usageCount] = await db.select({ count: sql<number>`count(*)` })
      .from(apiRequestsLog)
      .where(eq(apiRequestsLog.customerEmail, customer.contactEmail));

    return res.json({
      success: true,
      customer,
      entitlements,
      keys,
      requests,
      totalRequestsServed: Number(usageCount?.count || 0),
      authenticatedVia: dev.via
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch developer profile' });
  }
});

// GET /api/v1/developer/usage — Real live request logs, status breakdown & latency from Neon PostgreSQL
router.get('/developer/usage', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const targetEmail = dev.isAdmin && req.query.email
      ? String(req.query.email).toLowerCase().trim()
      : dev.email;

    const [customer] = await db.select().from(apiCustomers).where(eq(apiCustomers.contactEmail, targetEmail)).limit(1);
    const entitlements = customer
      ? await db.select().from(apiEntitlements).where(and(eq(apiEntitlements.customerId, customer.id), eq(apiEntitlements.status, 'ACTIVE'))).limit(1)
      : [];
    const entitlement = entitlements[0] || null;

    const activePool = pool || getOrInitPool();
    if (!activePool) {
      return res.status(503).json({ error: 'Database unavailable to fetch usage logs.' });
    }

    const summaryRes = await activePool.query(
      `SELECT
         COUNT(*)::int AS total_requests,
         COUNT(*) FILTER (WHERE status_code >= 200 AND status_code < 300)::int AS success_count,
         COUNT(*) FILTER (WHERE status_code >= 400)::int AS error_count,
         COALESCE(ROUND(AVG(latency_ms))::int, 0) AS avg_latency_ms
       FROM api_requests_log
       WHERE LOWER(customer_email) = $1`,
      [targetEmail]
    );
    const recentRes = await activePool.query(
      `SELECT id, key_id, endpoint, method, status_code, latency_ms, timestamp
       FROM api_requests_log
       WHERE LOWER(customer_email) = $1
       ORDER BY timestamp DESC
       LIMIT 25`,
      [targetEmail]
    );

    const row = summaryRes.rows[0] || {};
    const total = Number(row.total_requests || 0);
    const successCount = Number(row.success_count || 0);
    return res.json({
      success: true,
      email: targetEmail,
      quota: entitlement ? {
        planCode: entitlement.planCode,
        monthlyLimit: entitlement.isUnlimited ? -1 : Number(entitlement.monthlyQuota || 0),
        usedThisMonth: Number(entitlement.quotaUsedThisMonth || 0),
        isUnlimited: Boolean(entitlement.isUnlimited),
      } : null,
      summary: {
        totalRequests: total,
        successCount,
        errorCount: Number(row.error_count || 0),
        successRatePercent: total > 0 ? Number(((successCount / total) * 100).toFixed(1)) : null,
        avgLatencyMs: total > 0 ? Number(row.avg_latency_ms || 0) : null,
      },
      recentRequests: recentRes.rows.map(r => ({
        id: r.id,
        keyId: r.key_id,
        endpoint: r.endpoint,
        method: r.method,
        statusCode: r.status_code,
        latencyMs: r.latency_ms,
        timestamp: r.timestamp,
      }))
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to load usage telemetry' });
  }
});

// POST /api/v1/developer/keys/generate — Authenticated developer creates an API Key
router.post('/developer/keys/generate', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const { keyName, environment } = req.body || {};
    const requestedEmail = String(req.body?.email || dev.email || '').toLowerCase().trim();
    if (!dev.isAdmin && requestedEmail !== dev.email) {
      return res.status(403).json({ error: 'Forbidden: Cannot generate keys for another account.' });
    }
    const cleanName = String(keyName || '').trim().slice(0, 80);
    if (!cleanName) {
      return res.status(400).json({ error: 'Key name is required.' });
    }

    const [customer] = await db.select().from(apiCustomers).where(eq(apiCustomers.contactEmail, requestedEmail)).limit(1);
    if (!customer) {
      return res.status(404).json({ error: 'Developer profile not found.' });
    }

    const [entitlement] = await db.select().from(apiEntitlements)
      .where(and(eq(apiEntitlements.customerId, customer.id), eq(apiEntitlements.status, 'ACTIVE')))
      .limit(1);
    if (!entitlement) {
      return res.status(402).json({ error: 'Payment Required: No active paid subscription found.' });
    }

    const [confirmedPayment] = await db
      .select()
      .from(apiPaymentTransactions)
      .where(
        and(
          eq(apiPaymentTransactions.customerEmail, customer.contactEmail),
          eq(apiPaymentTransactions.status, 'APPROVED'),
          gt(apiPaymentTransactions.amount, 0)
        )
      )
      .limit(1);
    if (!confirmedPayment) {
      return res.status(402).json({ error: 'Payment Required: Subscription payment has not yet been verified by an administrator.' });
    }

    // Enforce plan maxApiKeys cap
    const [planRow] = await db.select().from(apiPlans).where(eq(apiPlans.code, entitlement.planCode)).limit(1);
    const activeKeys = await db.select({ id: apiKeys.id }).from(apiKeys)
      .where(and(eq(apiKeys.customerId, customer.id), eq(apiKeys.status, 'ACTIVE')));
    const maxKeys = Number(planRow?.maxApiKeys || 5);
    if (maxKeys > 0 && activeKeys.length >= maxKeys) {
      return res.status(400).json({ error: `Key limit reached (${activeKeys.length}/${maxKeys}). Revoke an unused key first.` });
    }

    const keyId = `mk_live_${crypto.randomBytes(16).toString('hex')}`;
    const secret = `sec_live_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = hashSecret(secret);
    const secretPrefix = secret.substring(0, 14) + '...';

    const [newKey] = await db.insert(apiKeys).values({
      customerId: customer.id,
      customerEmail: customer.contactEmail,
      name: cleanName,
      keyId,
      secretHash,
      secretPrefix,
      environment: environment === 'sandbox' ? 'sandbox' : 'production',
      permissions: entitlement.permissions,
      rateLimitPerMinute: entitlement.rateLimitPerMinute,
      monthlyQuota: entitlement.monthlyQuota,
      status: 'ACTIVE'
    }).returning();

    return res.status(201).json({
      success: true,
      message: 'API Key generated. Copy your secret key now; it will not be displayed again.',
      key: {
        id: newKey.id,
        keyId: newKey.keyId,
        secret,
        secretPrefix: newKey.secretPrefix,
        name: newKey.name,
        environment: newKey.environment,
        status: newKey.status,
        createdAt: newKey.createdAt
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to generate API Key' });
  }
});

// POST /api/v1/developer/keys/:id/rotate — Atomically revoke old key and issue a fresh SHA-256 secret
router.post('/developer/keys/:id/rotate', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const keyDbId = Number(req.params.id);
    if (!Number.isInteger(keyDbId) || keyDbId <= 0) {
      return res.status(400).json({ error: 'Invalid key ID.' });
    }
    const [oldKey] = await db.select().from(apiKeys).where(eq(apiKeys.id, keyDbId)).limit(1);
    if (!oldKey) {
      return res.status(404).json({ error: 'Key not found.' });
    }
    if (!dev.isAdmin && String(oldKey.customerEmail).toLowerCase() !== dev.email) {
      return res.status(403).json({ error: 'Forbidden: You may only rotate your own keys.' });
    }

    const newKeyId = `mk_live_${crypto.randomBytes(16).toString('hex')}`;
    const newSecret = `sec_live_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = hashSecret(newSecret);
    const secretPrefix = newSecret.substring(0, 14) + '...';

    await db.update(apiKeys).set({ status: 'REVOKED', updatedAt: new Date() }).where(eq(apiKeys.id, keyDbId));

    const [created] = await db.insert(apiKeys).values({
      customerId: oldKey.customerId,
      customerEmail: oldKey.customerEmail,
      tenantId: oldKey.tenantId ?? null,
      name: `${oldKey.name} (Rotated)`,
      keyId: newKeyId,
      secretHash,
      secretPrefix,
      environment: oldKey.environment,
      permissions: oldKey.permissions,
      rateLimitPerMinute: oldKey.rateLimitPerMinute,
      monthlyQuota: oldKey.monthlyQuota,
      status: 'ACTIVE'
    }).returning();

    return res.status(201).json({
      success: true,
      message: 'Old key revoked and new key created. Copy the new secret now; it will not be shown again.',
      revokedKeyId: oldKey.id,
      key: {
        id: created.id,
        keyId: created.keyId,
        secret: newSecret,
        secretPrefix: created.secretPrefix,
        name: created.name,
        environment: created.environment,
        status: created.status,
        createdAt: created.createdAt
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to rotate key' });
  }
});

// POST /api/v1/developer/keys/:id/revoke — Authenticated developer revokes their own key
router.post('/developer/keys/:id/revoke', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const keyDbId = Number(req.params.id);
    if (!Number.isInteger(keyDbId) || keyDbId <= 0) {
      return res.status(400).json({ error: 'Invalid key ID.' });
    }

    const [keyRecord] = await db.select().from(apiKeys).where(eq(apiKeys.id, keyDbId)).limit(1);
    if (!keyRecord) {
      return res.status(404).json({ error: 'Key not found.' });
    }
    if (!dev.isAdmin && String(keyRecord.customerEmail).toLowerCase() !== dev.email) {
      return res.status(403).json({ error: 'Forbidden: Unauthorized to revoke this key.' });
    }

    await db.update(apiKeys)
      .set({ status: 'REVOKED', updatedAt: new Date() })
      .where(eq(apiKeys.id, keyDbId));

    return res.json({ success: true, message: 'API Key revoked.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to revoke key' });
  }
});

// GET /api/v1/developer/webhooks — List registered webhooks & recent delivery logs
router.get('/developer/webhooks', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables();

    const targetEmail = dev.isAdmin && req.query.email
      ? String(req.query.email).toLowerCase().trim()
      : dev.email;

    const whRes = await activePool.query(
      `SELECT id, url, events, signing_secret_prefix, status, last_status_code, last_delivery_at, created_at
       FROM api_webhooks
       WHERE LOWER(customer_email) = $1
       ORDER BY created_at DESC`,
      [targetEmail]
    );
    const delivRes = await activePool.query(
      `SELECT d.id, d.webhook_id, d.event_type, d.status_code, d.response_ms, d.success, d.error_message, d.created_at
       FROM api_webhook_deliveries d
       JOIN api_webhooks w ON w.id = d.webhook_id
       WHERE LOWER(w.customer_email) = $1
       ORDER BY d.created_at DESC
       LIMIT 20`,
      [targetEmail]
    );
    return res.json({ success: true, webhooks: whRes.rows, deliveries: delivRes.rows });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to load webhooks' });
  }
});

// POST /api/v1/developer/webhooks — Register an HTTPS webhook with HMAC-SHA256 signing secret
router.post('/developer/webhooks', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });
    await ensureApiPlatformTables();

    const urlCheck = await validateWebhookUrl(req.body?.url);
    if (!urlCheck.ok || !urlCheck.normalized) {
      return res.status(400).json({ error: urlCheck.error });
    }

    const allowedEvents = ['usage.quota_warning', 'key.rotated', 'key.revoked', 'webhook.test'];
    const rawEvents = Array.isArray(req.body?.events) ? req.body.events : ['usage.quota_warning', 'key.rotated'];
    const cleanEvents = rawEvents.map((e: any) => String(e)).filter((e: string) => allowedEvents.includes(e));
    if (!cleanEvents.length) cleanEvents.push('webhook.test');

    const countRes = await activePool.query(
      `SELECT COUNT(*)::int AS cnt FROM api_webhooks WHERE LOWER(customer_email) = $1`,
      [dev.email]
    );
    if (Number(countRes.rows[0]?.cnt || 0) >= 10) {
      return res.status(400).json({ error: 'Webhook limit reached (max 10 per account).' });
    }

    const signingSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = hashSecret(signingSecret);
    const secretPrefix = signingSecret.slice(0, 12) + '...';

    const insertRes = await activePool.query(
      `INSERT INTO api_webhooks (customer_id, customer_email, url, events, signing_secret_hash, signing_secret_prefix, status)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'ACTIVE')
       RETURNING id, url, events, signing_secret_prefix, status, created_at`,
      [dev.customerId ?? null, dev.email, urlCheck.normalized, JSON.stringify(cleanEvents), secretHash, secretPrefix]
    );

    return res.status(201).json({
      success: true,
      message: 'Webhook saved. Copy the signing secret now; it will not be displayed again.',
      webhook: insertRes.rows[0],
      signingSecret
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to register webhook' });
  }
});

// DELETE /api/v1/developer/webhooks/:id — Delete a webhook
router.delete('/developer/webhooks/:id', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const whId = Number(req.params.id);
    if (!Number.isInteger(whId) || whId <= 0) return res.status(400).json({ error: 'Invalid webhook ID.' });
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    const delRes = await activePool.query(
      dev.isAdmin
        ? `DELETE FROM api_webhooks WHERE id = $1 RETURNING id`
        : `DELETE FROM api_webhooks WHERE id = $1 AND LOWER(customer_email) = $2 RETURNING id`,
      dev.isAdmin ? [whId] : [whId, dev.email]
    );
    if (!delRes.rows.length) return res.status(404).json({ error: 'Webhook not found.' });
    return res.json({ success: true, deletedId: whId });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to delete webhook' });
  }
});

// POST /api/v1/developer/webhooks/:id/test — Send a real signed HTTPS test event (SSRF-protected)
router.post('/developer/webhooks/:id/test', requireDeveloperAccess, async (req: Request, res: Response) => {
  try {
    const dev = (req as any).devIdentity as DeveloperIdentity;
    const whId = Number(req.params.id);
    if (!Number.isInteger(whId) || whId <= 0) return res.status(400).json({ error: 'Invalid webhook ID.' });
    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ error: 'Database unavailable.' });

    const whRes = await activePool.query(
      `SELECT id, customer_email, url, signing_secret_hash FROM api_webhooks WHERE id = $1 LIMIT 1`,
      [whId]
    );
    const wh = whRes.rows[0];
    if (!wh) return res.status(404).json({ error: 'Webhook not found.' });
    if (!dev.isAdmin && String(wh.customer_email).toLowerCase() !== dev.email) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const urlCheck = await validateWebhookUrl(wh.url);
    if (!urlCheck.ok || !urlCheck.normalized) {
      return res.status(400).json({ error: urlCheck.error || 'Webhook destination blocked for security.' });
    }

    const payload = JSON.stringify({
      event: 'webhook.test',
      deliveryId: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      source: 'madecc-engineering-api-v1',
      data: { message: 'Signed test event from MADECC Developer API.' }
    });
    const timestampHeader = Math.floor(Date.now() / 1000).toString();
    const signature = crypto
      .createHmac('sha256', String(wh.signing_secret_hash))
      .update(`${timestampHeader}.${payload}`)
      .digest('hex');

    const start = Date.now();
    let statusCode: number | null = null;
    let success = false;
    let errorMessage: string | null = null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(urlCheck.normalized, {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'MADECC-Webhook/1.0',
          'X-MADECC-Event': 'webhook.test',
          'X-MADECC-Timestamp': timestampHeader,
          'X-MADECC-Signature': `sha256=${signature}`,
        },
        body: payload
      });
      statusCode = response.status;
      success = response.ok;
      if (!response.ok) errorMessage = `HTTP ${response.status}`;
    } catch (err: any) {
      errorMessage = err?.name === 'AbortError' ? 'Request timed out after 5 seconds' : (err?.message || 'Delivery failed');
    } finally {
      clearTimeout(timer);
    }
    const responseMs = Date.now() - start;

    await activePool.query(
      `INSERT INTO api_webhook_deliveries (webhook_id, event_type, status_code, response_ms, success, error_message)
       VALUES ($1, 'webhook.test', $2, $3, $4, $5)`,
      [whId, statusCode, responseMs, success, errorMessage]
    );
    await activePool.query(
      `UPDATE api_webhooks SET last_status_code = $1, last_delivery_at = NOW(), updated_at = NOW() WHERE id = $2`,
      [statusCode, whId]
    );

    return res.json({
      success,
      statusCode,
      responseMs,
      errorMessage
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Webhook test delivery failed' });
  }
});

// =========================================================================
// 3. CORE VERSIONED PAID API ENDPOINTS (Secured with authenticateApiKey)
// =========================================================================

// POST /api/v1/boq/calculate — Smart BOQ & Rate Breakdown Engine
router.post('/boq/calculate', authenticateApiKey, async (req: Request, res: Response) => {
  try {
    const {
      projectType = 'Residential Villa (R+1)',
      finishesLevel = 'STANDARD',
      location = 'Yaoundé',
      currency = 'XAF'
    } = req.body || {};

    const areaCheck = parseFinitePositive(req.body?.builtUpArea ?? 250, 'builtUpArea', 10, 500000);
    if (!areaCheck.ok) return res.status(400).json({ error: areaCheck.error });
    const floorsCheck = parseFinitePositive(req.body?.numberOfFloors ?? 2, 'numberOfFloors', 1, 100);
    if (!floorsCheck.ok) return res.status(400).json({ error: floorsCheck.error });
    const builtUpArea = areaCheck.value;
    const numberOfFloors = Math.round(floorsCheck.value);

    // Standard Central African parametric cost rates per m²
    const baseRates: Record<string, number> = {
      ECONOMY: 185000,
      STANDARD: 265000,
      LUXURY: 420000,
      HIGH_TECH: 650000
    };

    const multiplier = baseRates[String(finishesLevel).toUpperCase()] || 265000;
    const baseTotal = builtUpArea * multiplier;

    // Structural trade distribution
    const sections = [
      {
        code: 'SEC-01',
        title: 'Substructure & Earthworks (Foundations, Hardcore, DPC)',
        percent: 18,
        amount: Math.round(baseTotal * 0.18),
        items: [
          { item: '1.01', description: 'Site clearance, leveling, and topsoil excavation', unit: 'm²', qty: builtUpArea * 1.3, rate: 2500, total: Math.round(builtUpArea * 1.3 * 2500) },
          { item: '1.02', description: 'Trench excavation in firm clay/laterite soil (depth 1.2m)', unit: 'm³', qty: builtUpArea * 0.45, rate: 8500, total: Math.round(builtUpArea * 0.45 * 8500) },
          { item: '1.03', description: 'Mass concrete blinding C15/20 under footing (50mm)', unit: 'm³', qty: builtUpArea * 0.05, rate: 75000, total: Math.round(builtUpArea * 0.05 * 75000) },
          { item: '1.04', description: 'Reinforced concrete foundation footings C25/30', unit: 'm³', qty: builtUpArea * 0.12, rate: 165000, total: Math.round(builtUpArea * 0.12 * 165000) }
        ]
      },
      {
        code: 'SEC-02',
        title: 'Superstructure Reinforced Concrete (Columns, Beams, Slabs)',
        percent: 32,
        amount: Math.round(baseTotal * 0.32),
        items: [
          { item: '2.01', description: 'Vibrated reinforced concrete C25/30 for columns & beams', unit: 'm³', qty: builtUpArea * 0.22, rate: 175000, total: Math.round(builtUpArea * 0.22 * 175000) },
          { item: '2.02', description: 'High-yield deformed reinforcement steel bars (FeE500)', unit: 'Ton', qty: Number(((builtUpArea * 0.038)).toFixed(2)), rate: 880000, total: Math.round(builtUpArea * 0.038 * 880000) },
          { item: '2.03', description: 'Formwork & marine plywood falsework to beams/slabs', unit: 'm²', qty: builtUpArea * 1.8, rate: 6500, total: Math.round(builtUpArea * 1.8 * 6500) }
        ]
      },
      {
        code: 'SEC-03',
        title: 'Masonry & Wall Enclosures (15cm/20cm Hollow Concrete Blocks)',
        percent: 15,
        amount: Math.round(baseTotal * 0.15),
        items: [
          { item: '3.01', description: '20x20x40cm hollow concrete blockwork laid in 1:4 cement mortar', unit: 'm²', qty: builtUpArea * 1.6, rate: 9500, total: Math.round(builtUpArea * 1.6 * 9500) },
          { item: '3.02', description: '15x20x40cm partition blockwork to wet areas and bedrooms', unit: 'm²', qty: builtUpArea * 0.9, rate: 8500, total: Math.round(builtUpArea * 0.9 * 8500) }
        ]
      },
      {
        code: 'SEC-04',
        title: 'Roofing, Waterproofing & Thermal Insulation',
        percent: 12,
        amount: Math.round(baseTotal * 0.12),
        items: [
          { item: '4.01', description: 'Treated Iroko/Sapelli timber truss framework and purlins', unit: 'm²', qty: builtUpArea * 0.7, rate: 14000, total: Math.round(builtUpArea * 0.7 * 14000) },
          { item: '4.02', description: 'Aluminum-Zinc corrugated prepainted roofing sheets (0.50mm)', unit: 'm²', qty: builtUpArea * 0.85, rate: 11500, total: Math.round(builtUpArea * 0.85 * 11500) }
        ]
      },
      {
        code: 'SEC-05',
        title: 'MEP (Plumbing, Sanitary, Electrical & Air Conditioning)',
        percent: 13,
        amount: Math.round(baseTotal * 0.13),
        items: [
          { item: '5.01', description: 'Complete 3-phase electrical installation with Schneider breakers', unit: 'Lot', qty: 1, rate: Math.round(baseTotal * 0.07), total: Math.round(baseTotal * 0.07) },
          { item: '5.02', description: 'PPR cold/hot water supply distribution & PVC drainage', unit: 'Lot', qty: 1, rate: Math.round(baseTotal * 0.06), total: Math.round(baseTotal * 0.06) }
        ]
      },
      {
        code: 'SEC-06',
        title: 'Architectural Finishes (Tiling, Plastering, Painting, Glazing)',
        percent: 10,
        amount: Math.round(baseTotal * 0.10),
        items: [
          { item: '6.01', description: 'Vitrified porcelain floor tiles (60x60cm) with adhesive mortar', unit: 'm²', qty: builtUpArea * 0.95, rate: 13500, total: Math.round(builtUpArea * 0.95 * 13500) },
          { item: '6.02', description: 'Interior/Exterior cement plastering & washable satin emulsion paint', unit: 'm²', qty: builtUpArea * 3.2, rate: 4500, total: Math.round(builtUpArea * 3.2 * 4500) }
        ]
      }
    ];

    const grandTotal = sections.reduce((acc, s) => acc + s.amount, 0);

    return res.json({
      success: true,
      apiVersion: 'v1.0.0',
      timestamp: new Date().toISOString(),
      parameters: {
        projectType,
        builtUpArea: `${builtUpArea} m²`,
        numberOfFloors,
        finishesLevel,
        location,
        currency
      },
      summary: {
        currency,
        subtotal: grandTotal,
        contingency: Math.round(grandTotal * 0.05),
        overheads: Math.round(grandTotal * 0.08),
        contractorProfit: Math.round(grandTotal * 0.10),
        taxVat: Math.round(grandTotal * 0.1925),
        estimatedTurnkeyCost: Math.round(grandTotal * 1.4225),
        estimatedCostPerM2: Math.round((grandTotal * 1.4225) / builtUpArea)
      },
      sections
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'BOQ calculation engine failed' });
  }
});

// POST /api/v1/concrete/calculate-mix — Eurocode 2 Concrete Batching
router.post('/concrete/calculate-mix', authenticateApiKey, async (req: Request, res: Response) => {
  try {
    const {
      concreteGrade = 'C25/30',
      exposureClass = 'XC2',
      cementType = 'CEM II/B-P 42.5R',
      slumpClass = 'S3 (100-150mm)'
    } = req.body || {};

    const volCheck = parseFinitePositive(req.body?.volumeM3 ?? 10, 'volumeM3', 0.1, 100000);
    if (!volCheck.ok) return res.status(400).json({ error: volCheck.error });
    const volumeM3 = volCheck.value;

    const gradeParams: Record<string, { fck: number; fckCube: number; cementKgPerM3: number; waterCementRatio: number; sandKg: number; gravelKg: number }> = {
      'C20/25': { fck: 20, fckCube: 25, cementKgPerM3: 320, waterCementRatio: 0.58, sandKg: 680, gravelKg: 1180 },
      'C25/30': { fck: 25, fckCube: 30, cementKgPerM3: 360, waterCementRatio: 0.50, sandKg: 650, gravelKg: 1200 },
      'C30/37': { fck: 30, fckCube: 37, cementKgPerM3: 400, waterCementRatio: 0.45, sandKg: 620, gravelKg: 1220 },
      'C35/45': { fck: 35, fckCube: 45, cementKgPerM3: 440, waterCementRatio: 0.40, sandKg: 600, gravelKg: 1240 }
    };

    const target = gradeParams[concreteGrade] || gradeParams['C25/30'];
    const totalCementKg = Math.round(target.cementKgPerM3 * volumeM3);
    const totalBags50Kg = Math.ceil(totalCementKg / 50);
    const totalWaterLitres = Math.round(totalCementKg * target.waterCementRatio);
    const totalSandTonnes = Number(((target.sandKg * volumeM3) / 1000).toFixed(2));
    const totalGravelTonnes = Number(((target.gravelKg * volumeM3) / 1000).toFixed(2));

    return res.json({
      success: true,
      standard: 'EN 1992-1-1 (Eurocode 2) & NF EN 206-1',
      parameters: {
        concreteGrade,
        volumeM3: `${volumeM3} m³`,
        exposureClass,
        cementType,
        slumpClass
      },
      mixDesignPerM3: {
        cementKg: target.cementKgPerM3,
        waterLitres: Math.round(target.cementKgPerM3 * target.waterCementRatio),
        waterCementRatio: target.waterCementRatio,
        sandDryKg: target.sandKg,
        aggregateGravelKg: target.gravelKg,
        densityKgPerM3: target.cementKgPerM3 + Math.round(target.cementKgPerM3 * target.waterCementRatio) + target.sandKg + target.gravelKg
      },
      batchTotalRequirement: {
        volumeM3,
        cementKg: totalCementKg,
        cementBags50kg: totalBags50Kg,
        waterLitres: totalWaterLitres,
        sandTonnes: totalSandTonnes,
        gravelTonnes: totalGravelTonnes
      },
      structuralStrengthTimeline: {
        day3StrengthMpa: Number((target.fck * 0.45).toFixed(1)),
        day7StrengthMpa: Number((target.fck * 0.70).toFixed(1)),
        day28CharacteristicStrengthFck: `${target.fck} MPa (Cylinder) / ${target.fckCube} MPa (Cube)`
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Concrete mix calculation failed' });
  }
});

// POST /api/v1/reinforcement/calculate — Rebar Detailing & Tonnage
router.post('/reinforcement/calculate', authenticateApiKey, async (req: Request, res: Response) => {
  try {
    const elementType = String(req.body?.elementType || 'BEAM').toUpperCase();
    const spanCheck = parseFinitePositive(req.body?.spanOrHeightMeters ?? 6.0, 'spanOrHeightMeters', 0.2, 100);
    const widthCheck = parseFinitePositive(req.body?.widthMm ?? 200, 'widthMm', 50, 5000);
    const depthCheck = parseFinitePositive(req.body?.depthMm ?? 450, 'depthMm', 50, 5000);
    const mainDiaCheck = parseFinitePositive(req.body?.mainBarDiameterMm ?? 16, 'mainBarDiameterMm', 6, 40);
    const mainCountCheck = parseFinitePositive(req.body?.mainBarCount ?? 4, 'mainBarCount', 1, 100);
    const stirrupDiaCheck = parseFinitePositive(req.body?.stirrupDiameterMm ?? 8, 'stirrupDiameterMm', 6, 20);
    const stirrupSpacingCheck = parseFinitePositive(req.body?.stirrupSpacingMm ?? 150, 'stirrupSpacingMm', 40, 500);
    const qtyCheck = parseFinitePositive(req.body?.quantityOfElements ?? 8, 'quantityOfElements', 1, 10000);

    for (const c of [spanCheck, widthCheck, depthCheck, mainDiaCheck, mainCountCheck, stirrupDiaCheck, stirrupSpacingCheck, qtyCheck]) {
      if (!c.ok) return res.status(400).json({ error: c.error });
    }
    const spanOrHeightMeters = spanCheck.value;
    const widthMm = widthCheck.value;
    const depthMm = depthCheck.value;
    const mainBarDiameterMm = mainDiaCheck.value;
    const mainBarCount = Math.round(mainCountCheck.value);
    const stirrupDiameterMm = stirrupDiaCheck.value;
    const stirrupSpacingMm = stirrupSpacingCheck.value;
    const quantityOfElements = Math.round(qtyCheck.value);

    // Unit mass per meter of steel: kg/m = d² / 162
    const getUnitWeightKgM = (dia: number) => (dia * dia) / 162;

    const mainBarLengthM = spanOrHeightMeters + 0.6; // Lap/anchorage allowance
    const totalMainBarLengthM = mainBarLengthM * mainBarCount * quantityOfElements;
    const mainBarWeightKg = totalMainBarLengthM * getUnitWeightKgM(mainBarDiameterMm);

    // Stirrup perimeter
    const stirrupPerimeterM = ((widthMm - 60) * 2 + (depthMm - 60) * 2 + 150) / 1000;
    const stirrupsPerElement = Math.ceil((spanOrHeightMeters * 1000) / stirrupSpacingMm) + 1;
    const totalStirrupLengthM = stirrupPerimeterM * stirrupsPerElement * quantityOfElements;
    const stirrupWeightKg = totalStirrupLengthM * getUnitWeightKgM(stirrupDiameterMm);

    const totalWeightKg = mainBarWeightKg + stirrupWeightKg;
    const totalWithWastageTonnes = Number(((totalWeightKg * 1.05) / 1000).toFixed(3)); // 5% scrap allowance

    return res.json({
      success: true,
      codeStandard: 'EN 1992-1-1 / BS 8666 Scheduling',
      element: {
        elementType,
        geometry: `${widthMm}mm x ${depthMm}mm x ${spanOrHeightMeters}m`,
        quantity: quantityOfElements
      },
      scheduleBreakdown: [
        {
          type: 'Longitudinal High-Yield Rebar (FeE500)',
          barSize: `HA${mainBarDiameterMm}`,
          countPerElement: mainBarCount,
          cutLengthMeters: Number(mainBarLengthM.toFixed(2)),
          totalLengthMeters: Number(totalMainBarLengthM.toFixed(1)),
          unitWeightKgM: Number(getUnitWeightKgM(mainBarDiameterMm).toFixed(3)),
          totalWeightKg: Math.round(mainBarWeightKg),
          standardBars12mCount: Math.ceil(totalMainBarLengthM / 12)
        },
        {
          type: 'Shear Links / Stirrups (FeE500)',
          barSize: `HA${stirrupDiameterMm}`,
          spacing: `${stirrupSpacingMm}mm c/c`,
          cutLengthMeters: Number(stirrupPerimeterM.toFixed(2)),
          totalLengthMeters: Number(totalStirrupLengthM.toFixed(1)),
          unitWeightKgM: Number(getUnitWeightKgM(stirrupDiameterMm).toFixed(3)),
          totalWeightKg: Math.round(stirrupWeightKg),
          standardBars12mCount: Math.ceil(totalStirrupLengthM / 12)
        }
      ],
      totals: {
        netWeightKg: Math.round(totalWeightKg),
        wastageAllowancePercent: 5,
        totalTonnageWithWastage: totalWithWastageTonnes,
        bindingWireRolls25kg: Math.ceil(totalWithWastageTonnes * 1.5)
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Reinforcement calculation failed' });
  }
});

// GET & POST /api/v1/costs/materials — Central Africa Materials Price Index (Authenticated Paid Key)
async function handleMaterialsIndex(req: Request, res: Response) {
  try {
    const region = (req.query.region as string) || (req.body?.location as string) || (req.body?.region as string) || 'CENTRE_YAOUNDE';
    const categoryFilter = (req.body?.category as string) || (req.query.category as string) || '';

    let dbItems: any[] = [];
    try {
      dbItems = await db.select().from(costLibraryItems).limit(30);
    } catch {}

    const baseIndex = dbItems.length > 0
      ? dbItems
          .filter(item => !categoryFilter || String(item.category || '').toLowerCase().includes(categoryFilter.toLowerCase()))
          .map(item => {
            const regionUpper = region.toUpperCase();
            const regionalPrice =
              regionUpper.includes('DOUALA')
                ? Number(item.doualaPrice || item.basePriceXaf)
                : regionUpper.includes('GAROUA')
                  ? Number(item.garouaPrice || item.basePriceXaf)
                  : Number(item.yaoundePrice || item.basePriceXaf);
            return {
              itemCode: item.itemCode,
              category: item.category,
              item: item.name,
              brand: item.brand || item.supplierName || 'Cameroon Market Standard',
              unit: item.unit,
              price: regionalPrice || Number(item.basePriceXaf),
              source: 'Neon Cost Library'
            };
          })
      : [];

    return res.json({
      success: true,
      effectiveDate: new Date().toISOString().split('T')[0],
      marketRegion: region,
      currency: 'XAF',
      dataSource: 'neon_cost_library',
      itemCount: baseIndex.length,
      materialsIndex: baseIndex,
      note: baseIndex.length === 0
        ? 'No material cost library items have been entered in Neon PostgreSQL yet. Add entries in the Cost Library admin section to populate live prices.'
        : undefined
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Materials index failed' });
  }
}

router.get('/costs/materials', authenticateApiKey, handleMaterialsIndex);
router.post('/costs/materials', authenticateApiKey, handleMaterialsIndex);

// POST /api/v1/budget/calculate — Parametric Building Budget Estimation (Authenticated Paid Key)
router.post('/budget/calculate', authenticateApiKey, async (req: Request, res: Response) => {
  try {
    const areaCheck = parseFinitePositive(req.body?.areaM2 ?? req.body?.builtUpArea ?? 220, 'areaM2', 10, 500000);
    if (!areaCheck.ok) return res.status(400).json({ error: areaCheck.error });
    const floorsCheck = parseFinitePositive(req.body?.floors ?? req.body?.numberOfFloors ?? 1, 'floors', 1, 100);
    if (!floorsCheck.ok) return res.status(400).json({ error: floorsCheck.error });
    const areaM2 = areaCheck.value;
    const floors = Math.round(floorsCheck.value);
    const standard = String(req.body?.finishesLevel || 'STANDARD').toUpperCase();
    const city = String(req.body?.location || 'Yaoundé');
    const rateMap: Record<string, number> = {
      ECONOMY: 185000,
      STANDARD: 265000,
      LUXURY: 420000,
      HIGH_TECH: 650000
    };
    const regionalFactor = city.toLowerCase().includes('douala') ? 1.05 : city.toLowerCase().includes('garoua') ? 1.08 : 1.0;
    const baseRate = Math.round((rateMap[standard] || 265000) * regionalFactor);
    const totalArea = areaM2 * floors;
    const directWorks = Math.round(totalArea * baseRate);
    return res.json({
      success: true,
      currency: 'XAF',
      parameters: { areaM2, floors, totalBuiltAreaM2: totalArea, finishesLevel: standard, location: city },
      breakdown: {
        substructureAndSite: Math.round(directWorks * 0.18),
        superstructureConcreteAndSteel: Math.round(directWorks * 0.32),
        masonryAndRoofing: Math.round(directWorks * 0.27),
        mepAndFinishes: Math.round(directWorks * 0.23),
        directWorksSubtotal: directWorks,
        contingenciesAndFees: Math.round(directWorks * 0.13),
        estimatedTurnkeyBudgetXaf: Math.round(directWorks * 1.13)
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Budget calculation failed' });
  }
});

// GET /api/v1/sdk/openapi.json — Paid-Only Complete OpenAPI 3.0.3 Specification
router.get('/sdk/openapi.json', authenticateApiKey, async (_req: Request, res: Response) => {
  const spec = {
    openapi: '3.0.3',
    info: {
      title: 'MADECC Civil Engineering & BOQ REST API',
      version: '1.0.0',
      description: 'Commercial REST API for BOQ estimation, building budgets, EN 1992 concrete/rebar calculations, geotechnical bearing checks, and Neon material cost index.'
    },
    servers: [{ url: 'https://madeccgroup.online/api/v1', description: 'Production API Server' }],
    security: [{ ApiKeyAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        BearerAuth: { type: 'http', scheme: 'bearer' }
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: { error: { type: 'string' } }
        }
      }
    },
    paths: {
      '/health': {
        get: {
          summary: 'API & Neon PostgreSQL health status',
          security: [],
          responses: { '200': { description: 'Database connected and API healthy' }, '503': { description: 'Database unavailable' } }
        }
      },
      '/boq/calculate': {
        post: {
          summary: 'Compute itemized Bill of Quantities (XAF)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    projectType: { type: 'string', example: 'Residential Villa (R+1)' },
                    builtUpArea: { type: 'number', minimum: 10, maximum: 500000, example: 250 },
                    numberOfFloors: { type: 'integer', minimum: 1, maximum: 100, example: 2 },
                    finishesLevel: { type: 'string', enum: ['ECONOMY', 'STANDARD', 'LUXURY', 'HIGH_TECH'] },
                    location: { type: 'string', example: 'Yaoundé' },
                    currency: { type: 'string', example: 'XAF' }
                  }
                }
              }
            }
          },
          responses: { '200': { description: 'Calculated BOQ breakdown' }, '400': { description: 'Invalid input' }, '401': { description: 'Unauthorized' }, '402': { description: 'Payment required' } }
        }
      },
      '/budget/calculate': {
        post: {
          summary: 'Parametric building turnkey budget estimator',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    areaM2: { type: 'number', minimum: 10, example: 220 },
                    floors: { type: 'integer', minimum: 1, example: 2 },
                    finishesLevel: { type: 'string', enum: ['ECONOMY', 'STANDARD', 'LUXURY', 'HIGH_TECH'] },
                    location: { type: 'string', example: 'Douala' }
                  }
                }
              }
            }
          },
          responses: { '200': { description: 'Budget breakdown' }, '400': { description: 'Invalid input' }, '401': { description: 'Unauthorized' } }
        }
      },
      '/concrete/calculate-mix': {
        post: {
          summary: 'EN 1992 Concrete mix design & batching',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    concreteGrade: { type: 'string', enum: ['C20/25', 'C25/30', 'C30/37', 'C35/45'] },
                    volumeM3: { type: 'number', minimum: 0.1, example: 10 },
                    exposureClass: { type: 'string', example: 'XC2' },
                    cementType: { type: 'string', example: 'CEM II/B-P 42.5R' }
                  }
                }
              }
            }
          },
          responses: { '200': { description: 'Concrete mix & batch quantities' }, '400': { description: 'Invalid input' } }
        }
      },
      '/reinforcement/calculate': {
        post: {
          summary: 'EN 1992 / BS 8666 Steel reinforcement tonnage',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    elementType: { type: 'string', enum: ['BEAM', 'COLUMN', 'SLAB', 'FOOTING'] },
                    spanOrHeightMeters: { type: 'number', minimum: 0.2, example: 6 },
                    widthMm: { type: 'number', minimum: 50, example: 200 },
                    depthMm: { type: 'number', minimum: 50, example: 450 },
                    mainBarDiameterMm: { type: 'number', minimum: 6, maximum: 40, example: 16 },
                    mainBarCount: { type: 'integer', minimum: 1, example: 4 },
                    stirrupDiameterMm: { type: 'number', minimum: 6, maximum: 20, example: 8 },
                    stirrupSpacingMm: { type: 'number', minimum: 40, example: 150 },
                    quantityOfElements: { type: 'integer', minimum: 1, example: 8 }
                  }
                }
              }
            }
          },
          responses: { '200': { description: 'Rebar schedule & tonnage' }, '400': { description: 'Invalid input' } }
        }
      },
      '/costs/materials': {
        get: {
          summary: 'Regional Cameroon materials price index from Neon Cost Library',
          parameters: [
            { name: 'region', in: 'query', schema: { type: 'string', example: 'CENTRE_YAOUNDE' } },
            { name: 'category', in: 'query', schema: { type: 'string' } }
          ],
          responses: { '200': { description: 'Material prices from Neon PostgreSQL' } }
        },
        post: {
          summary: 'Query materials price index with JSON filter',
          responses: { '200': { description: 'Material prices from Neon PostgreSQL' } }
        }
      },
      '/eurocode/bearing-capacity': {
        post: {
          summary: 'EN 1997 Geotechnical footing bearing capacity',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    soilType: { type: 'string', enum: ['LOOSE_SAND', 'DENSE_SAND', 'FIRM_LATERITIC_CLAY', 'STIFF_CLAY'] },
                    foundationDepthMeters: { type: 'number', minimum: 0.3, example: 1.5 },
                    footingWidthMeters: { type: 'number', minimum: 0.3, example: 1.2 },
                    footingLengthMeters: { type: 'number', minimum: 0.3, example: 1.2 }
                  }
                }
              }
            }
          },
          responses: { '200': { description: 'Allowable bearing capacity & axial load' }, '400': { description: 'Invalid input' } }
        }
      },
      '/developer/usage': {
        get: { summary: 'Live request logs, latency, and quota usage from Neon PostgreSQL', responses: { '200': { description: 'Usage summary' }, '401': { description: 'Unauthorized' } } }
      },
      '/developer/keys/{id}/rotate': {
        post: { summary: 'Revoke existing key and issue a fresh SHA-256 secret', responses: { '201': { description: 'New key issued' }, '401': { description: 'Unauthorized' } } }
      },
      '/developer/webhooks': {
        get: { summary: 'List registered HTTPS webhooks and delivery logs', responses: { '200': { description: 'Webhooks list' } } },
        post: { summary: 'Register an HTTPS webhook signed with HMAC-SHA256', responses: { '201': { description: 'Webhook created' }, '400': { description: 'Blocked or invalid URL' } } }
      }
    }
  };
  res.setHeader('Content-Disposition', 'attachment; filename="madecc-engineering-api-v1.openapi.json"');
  return res.json(spec);
});

// POST /api/v1/eurocode/bearing-capacity — Soil Bearing Capacity
router.post('/eurocode/bearing-capacity', authenticateApiKey, async (req: Request, res: Response) => {
  try {
    const soilType = String(req.body?.soilType || 'FIRM_LATERITIC_CLAY').toUpperCase();
    const depthCheck = parseFinitePositive(req.body?.foundationDepthMeters ?? 1.5, 'foundationDepthMeters', 0.3, 50);
    const widthCheck = parseFinitePositive(req.body?.footingWidthMeters ?? 1.2, 'footingWidthMeters', 0.3, 50);
    const lengthCheck = parseFinitePositive(req.body?.footingLengthMeters ?? 1.2, 'footingLengthMeters', 0.3, 50);
    for (const c of [depthCheck, widthCheck, lengthCheck]) {
      if (!c.ok) return res.status(400).json({ error: c.error });
    }
    const foundationDepthMeters = depthCheck.value;
    const footingWidthMeters = widthCheck.value;
    const footingLengthMeters = lengthCheck.value;

    const soilParameters: Record<string, { cohesionKpa: number; frictionAngleDeg: number; unitWeightKnM3: number; name: string }> = {
      LOOSE_SAND: { cohesionKpa: 0, frictionAngleDeg: 28, unitWeightKnM3: 17.5, name: 'Loose Alluvial Sand' },
      DENSE_SAND: { cohesionKpa: 0, frictionAngleDeg: 36, unitWeightKnM3: 19.5, name: 'Dense Quartz Sand' },
      FIRM_LATERITIC_CLAY: { cohesionKpa: 35, frictionAngleDeg: 22, unitWeightKnM3: 18.5, name: 'Central African Firm Lateritic Clay' },
      STIFF_CLAY: { cohesionKpa: 75, frictionAngleDeg: 18, unitWeightKnM3: 19.0, name: 'Stiff Weathered Gneissic Clay' }
    };

    const soil = soilParameters[soilType] || soilParameters.FIRM_LATERITIC_CLAY;
    // Terzaghi Meyerhof simplified calculation
    const phiRad = (soil.frictionAngleDeg * Math.PI) / 180;
    const nQ = Math.exp(Math.PI * Math.tan(phiRad)) * Math.pow(Math.tan(Math.PI / 4 + phiRad / 2), 2);
    const nC = (nQ - 1) / Math.tan(phiRad);
    const nGamma = 2 * (nQ + 1) * Math.tan(phiRad);

    const overburden = soil.unitWeightKnM3 * foundationDepthMeters;
    const qUlt = (soil.cohesionKpa * nC) + (overburden * nQ) + (0.5 * soil.unitWeightKnM3 * footingWidthMeters * nGamma);
    const factorOfSafety = 3.0;
    const qAllowableKpa = Math.round(qUlt / factorOfSafety);
    const qAllowableBars = Number((qAllowableKpa / 100).toFixed(2));

    const footingArea = footingWidthMeters * footingLengthMeters;
    const maxSafeAxialLoadKn = Math.round(qAllowableKpa * footingArea);

    return res.json({
      success: true,
      standard: 'EN 1997-1 (Eurocode 7 Geotechnical Design)',
      soilClassification: soil.name,
      parameters: {
        cohesionKpa: soil.cohesionKpa,
        internalFrictionAngle: `${soil.frictionAngleDeg}°`,
        soilUnitWeight: `${soil.unitWeightKnM3} kN/m³`,
        foundationDepth: `${foundationDepthMeters} m`,
        footingGeometry: `${footingWidthMeters}m x ${footingLengthMeters}m (Area: ${footingArea.toFixed(2)} m²)`
      },
      bearingCapacityResults: {
        ultimateBearingCapacityQult: `${Math.round(qUlt)} kPa`,
        designFactorOfSafety: factorOfSafety,
        allowableBearingCapacityQallowable: `${qAllowableKpa} kPa (${qAllowableBars} bars)`,
        maximumPermissibleAxialColumnLoad: `${maxSafeAxialLoadKn} kN (${Math.round(maxSafeAxialLoadKn / 9.81)} Tonnes)`
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Geotechnical analysis failed' });
  }
});

// =========================================================================
// 4. ADMIN MANAGEMENT & TRANSACTION VERIFICATION ENDPOINTS
// =========================================================================

// GET /api/admin/api-platform/overview — Platform-wide metrics
router.get('/admin/overview', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const [totalRequests] = await db.select({ count: sql<number>`count(*)` }).from(apiRequestsLog);
    const [totalCustomers] = await db.select({ count: sql<number>`count(*)` }).from(apiCustomers);
    const [activeKeys] = await db.select({ count: sql<number>`count(*)` }).from(apiKeys).where(eq(apiKeys.status, 'ACTIVE'));
    const [pendingRequests] = await db.select({ count: sql<number>`count(*)` }).from(apiAccessRequests).where(eq(apiAccessRequests.status, 'PENDING'));

    // Revenue sum of approved transactions
    const [revenueRes] = await db.select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
      .from(apiPaymentTransactions)
      .where(eq(apiPaymentTransactions.status, 'APPROVED'));

    return res.json({
      success: true,
      stats: {
        totalRequestsServed: Number(totalRequests?.count || 0),
        totalDevelopers: Number(totalCustomers?.count || 0),
        activeApiKeys: Number(activeKeys?.count || 0),
        pendingAccessRequests: Number(pendingRequests?.count || 0),
        totalVerifiedRevenueXaf: Number(revenueRes?.total || 0)
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch platform metrics' });
  }
});

// GET /api/admin/api-platform/requests — Access Requests list
router.get('/admin/requests', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const requests = await db.select().from(apiAccessRequests).orderBy(desc(apiAccessRequests.requestedAt));
    return res.json({ success: true, count: requests.length, requests });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch access requests' });
  }
});

// POST /api/admin/api-platform/requests/:id/review — Approve or Reject Request
router.post('/admin/requests/:id/review', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const requestId = Number(req.params.id);
    const { action, adminNotes } = req.body; // action: 'APPROVE' | 'REJECT'
    const adminUser = (req as any).user?.email || 'admin@madeccgroup.com';

    const [requestRecord] = await db.select().from(apiAccessRequests).where(eq(apiAccessRequests.id, requestId)).limit(1);
    if (!requestRecord) {
      return res.status(404).json({ error: 'Access request not found' });
    }

    if (action === 'APPROVE') {
      // 1. Update Access Request
      await db.update(apiAccessRequests)
        .set({
          status: 'APPROVED',
          adminNotes: adminNotes || 'Payment verified and access approved by Admin',
          reviewedBy: adminUser,
          reviewedAt: new Date(),
          updatedAt: new Date()
        })
        .where(eq(apiAccessRequests.id, requestId));

      // 2. Update Transaction if linked
      await db.update(apiPaymentTransactions)
        .set({
          status: 'APPROVED',
          verifiedBy: adminUser,
          verifiedAt: new Date()
        })
        .where(eq(apiPaymentTransactions.accessRequestId, requestId));

      // 3. Provision or Upgrade Entitlement
      const [plan] = await db.select().from(apiPlans).where(eq(apiPlans.code, requestRecord.planCode)).limit(1);
      const isUnlimited = plan?.monthlyQuota === -1;

      // Check existing entitlement
      const [existingEntitlement] = await db.select().from(apiEntitlements)
        .where(eq(apiEntitlements.customerId, requestRecord.customerId!))
        .limit(1);

      if (existingEntitlement) {
        await db.update(apiEntitlements)
          .set({
            planCode: requestRecord.planCode,
            permissions: plan?.permissions || ['boq:calculate', 'budget:calculate', 'concrete:calculate', 'reinforcement:calculate', 'costs:read', 'eurocode:calculate'],
            rateLimitPerMinute: plan?.rateLimitPerMinute || 120,
            monthlyQuota: plan?.monthlyQuota || 50000,
            isUnlimited,
            status: 'ACTIVE',
            approvedBy: adminUser,
            updatedAt: new Date()
          })
          .where(eq(apiEntitlements.id, existingEntitlement.id));
      } else {
        await db.insert(apiEntitlements).values({
          customerId: requestRecord.customerId!,
          customerEmail: requestRecord.customerEmail,
          planCode: requestRecord.planCode,
          permissions: plan?.permissions || ['boq:calculate', 'budget:calculate', 'concrete:calculate', 'reinforcement:calculate', 'costs:read', 'eurocode:calculate'],
          rateLimitPerMinute: plan?.rateLimitPerMinute || 120,
          monthlyQuota: plan?.monthlyQuota || 50000,
          isUnlimited,
          status: 'ACTIVE',
          approvedBy: adminUser
        });
      }

      // 4. Provision Production API Key if none active
      const activeKeys = await db.select().from(apiKeys)
        .where(and(eq(apiKeys.customerId, requestRecord.customerId!), eq(apiKeys.status, 'ACTIVE')));

      if (activeKeys.length === 0) {
        const keyId = `mk_live_${crypto.randomBytes(16).toString('hex')}`;
        const secret = `sec_live_${crypto.randomBytes(24).toString('hex')}`;
        const secretHash = hashSecret(secret);
        const secretPrefix = secret.substring(0, 14) + '...';

        await db.insert(apiKeys).values({
          customerId: requestRecord.customerId!,
          customerEmail: requestRecord.customerEmail,
          name: 'Primary Production API Key',
          keyId,
          secretHash,
          secretPrefix,
          environment: 'production',
          permissions: plan?.permissions || ['boq:calculate', 'concrete:calculate'],
          rateLimitPerMinute: plan?.rateLimitPerMinute || 120,
          monthlyQuota: plan?.monthlyQuota || 50000,
          status: 'ACTIVE'
        });
      }

      // Log action
      await db.insert(apiPlatformAuditLogs).values({
        adminEmail: adminUser,
        action: 'APPROVE_ACCESS_REQUEST',
        targetType: 'REQUEST',
        targetId: requestRecord.requestId,
        details: `Approved access for developer ${requestRecord.customerEmail} on plan ${requestRecord.planCode}`,
        metadata: { requestId, amount: requestRecord.amount, paymentMethod: requestRecord.paymentMethod }
      });

      return res.json({ success: true, message: `Access request ${requestRecord.requestId} approved and entitlements provisioned.` });
    } else {
      // Reject
      await db.update(apiAccessRequests)
        .set({
          status: 'REJECTED',
          adminNotes: adminNotes || 'Transaction reference invalid or unverified.',
          reviewedBy: adminUser,
          reviewedAt: new Date(),
          updatedAt: new Date()
        })
        .where(eq(apiAccessRequests.id, requestId));

      await db.update(apiPaymentTransactions)
        .set({
          status: 'REJECTED',
          verifiedBy: adminUser,
          verifiedAt: new Date()
        })
        .where(eq(apiPaymentTransactions.accessRequestId, requestId));

      await db.insert(apiPlatformAuditLogs).values({
        adminEmail: adminUser,
        action: 'REJECT_ACCESS_REQUEST',
        targetType: 'REQUEST',
        targetId: requestRecord.requestId,
        details: `Rejected access for developer ${requestRecord.customerEmail}: ${adminNotes || 'Unverified payment'}`,
        metadata: { requestId }
      });

      return res.json({ success: true, message: `Access request ${requestRecord.requestId} rejected.` });
    }
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to review access request' });
  }
});

// GET /api/admin/api-platform/keys — List all keys
router.get('/admin/keys', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const keys = await db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
    return res.json({ success: true, count: keys.length, keys });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch API keys' });
  }
});

// POST /api/admin/api-platform/keys/:id/toggle — Admin suspend or reactivate key
router.post('/admin/keys/:id/toggle', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const keyId = Number(req.params.id);
    const [keyRecord] = await db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).limit(1);
    if (!keyRecord) {
      return res.status(404).json({ error: 'Key not found' });
    }

    const newStatus = keyRecord.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await db.update(apiKeys)
      .set({ status: newStatus, updatedAt: new Date() })
      .where(eq(apiKeys.id, keyId));

    const adminUser = (req as any).user?.email || 'admin@madeccgroup.com';
    await db.insert(apiPlatformAuditLogs).values({
      adminEmail: adminUser,
      action: newStatus === 'ACTIVE' ? 'ACTIVATE_KEY' : 'SUSPEND_KEY',
      targetType: 'KEY',
      targetId: keyRecord.keyId,
      details: `Admin changed status of key ${keyRecord.keyId} to ${newStatus}`,
      metadata: { keyId }
    });

    return res.json({ success: true, message: `Key status updated to ${newStatus}`, newStatus });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to toggle key status' });
  }
});

// GET /api/admin/api-platform/usage — Real-time telemetry logs
router.get('/admin/usage', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const logs = await db.select().from(apiRequestsLog).orderBy(desc(apiRequestsLog.timestamp)).limit(200);
    return res.json({ success: true, count: logs.length, logs });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch usage telemetry' });
  }
});

// GET /api/admin/api-platform/audit-logs — Admin Audit Logs
router.get('/admin/audit-logs', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const logs = await db.select().from(apiPlatformAuditLogs).orderBy(desc(apiPlatformAuditLogs.timestamp)).limit(100);
    return res.json({ success: true, count: logs.length, logs });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to fetch audit logs' });
  }
});

export default router;

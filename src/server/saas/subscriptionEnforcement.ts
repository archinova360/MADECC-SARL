import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureSaasTables } from '../../db/ensureSaasTables.ts';
import { ensureApiPlatformTables } from '../../db/ensureApiPlatformTables.ts';
import { sendLoggedEmail, buildTenantBrandedEmailHtml } from './smtpLoggerService.ts';
import { SMTP_CANONICAL_USER } from '../mailService.ts';

export interface LifecyclePolicy {
  gracePeriodDays: number;
  warningDaysBeforeExpiry: number[];
  quotaWarningThresholdPct: number;
  autoSuspendOnExpiry: boolean;
  readOnlyOnExpiry: boolean;
  autoRestoreOnPayment: boolean;
  allowManualProofSubmission: boolean;
  defaultStarterTemplate: string;
  enforceApiSuspensionOnExpiry: boolean;
}

export const DEFAULT_LIFECYCLE_POLICY: LifecyclePolicy = {
  gracePeriodDays: 7,
  warningDaysBeforeExpiry: [14, 7, 3, 1],
  quotaWarningThresholdPct: 80,
  autoSuspendOnExpiry: true,
  readOnlyOnExpiry: true,
  autoRestoreOnPayment: true,
  allowManualProofSubmission: true,
  defaultStarterTemplate: 'modern-corporate',
  enforceApiSuspensionOnExpiry: true,
};

export type QuotaMetric =
  | 'users'
  | 'records'
  | 'branches'
  | 'storage_bytes'
  | 'api_requests'
  | 'emails'
  | 'whatsapp_sms'
  | 'projects';

export interface QuotaSummaryItem {
  used: number;
  limit: number; // -1 = unlimited
  remaining: number; // -1 = unlimited
  pct: number;
  exhausted: boolean;
}

export interface TenantEntitlementSnapshot {
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  tenantEmail: string;
  planCode: string;
  planName: string;
  subscriptionStatus: string;
  isReadOnly: boolean;
  isFlagship: boolean;
  isSuspendedOrExpired: boolean;
  subscriptionExpiresAt: string | null;
  graceEndsAt: string | null;
  daysUntilExpiry: number | null;
  suspendedReason: string | null;
  enabledModules: string[];
  customRestrictions: Record<string, any>;
  maxFileUploadsMb: number;
  apiRateLimitPerMin: number;
  quotas: {
    users: QuotaSummaryItem;
    records: QuotaSummaryItem;
    branches: QuotaSummaryItem;
    storageGb: QuotaSummaryItem;
    apiRequests: QuotaSummaryItem;
    emails: QuotaSummaryItem;
    whatsappSms: QuotaSummaryItem;
    aiCredits: QuotaSummaryItem;
  };
}

function calcQuota(used: number, limit: number): QuotaSummaryItem {
  if (limit < 0) {
    return { used, limit: -1, remaining: -1, pct: 0, exhausted: false };
  }
  const safeLimit = Math.max(0, limit);
  const remaining = Math.max(0, safeLimit - used);
  const pct = safeLimit === 0 ? (used > 0 ? 100 : 0) : Math.min(100, Math.round((used / safeLimit) * 100));
  return { used, limit: safeLimit, remaining, pct, exhausted: used >= safeLimit };
}

export async function getLifecyclePolicy(client?: any): Promise<LifecyclePolicy> {
  const activePool = client || pool || getOrInitPool();
  if (!activePool) return DEFAULT_LIFECYCLE_POLICY;
  try {
    await ensureSaasTables();
    const res = await activePool.query(
      `SELECT value FROM saas_platform_settings WHERE key = 'saas_lifecycle_policy' LIMIT 1`
    );
    if (res.rows[0]?.value && typeof res.rows[0].value === 'object') {
      return { ...DEFAULT_LIFECYCLE_POLICY, ...res.rows[0].value };
    }
  } catch (err) {
    console.warn('[LIFECYCLE_POLICY_READ_WARN]', err);
  }
  return DEFAULT_LIFECYCLE_POLICY;
}

export async function saveLifecyclePolicy(
  partial: Partial<LifecyclePolicy>,
  updatedBy: string
): Promise<LifecyclePolicy> {
  const activePool = pool || getOrInitPool();
  if (!activePool) throw new Error('Database unavailable');
  await ensureSaasTables();
  const current = await getLifecyclePolicy(activePool);
  const next: LifecyclePolicy = {
    gracePeriodDays: Math.max(0, Math.min(90, Number(partial.gracePeriodDays ?? current.gracePeriodDays))),
    warningDaysBeforeExpiry: Array.isArray(partial.warningDaysBeforeExpiry)
      ? partial.warningDaysBeforeExpiry.map((n) => Math.max(1, Math.min(90, Number(n)))).filter((n) => !Number.isNaN(n))
      : current.warningDaysBeforeExpiry,
    quotaWarningThresholdPct: Math.max(50, Math.min(99, Number(partial.quotaWarningThresholdPct ?? current.quotaWarningThresholdPct))),
    autoSuspendOnExpiry: partial.autoSuspendOnExpiry !== undefined ? Boolean(partial.autoSuspendOnExpiry) : current.autoSuspendOnExpiry,
    readOnlyOnExpiry: partial.readOnlyOnExpiry !== undefined ? Boolean(partial.readOnlyOnExpiry) : current.readOnlyOnExpiry,
    autoRestoreOnPayment: partial.autoRestoreOnPayment !== undefined ? Boolean(partial.autoRestoreOnPayment) : current.autoRestoreOnPayment,
    allowManualProofSubmission: partial.allowManualProofSubmission !== undefined ? Boolean(partial.allowManualProofSubmission) : current.allowManualProofSubmission,
    defaultStarterTemplate: String(partial.defaultStarterTemplate || current.defaultStarterTemplate || 'modern-corporate'),
    enforceApiSuspensionOnExpiry: partial.enforceApiSuspensionOnExpiry !== undefined ? Boolean(partial.enforceApiSuspensionOnExpiry) : current.enforceApiSuspensionOnExpiry,
  };
  await activePool.query(
    `INSERT INTO saas_platform_settings (key, value, category, description, updated_at, updated_by)
     VALUES ('saas_lifecycle_policy', $1::jsonb, 'saas', 'Subscription lifecycle and enforcement policy', NOW(), $2)
     ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_at = NOW(), updated_by = $2`,
    [JSON.stringify(next), updatedBy || SMTP_CANONICAL_USER]
  );
  return next;
}

export async function createTenantNotification(
  tenantId: number,
  params: { category: string; severity: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS'; title: string; message: string; actionUrl?: string },
  client?: any
): Promise<void> {
  const runner = client || pool || getOrInitPool();
  if (!runner) return;
  try {
    await runner.query(
      `INSERT INTO tenant_notifications (tenant_id, category, severity, title, message, action_url)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [tenantId, params.category, params.severity, params.title, params.message, params.actionUrl || '/tenant-portal?tab=billing']
    );
  } catch (err) {
    console.warn('[TENANT_NOTIFY_INSERT_WARN]', err);
  }
}

export async function getTenantEntitlementsAndUsage(
  tenantId: number,
  providedClient?: any
): Promise<TenantEntitlementSnapshot | null> {
  const runner = providedClient || pool || getOrInitPool();
  if (!runner) return null;
  await ensureSaasTables();
  await ensureApiPlatformTables().catch(() => {});

  const tRes = await runner.query(`SELECT * FROM tenants WHERE id = $1 LIMIT 1`, [tenantId]);
  const t = tRes.rows[0];
  if (!t) return null;

  const pRes = await runner.query(`SELECT * FROM plans WHERE UPPER(code) = UPPER($1) LIMIT 1`, [t.plan_code]);
  const p = pRes.rows[0] || {
    name: t.plan_code,
    max_users: 3,
    max_projects: 5,
    max_storage_gb: 5,
    ai_credits_monthly: 100,
    max_records: 250,
    max_branches: 1,
    api_requests_monthly: 2000,
    api_rate_limit_per_min: 30,
    whatsapp_sms_monthly: 100,
    emails_monthly: 500,
    max_file_uploads_mb: 10,
    enabled_modules: ['dashboard', 'billing', 'website', 'users', 'records', 'enquiries', 'branding', 'support', 'security'],
    custom_restrictions: {},
  };

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [membersRes, recordsRes, branchesRes, emailsRes, smsRes, apiRes, creditsRes] = await Promise.all([
    runner.query(`SELECT COUNT(*)::int AS cnt FROM tenant_memberships WHERE tenant_id = $1 AND status IN ('ACTIVE','INVITED')`, [tenantId]),
    runner.query(`SELECT COUNT(*)::int AS cnt FROM tenant_records WHERE tenant_id = $1 AND status <> 'ARCHIVED'`, [tenantId]),
    runner.query(`SELECT COUNT(*)::int AS cnt FROM tenant_branches WHERE tenant_id = $1 AND status = 'ACTIVE'`, [tenantId]),
    runner.query(`SELECT COUNT(*)::int AS cnt FROM email_delivery_logs WHERE tenant_id = $1 AND status = 'SENT' AND created_at >= $2`, [tenantId, monthStart]).catch(() => ({ rows: [{ cnt: 0 }] })),
    runner.query(`SELECT COALESCE(SUM(quantity), 0)::int AS cnt FROM usage_events WHERE tenant_id = $1 AND event_type IN ('SMS_SENT','WHATSAPP_SENT') AND created_at >= $2`, [tenantId, monthStart]).catch(() => ({ rows: [{ cnt: 0 }] })),
    runner.query(`SELECT COUNT(*)::int AS cnt FROM api_requests_log WHERE tenant_id = $1 AND timestamp >= $2`, [tenantId, monthStart]).catch(() => ({ rows: [{ cnt: 0 }] })),
    runner.query(`SELECT COALESCE(SUM(quantity), 0)::int AS cnt FROM usage_events WHERE tenant_id = $1 AND unit = 'credit' AND created_at >= $2`, [tenantId, monthStart]).catch(() => ({ rows: [{ cnt: 0 }] })),
  ]);

  const now = Date.now();
  const expiresAtDate = t.subscription_expires_at ? new Date(t.subscription_expires_at) : null;
  const graceEndsDate = t.grace_ends_at ? new Date(t.grace_ends_at) : null;
  const daysUntilExpiry = expiresAtDate
    ? Math.ceil((expiresAtDate.getTime() - now) / (1000 * 60 * 60 * 24))
    : null;

  let subStatus = String(t.subscription_status || t.status || 'ACTIVE').toUpperCase();
  if (t.status === 'SUSPENDED') subStatus = 'SUSPENDED';
  if (t.status === 'PENDING_APPROVAL') subStatus = 'PENDING_APPROVAL';
  if (!t.is_flagship && expiresAtDate && expiresAtDate.getTime() <= now && subStatus === 'ACTIVE') {
    if (graceEndsDate && graceEndsDate.getTime() > now) subStatus = 'GRACE_PERIOD';
    else subStatus = t.is_read_only ? 'READ_ONLY' : 'EXPIRED';
  }

  const isSuspendedOrExpired = ['SUSPENDED', 'EXPIRED', 'READ_ONLY', 'PENDING_APPROVAL'].includes(subStatus) && !t.is_flagship;
  const enabledModules: string[] = Array.isArray(p.enabled_modules)
    ? p.enabled_modules.map((m: any) => String(m).toLowerCase())
    : ['dashboard', 'billing', 'website', 'users', 'records', 'enquiries', 'branding', 'support', 'security'];

  const storageUsedGb = Number((Number(t.storage_usage_bytes || 0) / (1024 * 1024 * 1024)).toFixed(3));
  const usedUsers = Number(membersRes.rows[0]?.cnt || 0);
  const usedRecords = Number(recordsRes.rows[0]?.cnt || 0);
  const usedBranches = Number(branchesRes.rows[0]?.cnt || 0);
  const usedApi = Number(apiRes.rows[0]?.cnt || 0);
  const usedEmails = Number(emailsRes.rows[0]?.cnt || 0);
  const usedSms = Number(smsRes.rows[0]?.cnt || 0);
  const usedCredits = Number(creditsRes.rows[0]?.cnt || 0);

  return {
    tenantId,
    tenantName: String(t.name),
    tenantSlug: String(t.slug),
    tenantEmail: String(t.email || ''),
    planCode: String(t.plan_code),
    planName: String(p.name || t.plan_code),
    subscriptionStatus: subStatus,
    isReadOnly: Boolean(t.is_read_only) || ['READ_ONLY', 'EXPIRED', 'SUSPENDED'].includes(subStatus),
    isFlagship: Boolean(t.is_flagship),
    isSuspendedOrExpired,
    subscriptionExpiresAt: expiresAtDate ? expiresAtDate.toISOString() : null,
    graceEndsAt: graceEndsDate ? graceEndsDate.toISOString() : null,
    daysUntilExpiry,
    suspendedReason: t.suspended_reason || null,
    enabledModules: t.is_flagship
      ? Array.from(new Set([...enabledModules, 'dashboard', 'billing', 'website', 'cms', 'users', 'records', 'branches', 'branding', 'enquiries', 'communications', 'api', 'support', 'analytics', 'security', 'projects', 'documents', 'crm']))
      : enabledModules,
    customRestrictions: (p.custom_restrictions && typeof p.custom_restrictions === 'object') ? p.custom_restrictions : {},
    maxFileUploadsMb: Number(p.max_file_uploads_mb ?? 10),
    apiRateLimitPerMin: Number(p.api_rate_limit_per_min ?? 30),
    quotas: {
      users: calcQuota(usedUsers, Number(p.max_users ?? 3)),
      records: calcQuota(usedRecords, Number(p.max_records ?? 250)),
      branches: calcQuota(usedBranches, Number(p.max_branches ?? 1)),
      storageGb: calcQuota(storageUsedGb, Number(p.max_storage_gb ?? 5)),
      apiRequests: calcQuota(usedApi, Number(p.api_requests_monthly ?? 2000)),
      emails: calcQuota(usedEmails, Number(p.emails_monthly ?? 500)),
      whatsappSms: calcQuota(usedSms, Number(p.whatsapp_sms_monthly ?? 100)),
      aiCredits: calcQuota(usedCredits, Number(p.ai_credits_monthly ?? 100)),
    },
  };
}

export interface EnforcementCheckResult {
  allowed: boolean;
  statusCode: number;
  code?: string;
  error?: string;
  snapshot?: TenantEntitlementSnapshot;
}

export async function assertTenantModuleAccess(
  tenantId: number,
  moduleSlug: string,
  options?: { allowWhenSuspended?: boolean }
): Promise<EnforcementCheckResult> {
  const snap = await getTenantEntitlementsAndUsage(tenantId);
  if (!snap) {
    return { allowed: false, statusCode: 404, code: 'TENANT_NOT_FOUND', error: 'Tenant workspace not found.' };
  }
  const mod = moduleSlug.toLowerCase();
  const alwaysAllowed = ['dashboard', 'billing', 'support', 'security', 'notifications'];
  if (!options?.allowWhenSuspended && snap.isSuspendedOrExpired && !alwaysAllowed.includes(mod)) {
    return {
      allowed: false,
      statusCode: 402,
      code: `SUBSCRIPTION_${snap.subscriptionStatus}`,
      error: `Your subscription is currently ${snap.subscriptionStatus.replace(/_/g, ' ')}. Please renew or complete payment verification in Billing to restore access.`,
      snapshot: snap,
    };
  }
  if (!snap.isFlagship && !alwaysAllowed.includes(mod) && !snap.enabledModules.includes(mod)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'MODULE_NOT_IN_PLAN',
      error: `The "${moduleSlug}" module is not included in your current ${snap.planName} plan. Upgrade your subscription to unlock it.`,
      snapshot: snap,
    };
  }
  return { allowed: true, statusCode: 200, snapshot: snap };
}

export async function assertTenantWritable(tenantId: number): Promise<EnforcementCheckResult> {
  const snap = await getTenantEntitlementsAndUsage(tenantId);
  if (!snap) {
    return { allowed: false, statusCode: 404, code: 'TENANT_NOT_FOUND', error: 'Tenant workspace not found.' };
  }
  if (snap.isFlagship) return { allowed: true, statusCode: 200, snapshot: snap };
  if (snap.subscriptionStatus === 'PENDING_APPROVAL') {
    return {
      allowed: false,
      statusCode: 402,
      code: 'SUBSCRIPTION_PENDING_APPROVAL',
      error: 'Your tenant subscription is awaiting payment verification. Editing is unlocked once your payment is verified.',
      snapshot: snap,
    };
  }
  if (snap.isReadOnly || snap.isSuspendedOrExpired) {
    return {
      allowed: false,
      statusCode: 402,
      code: `SUBSCRIPTION_${snap.subscriptionStatus}`,
      error: `Your workspace is in ${snap.subscriptionStatus.replace(/_/g, ' ')} mode. You can still view records, export data, and renew in Billing.`,
      snapshot: snap,
    };
  }
  return { allowed: true, statusCode: 200, snapshot: snap };
}

export async function assertTenantQuota(
  tenantId: number,
  metric: QuotaMetric,
  delta = 1
): Promise<EnforcementCheckResult> {
  const snap = await getTenantEntitlementsAndUsage(tenantId);
  if (!snap) {
    return { allowed: false, statusCode: 404, code: 'TENANT_NOT_FOUND', error: 'Tenant workspace not found.' };
  }
  if (snap.isFlagship) return { allowed: true, statusCode: 200, snapshot: snap };

  if (snap.isSuspendedOrExpired && metric !== 'emails') {
    return {
      allowed: false,
      statusCode: 402,
      code: `SUBSCRIPTION_${snap.subscriptionStatus}`,
      error: `Subscription is ${snap.subscriptionStatus.replace(/_/g, ' ')}. Renew in Billing to resume this action.`,
      snapshot: snap,
    };
  }

  let q: QuotaSummaryItem;
  let label: string;
  switch (metric) {
    case 'users': q = snap.quotas.users; label = 'staff/user accounts'; break;
    case 'records': q = snap.quotas.records; label = 'records'; break;
    case 'branches': q = snap.quotas.branches; label = 'branches/locations'; break;
    case 'storage_bytes':
      q = snap.quotas.storageGb;
      label = 'storage (GB)';
      delta = delta / (1024 * 1024 * 1024);
      break;
    case 'api_requests': q = snap.quotas.apiRequests; label = 'monthly API requests'; break;
    case 'emails': q = snap.quotas.emails; label = 'monthly emails'; break;
    case 'whatsapp_sms': q = snap.quotas.whatsappSms; label = 'monthly SMS/WhatsApp messages'; break;
    default:
      return { allowed: true, statusCode: 200, snapshot: snap };
  }

  if (q.limit >= 0 && q.used + delta > q.limit) {
    await createTenantNotification(tenantId, {
      category: 'QUOTA',
      severity: 'CRITICAL',
      title: `Quota Exhausted: ${label}`,
      message: `Your ${snap.planName} plan limit (${q.limit} ${label}) has been reached. Upgrade your plan in Billing to continue.`,
    }).catch(() => {});
    return {
      allowed: false,
      statusCode: 429,
      code: 'QUOTA_EXCEEDED',
      error: `Plan limit reached: your ${snap.planName} plan allows up to ${q.limit} ${label}. Upgrade your subscription to increase this quota.`,
      snapshot: snap,
    };
  }

  // Soft warning check (non-blocking)
  if (q.limit > 0) {
    const policy = await getLifecyclePolicy();
    const nextPct = Math.round(((q.used + delta) / q.limit) * 100);
    if (nextPct >= policy.quotaWarningThresholdPct && q.pct < policy.quotaWarningThresholdPct) {
      await createTenantNotification(tenantId, {
        category: 'QUOTA',
        severity: 'WARNING',
        title: `Approaching Quota Limit: ${label} (${nextPct}%)`,
        message: `You have used ${Math.round((q.used + delta) * 100) / 100} of ${q.limit} ${label} on your ${snap.planName} plan.`,
      }).catch(() => {});
      if (snap.tenantEmail) {
        sendLoggedEmail({
          tenantId,
          category: 'QUOTA_WARNING',
          to: snap.tenantEmail,
          subject: `[${snap.tenantName}] Approaching ${label} limit (${nextPct}%)`,
          text: `Your ${snap.planName} plan has reached ${nextPct}% of its ${label} quota (${q.used + delta}/${q.limit}).`,
          html: buildTenantBrandedEmailHtml({
            brand: { businessName: snap.tenantName, contactEmail: snap.tenantEmail },
            title: `Approaching ${label} Limit`,
            badge: `QUOTA ALERT • ${nextPct}% USED`,
            recipientName: snap.tenantName,
            leadParagraph: `Your ${snap.planName} subscription is approaching its monthly limit for ${label}.`,
            sectionsHtml: `<p style="font-size:14px;color:#334155;">Current usage: <strong>${Math.round((q.used + delta) * 100) / 100} / ${q.limit} ${label}</strong>. Upgrade your plan anytime to avoid service interruption.</p>`,
          }),
        }).catch(() => {});
      }
    }
  }

  return { allowed: true, statusCode: 200, snapshot: snap };
}

/**
 * Atomic transactional restoration after verified payment or authorized Super Admin approval.
 * Never deletes data; restores access, extends expiration, and re-enables suspended API keys.
 */
export async function restoreTenantAfterVerifiedPayment(
  client: any,
  params: {
    tenantId: number;
    planCode: string;
    billingCycle: 'MONTHLY' | 'ANNUAL' | string;
    confirmedBy: string;
    subscriptionId?: number | null;
    invoiceId?: number | null;
    amount?: number;
    currency?: string;
    paymentReference?: string | null;
  }
): Promise<{ tenant: any; newExpiresAt: Date }> {
  const policy = await getLifecyclePolicy(client);
  const planRes = await client.query(`SELECT * FROM plans WHERE UPPER(code) = UPPER($1) LIMIT 1`, [params.planCode]);
  const plan = planRes.rows[0];
  const cycleDays = String(params.billingCycle).toUpperCase() === 'ANNUAL'
    ? 365
    : Number(plan?.billing_cycle_days || 30);
  const graceDays = Number(plan?.grace_period_days ?? policy.gracePeriodDays ?? 7);
  const planCredits = Number(plan?.ai_credits_monthly || 100);
  const apiMonthlyQuota = Number(plan?.api_requests_monthly ?? 0);
  const apiRateLimit = Number(plan?.api_rate_limit_per_min ?? 60);

  const curRes = await client.query(`SELECT * FROM tenants WHERE id = $1 FOR UPDATE`, [params.tenantId]);
  const cur = curRes.rows[0];
  if (!cur) throw new Error('Tenant not found during restoration.');

  // Extend from current expiration if still in the future; otherwise start from NOW()
  const baseMs = cur.subscription_expires_at && new Date(cur.subscription_expires_at).getTime() > Date.now()
    ? new Date(cur.subscription_expires_at).getTime()
    : Date.now();
  const newExpiresAt = new Date(baseMs + cycleDays * 86400000);
  const newGraceEndsAt = new Date(newExpiresAt.getTime() + graceDays * 86400000);

  const updTenant = await client.query(
    `UPDATE tenants
     SET status = 'ACTIVE',
         subscription_status = 'ACTIVE',
         publish_status = CASE WHEN publish_status = 'DRAFT' THEN 'PUBLISHED' ELSE publish_status END,
         is_read_only = FALSE,
         suspended_reason = NULL,
         suspended_at = NULL,
         plan_code = $1,
         subscription_expires_at = $2,
         grace_ends_at = $3,
         ai_credits_balance = GREATEST(ai_credits_balance, $4),
         last_expiry_notified_at = NULL,
         last_quota_notified_at = NULL,
         updated_at = NOW()
     WHERE id = $5
     RETURNING *`,
    [String(params.planCode).toUpperCase(), newExpiresAt, newGraceEndsAt, planCredits, params.tenantId]
  );

  // Restore linked subscription record
  if (params.subscriptionId) {
    await client.query(
      `UPDATE subscriptions
       SET status = 'ACTIVE', confirmed_at = NOW(), confirmed_by = $1, renewal_date = $2, updated_at = NOW()
       WHERE id = $3`,
      [params.confirmedBy, newExpiresAt, params.subscriptionId]
    );
  }

  // Mark linked invoice PAID
  if (params.invoiceId) {
    await client.query(
      `UPDATE tenant_invoices
       SET status = 'PAID', paid_at = NOW(), verified_by = $1, period_start = NOW(), period_end = $2, updated_at = NOW()
       WHERE id = $3`,
      [params.confirmedBy, newExpiresAt, params.invoiceId]
    );
  } else if (params.subscriptionId) {
    await client.query(
      `UPDATE tenant_invoices
       SET status = 'PAID', paid_at = NOW(), verified_by = $1, period_start = NOW(), period_end = $2, updated_at = NOW()
       WHERE subscription_id = $3`,
      [params.confirmedBy, newExpiresAt, params.subscriptionId]
    ).catch(() => {});
  }

  // Restore suspended API entitlements & API keys linked to this tenant
  if (policy.autoRestoreOnPayment) {
    await client.query(
      `UPDATE api_entitlements
       SET status = 'ACTIVE',
           monthly_quota = CASE WHEN $1 = -1 THEN -1 ELSE GREATEST(monthly_quota, $1) END,
           rate_limit_per_minute = GREATEST(rate_limit_per_minute, $2),
           expires_at = $3,
           updated_at = NOW()
       WHERE tenant_id = $4 AND status IN ('SUSPENDED','EXPIRED','QUOTA_EXHAUSTED')`,
      [apiMonthlyQuota, apiRateLimit, newExpiresAt, params.tenantId]
    ).catch(() => {});

    await client.query(
      `UPDATE api_keys
       SET status = 'ACTIVE', expires_at = $1, updated_at = NOW()
       WHERE tenant_id = $2 AND status IN ('SUSPENDED','EXPIRED')`,
      [newExpiresAt, params.tenantId]
    ).catch(() => {});
  }

  await createTenantNotification(
    params.tenantId,
    {
      category: 'BILLING',
      severity: 'SUCCESS',
      title: 'Subscription Verified & Services Restored',
      message: `Your ${params.planCode} (${params.billingCycle}) subscription is active until ${newExpiresAt.toISOString().slice(0, 10)}. All eligible modules and API credentials are active.`,
      actionUrl: '/tenant-portal?tab=billing',
    },
    client
  );

  return { tenant: updTenant.rows[0], newExpiresAt };
}

/**
 * Periodic lifecycle enforcement sweep:
 *  - Sends pre-expiry notifications via SMTP + in-app
 *  - Moves expired active tenants into GRACE_PERIOD
 *  - Moves past-grace tenants into READ_ONLY or SUSPENDED (never deletes data!)
 *  - Suspends expired API keys and entitlements
 */
export async function runLifecycleSweep(): Promise<{
  checkedTenants: number;
  warned: number;
  movedToGrace: number;
  suspendedOrReadOnly: number;
  apiSuspended: number;
}> {
  const activePool = pool || getOrInitPool();
  if (!activePool) {
    return { checkedTenants: 0, warned: 0, movedToGrace: 0, suspendedOrReadOnly: 0, apiSuspended: 0 };
  }
  await ensureSaasTables();
  await ensureApiPlatformTables().catch(() => {});
  const policy = await getLifecyclePolicy(activePool);

  const res = await activePool.query(
    `SELECT * FROM tenants WHERE is_flagship = FALSE AND status <> 'PENDING_APPROVAL'`
  );

  const now = Date.now();
  let warned = 0;
  let movedToGrace = 0;
  let suspendedOrReadOnly = 0;
  let apiSuspended = 0;

  for (const t of res.rows) {
    if (!t.subscription_expires_at) continue;
    const expMs = new Date(t.subscription_expires_at).getTime();
    const graceMs = t.grace_ends_at
      ? new Date(t.grace_ends_at).getTime()
      : expMs + policy.gracePeriodDays * 86400000;
    const daysLeft = Math.ceil((expMs - now) / 86400000);

    // 1. Pre-expiry warning
    if (
      daysLeft > 0 &&
      policy.warningDaysBeforeExpiry.includes(daysLeft) &&
      (!t.last_expiry_notified_at || now - new Date(t.last_expiry_notified_at).getTime() > 20 * 3600 * 1000)
    ) {
      await activePool.query(`UPDATE tenants SET last_expiry_notified_at = NOW() WHERE id = $1`, [t.id]);
      await createTenantNotification(t.id, {
        category: 'EXPIRY',
        severity: 'WARNING',
        title: `Subscription Expires in ${daysLeft} Day${daysLeft === 1 ? '' : 's'}`,
        message: `Renew your ${t.plan_code} plan before ${new Date(expMs).toISOString().slice(0, 10)} to avoid entering grace period or read-only mode.`,
      });
      if (t.email) {
        sendLoggedEmail({
          tenantId: t.id,
          category: 'EXPIRY_WARNING',
          to: t.email,
          subject: `[${t.name}] Subscription renews in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
          text: `Your ${t.plan_code} subscription expires on ${new Date(expMs).toISOString().slice(0, 10)}. Please renew in your Tenant Portal.`,
          html: buildTenantBrandedEmailHtml({
            brand: { businessName: t.name, contactEmail: t.email },
            title: `Subscription Expiring in ${daysLeft} Day${daysLeft === 1 ? '' : 's'}`,
            badge: 'RENEWAL REMINDER',
            recipientName: t.name,
            leadParagraph: `Your ${t.plan_code} subscription expires on ${new Date(expMs).toISOString().slice(0, 10)}. Renew early so your website and API services continue uninterrupted.`,
            sectionsHtml: `<p style="font-size:13px;color:#334155;">No data is ever deleted on expiration. After a ${policy.gracePeriodDays}-day grace period, editing and API services pause until renewal is verified.</p>`,
          }),
        }).catch(() => {});
      }
      warned++;
    }

    // 2. Expired -> GRACE_PERIOD
    if (expMs <= now && graceMs > now && t.subscription_status === 'ACTIVE') {
      await activePool.query(
        `UPDATE tenants SET subscription_status = 'GRACE_PERIOD', grace_ends_at = $1, updated_at = NOW() WHERE id = $2`,
        [new Date(graceMs), t.id]
      );
      await createTenantNotification(t.id, {
        category: 'EXPIRY',
        severity: 'WARNING',
        title: 'Subscription Expired — Grace Period Active',
        message: `Your plan expired on ${new Date(expMs).toISOString().slice(0, 10)}. You have until ${new Date(graceMs).toISOString().slice(0, 10)} to renew before services pause.`,
      });
      movedToGrace++;
    }

    // 3. Past Grace -> READ_ONLY or SUSPENDED (never deletes data!)
    if (policy.autoSuspendOnExpiry && graceMs <= now && !['READ_ONLY', 'SUSPENDED'].includes(t.subscription_status)) {
      const nextStatus = policy.readOnlyOnExpiry ? 'READ_ONLY' : 'SUSPENDED';
      await activePool.query(
        `UPDATE tenants
         SET subscription_status = $1,
             is_read_only = TRUE,
             suspended_reason = 'Subscription expired beyond grace period',
             suspended_at = NOW(),
             updated_at = NOW()
         WHERE id = $2`,
        [nextStatus, t.id]
      );
      if (policy.enforceApiSuspensionOnExpiry) {
        const kRes = await activePool.query(
          `UPDATE api_keys SET status = 'SUSPENDED', updated_at = NOW() WHERE tenant_id = $1 AND status = 'ACTIVE'`,
          [t.id]
        ).catch(() => ({ rowCount: 0 }));
        await activePool.query(
          `UPDATE api_entitlements SET status = 'SUSPENDED', updated_at = NOW() WHERE tenant_id = $1 AND status = 'ACTIVE'`,
          [t.id]
        ).catch(() => {});
        apiSuspended += Number(kRes.rowCount || 0);
      }
      await createTenantNotification(t.id, {
        category: 'SUSPENSION',
        severity: 'CRITICAL',
        title: `Workspace Placed in ${nextStatus.replace(/_/g, ' ')} Mode`,
        message: 'Your subscription expired. All records are safely preserved. Visit Billing to renew and automatically restore full access.',
      });
      if (t.email) {
        sendLoggedEmail({
          tenantId: t.id,
          category: 'SUBSCRIPTION_SUSPENDED',
          to: t.email,
          subject: `[${t.name}] Action Required — Subscription Expired`,
          text: `Your ${t.plan_code} subscription has passed its grace period. Your data is preserved. Renew in Billing to restore all services immediately.`,
          html: buildTenantBrandedEmailHtml({
            brand: { businessName: t.name, contactEmail: t.email },
            title: 'Subscription Expired — Renew to Restore Access',
            badge: nextStatus.replace(/_/g, ' '),
            recipientName: t.name,
            leadParagraph: 'Your subscription has passed its grace period. Editing and API access are paused while your data remains safely preserved.',
            sectionsHtml: `<p style="font-size:13px;color:#334155;">Sign in to your Tenant Portal and open <strong>Billing & Renewals</strong> to complete renewal and automatically restore all services.</p>`,
          }),
        }).catch(() => {});
      }
      await activePool.query(
        `INSERT INTO platform_audit_logs (tenant_id, user_id, user_email, action, resource_type, resource_id, metadata)
         VALUES ($1, 'system', $2, 'AUTO_SUSPENDED_EXPIRED', 'SAAS_TENANT', $3, $4::jsonb)`,
        [t.id, SMTP_CANONICAL_USER, String(t.id), JSON.stringify({ nextStatus, expiredAt: t.subscription_expires_at })]
      ).catch(() => {});
      suspendedOrReadOnly++;
    }
  }

  // Also suspend expired standalone API entitlements/keys
  if (policy.enforceApiSuspensionOnExpiry) {
    const expApi = await activePool.query(
      `UPDATE api_entitlements SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at <= NOW()`
    ).catch(() => ({ rowCount: 0 }));
    const expKeys = await activePool.query(
      `UPDATE api_keys SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at <= NOW()`
    ).catch(() => ({ rowCount: 0 }));
    apiSuspended += Number(expApi.rowCount || 0) + Number(expKeys.rowCount || 0);
  }

  return {
    checkedTenants: res.rows.length,
    warned,
    movedToGrace,
    suspendedOrReadOnly,
    apiSuspended,
  };
}

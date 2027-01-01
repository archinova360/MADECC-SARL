import dns from 'dns/promises';
import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureEnterpriseAuthTables } from '../../db/ensureEnterpriseAuthTables.ts';
import { hashTokenSha256 } from './passwordService.ts';

export interface PortalDefinition {
  slug: string;
  label: string;
  path: string;
  requiredPermission: string;
  description: string;
}

export const ENTERPRISE_PORTALS: PortalDefinition[] = [
  { slug: 'admin', label: 'Super Admin & Control Center', path: '/enterprise-control', requiredPermission: 'platform:manage', description: 'Ownership, identity, RBAC, domains, security, and platform settings.' },
  { slug: 'hr', label: 'Human Resources Portal', path: '/portal/hr', requiredPermission: 'hr:access', description: 'Staff records, recruitment, attendance, leave, and performance.' },
  { slug: 'finance', label: 'Finance & Accounting Portal', path: '/portal/finance', requiredPermission: 'finance:access', description: 'Expenses, invoices, receipts, budgets, and financial reports.' },
  { slug: 'projects', label: 'Project Management Portal', path: '/portal/projects', requiredPermission: 'projects:access', description: 'Project tracking, assignments, schedules, and documentation.' },
  { slug: 'construction', label: 'Construction Management Portal', path: '/portal/construction', requiredPermission: 'construction:access', description: 'Site activities, inspections, schedules, and field reports.' },
  { slug: 'procurement', label: 'Procurement Portal', path: '/portal/procurement', requiredPermission: 'procurement:access', description: 'Suppliers, purchase requests, orders, and deliveries.' },
  { slug: 'inventory', label: 'Inventory & Logistics Portal', path: '/portal/inventory', requiredPermission: 'inventory:access', description: 'Warehouse stock, equipment, and material deliveries.' },
  { slug: 'real-estate', label: 'Real Estate Portal', path: '/portal/real-estate', requiredPermission: 'real_estate:access', description: 'Properties, listings, inquiries, and transactions.' },
  { slug: 'marketing', label: 'Marketing & Content Portal', path: '/portal/marketing', requiredPermission: 'marketing:access', description: 'Campaigns, blog/CMS content, social links, and analytics.' },
  { slug: 'support', label: 'Customer Support Portal', path: '/portal/support', requiredPermission: 'support:access', description: 'Customer inquiries, appointments, tickets, and resolutions.' },
  { slug: 'it', label: 'IT & Infrastructure Portal', path: '/portal/it', requiredPermission: 'it:manage', description: 'Database health, encryption, integrations, and domain status.' },
  { slug: 'staff', label: 'Staff Workspace', path: '/portal/staff', requiredPermission: 'staff:self', description: 'Profile, announcements, notifications, and assigned tasks.' },
  { slug: 'client-portal', label: 'Client Portal', path: '/client-portal', requiredPermission: 'client:portal', description: 'Client project progress, documents, and invoices.' },
];

export function normalizeHostname(raw?: string | null): string {
  if (!raw) return '';
  let value = String(raw).trim().toLowerCase();
  if (value.startsWith('http://') || value.startsWith('https://')) {
    try {
      value = new URL(value).hostname.toLowerCase();
    } catch {
      return '';
    }
  }
  // Strip port if present
  value = value.split(':')[0].trim().replace(/\.$/, '');
  if (!value || value.length > 253 || !/^[a-z0-9.-]+$/.test(value)) return '';
  return value;
}

export function getRequestHostname(headers: Record<string, any>): string {
  const fwdHost = typeof headers['x-forwarded-host'] === 'string' ? headers['x-forwarded-host'].split(',')[0] : '';
  const host = typeof headers.host === 'string' ? headers.host : '';
  return normalizeHostname(fwdHost || host);
}

export function getRequestOrigin(req: { protocol?: string; secure?: boolean; headers: Record<string, any> }): string {
  const host = getRequestHostname(req.headers);
  const protoHeader = typeof req.headers['x-forwarded-proto'] === 'string' ? req.headers['x-forwarded-proto'].split(',')[0].trim() : '';
  const proto = protoHeader === 'https' || req.secure || process.env.NODE_ENV === 'production' ? 'https' : (req.protocol || 'http');
  if (host) return `${proto}://${host}`;
  const envOrigin = (process.env.PUBLIC_APP_URL || process.env.APP_URL || process.env.URL || '').trim();
  if (envOrigin) {
    try {
      return new URL(envOrigin).origin;
    } catch {
      // fall through
    }
  }
  return 'http://localhost:3000';
}

export function isDomainAllowedByEnv(hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;
  if (normalized === 'localhost' || normalized === '127.0.0.1') return true;
  const envOrigins = [
    process.env.APP_URL,
    process.env.PUBLIC_APP_URL,
    process.env.PRODUCTION_URL,
    process.env.URL,
    process.env.VITE_PUBLIC_SITE_URL,
    ...(process.env.ALLOWED_EXTRA_ORIGINS || '').split(','),
  ];
  for (const raw of envOrigins) {
    const h = normalizeHostname(raw);
    if (h && (normalized === h || normalized.endsWith(`.${h}`))) return true;
  }
  if (normalized.endsWith('.run.app') || normalized.endsWith('.netlify.app') || normalized.endsWith('.vercel.app')) {
    return true;
  }
  return false;
}

export async function isRegisteredActiveDomain(hostname: string): Promise<boolean> {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;
  if (isDomainAllowedByEnv(normalized)) return true;

  const activePool = pool || getOrInitPool();
  if (!activePool) return false;
  try {
    await ensureEnterpriseAuthTables();
    const res = await activePool.query(
      `SELECT is_active FROM domain_settings WHERE LOWER(domain) = $1 LIMIT 1;`,
      [normalized]
    );
    if (res.rows[0]?.is_active === true) return true;

    const tdCheck = await activePool.query(
      `SELECT status FROM tenant_domains WHERE LOWER(domain) = $1 LIMIT 1;`,
      [normalized]
    );
    return tdCheck.rows[0]?.status === 'ACTIVE';
  } catch {
    return false;
  }
}

export async function validateRedirectUri(rawUri: string | undefined | null, fallbackOrigin: string): Promise<string | null> {
  if (!rawUri || typeof rawUri !== 'string') return fallbackOrigin;
  const trimmed = rawUri.trim();
  if (!trimmed) return fallbackOrigin;

  // Relative same-origin path
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return `${fallbackOrigin}${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return null;
    }
    const allowed = await isRegisteredActiveDomain(parsed.hostname);
    return allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export async function resolveDomainContextFromHost(hostname: string) {
  const normalized = normalizeHostname(hostname);
  const activePool = pool || getOrInitPool();
  if (!activePool || !normalized) {
    return {
      domain: normalized || 'default',
      tenantId: null as number | null,
      isRegistered: false,
      isPrimary: false,
      isActive: true,
      defaultPortalSlug: 'home',
      redirectToDomain: null as string | null,
      requireHttps: true,
      siteName: 'MADECC GROUP',
      tagline: 'Engineering, Construction & Digital Solutions',
      logoUrl: '/logo.webp',
      faviconUrl: '/favicon.ico',
      brandPrimaryColor: '#f59e0b',
      brandBgColor: '#0a0a0b',
      seoTitle: '',
      seoDescription: '',
      emailSenderName: 'MADECC GROUP',
      emailSenderAddress: '',
      ga4MeasurementId: '',
      adsensePublisherId: '',
      publicContent: {} as Record<string, any>,
    };
  }

  await ensureEnterpriseAuthTables();
  try {
    const res = await activePool.query(
      `SELECT ds.*, t.name AS tenant_name, t.slug AS tenant_slug
       FROM domain_settings ds
       LEFT JOIN tenants t ON t.id = ds.tenant_id
       WHERE LOWER(ds.domain) = $1
       LIMIT 1;`,
      [normalized]
    );
    const row = res.rows[0];
    if (row) {
      return {
        domainId: Number(row.id),
        domain: String(row.domain),
        tenantId: row.tenant_id !== null ? Number(row.tenant_id) : null,
        tenantName: row.tenant_name || null,
        tenantSlug: row.tenant_slug || null,
        isRegistered: true,
        isPrimary: Boolean(row.is_primary),
        isActive: Boolean(row.is_active),
        defaultPortalSlug: String(row.default_portal_slug || 'home'),
        redirectToDomain: row.redirect_to_domain || null,
        requireHttps: Boolean(row.require_https),
        sslStatus: String(row.ssl_status || 'UNKNOWN'),
        siteName: String(row.site_name || 'MADECC GROUP'),
        tagline: String(row.tagline || ''),
        logoUrl: String(row.logo_url || '/logo.webp'),
        faviconUrl: String(row.favicon_url || '/favicon.ico'),
        brandPrimaryColor: String(row.brand_primary_color || '#f59e0b'),
        brandBgColor: String(row.brand_bg_color || '#0a0a0b'),
        seoTitle: String(row.seo_title || ''),
        seoDescription: String(row.seo_description || ''),
        emailSenderName: String(row.email_sender_name || 'MADECC GROUP'),
        emailSenderAddress: String(row.email_sender_address || ''),
        ga4MeasurementId: String(row.ga4_measurement_id || ''),
        adsensePublisherId: String(row.adsense_publisher_id || ''),
        publicContent: (row.public_content_json && typeof row.public_content_json === 'object') ? row.public_content_json : {},
      };
    }
  } catch (err) {
    console.warn('[DOMAIN_CONTEXT_RESOLVE_WARN]', err);
  }

  return {
    domain: normalized,
    tenantId: null as number | null,
    isRegistered: false,
    isPrimary: false,
    isActive: true,
    defaultPortalSlug: 'home',
    redirectToDomain: null as string | null,
    requireHttps: true,
    siteName: 'MADECC GROUP',
    tagline: 'Engineering, Construction & Digital Solutions',
    logoUrl: '/logo.webp',
    faviconUrl: '/favicon.ico',
    brandPrimaryColor: '#f59e0b',
    brandBgColor: '#0a0a0b',
    seoTitle: '',
    seoDescription: '',
    emailSenderName: 'MADECC GROUP',
    emailSenderAddress: '',
    ga4MeasurementId: '',
    adsensePublisherId: '',
    publicContent: {} as Record<string, any>,
  };
}

export interface ResolvedUserAccess {
  roles: { id: number; slug: string; name: string; portalSlug: string; department: string; isPrimary: boolean; tenantId: number | null }[];
  permissions: string[];
  primaryPortalSlug: string;
  primaryPortalPath: string;
  availablePortals: PortalDefinition[];
  isSuperAdmin: boolean;
}

export function resolvePortalsFromPermissions(
  roles: { slug: string; portalSlug: string; isPrimary: boolean }[],
  permissionSet: Set<string>
): { primaryPortalSlug: string; primaryPortalPath: string; availablePortals: PortalDefinition[] } {
  const isSuper = roles.some((r) => r.slug === 'super_admin') || permissionSet.has('platform:manage');
  const available = isSuper
    ? ENTERPRISE_PORTALS
    : ENTERPRISE_PORTALS.filter((p) => permissionSet.has(p.requiredPermission));

  const primaryRole = roles.find((r) => r.isPrimary) || roles[0];
  let primaryPortal = available.find((p) => p.slug === primaryRole?.portalSlug) || available[0];
  if (!primaryPortal) {
    primaryPortal = ENTERPRISE_PORTALS.find((p) => p.slug === 'staff')!;
  }
  return {
    primaryPortalSlug: primaryPortal.slug,
    primaryPortalPath: primaryPortal.path,
    availablePortals: available.length > 0 ? available : [primaryPortal],
  };
}

export async function resolveUserRolesAndPermissions(userId: number, legacyRole?: string, legacyAdminRole?: string | null): Promise<ResolvedUserAccess> {
  const activePool = pool || getOrInitPool();
  if (!activePool) {
    return {
      roles: [],
      permissions: [],
      primaryPortalSlug: legacyRole === 'admin' ? 'admin' : 'staff',
      primaryPortalPath: legacyRole === 'admin' ? '/enterprise-control' : '/portal/staff',
      availablePortals: legacyRole === 'admin' ? ENTERPRISE_PORTALS : [ENTERPRISE_PORTALS.find((p) => p.slug === 'staff')!],
      isSuperAdmin: legacyRole === 'admin' && legacyAdminRole === 'SUPER_ADMIN',
    };
  }

  await ensureEnterpriseAuthTables();
  const roleRes = await activePool.query(
    `SELECT r.id, r.slug, r.name, r.portal_slug, r.department, ur.is_primary, ur.tenant_id
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = $1 AND r.is_active = TRUE
     ORDER BY ur.is_primary DESC, r.id ASC;`,
    [userId]
  );

  const roles = roleRes.rows.map((r: any) => ({
    id: Number(r.id),
    slug: String(r.slug),
    name: String(r.name),
    portalSlug: String(r.portal_slug || 'staff'),
    department: String(r.department || 'General'),
    isPrimary: Boolean(r.is_primary),
    tenantId: r.tenant_id !== null ? Number(r.tenant_id) : null,
  }));

  const permSet = new Set<string>();
  if (roles.length > 0) {
    const roleIds = roles.map((r) => r.id);
    const rpRes = await activePool.query(
      `SELECT DISTINCT p.code
       FROM role_permissions rp
       INNER JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = ANY($1::int[]);`,
      [roleIds]
    );
    for (const row of rpRes.rows) permSet.add(String(row.code));
  }

  const upRes = await activePool.query(
    `SELECT p.code, up.effect
     FROM user_permissions up
     INNER JOIN permissions p ON p.id = up.permission_id
     WHERE up.user_id = $1;`,
    [userId]
  );
  for (const row of upRes.rows) {
    if (row.effect === 'DENY') permSet.delete(String(row.code));
    else permSet.add(String(row.code));
  }

  // Compatibility bridge for pre-existing primary admin row in users table
  const isLegacySuperAdmin = legacyRole === 'admin' && legacyAdminRole === 'SUPER_ADMIN';
  const isSuperAdmin = roles.some((r) => r.slug === 'super_admin') || isLegacySuperAdmin;
  if (isSuperAdmin) {
    for (const p of ENTERPRISE_PORTALS) permSet.add(p.requiredPermission);
    permSet.add('ownership:manage');
    permSet.add('platform:manage');
    permSet.add('roles:manage');
    permSet.add('domains:manage');
    permSet.add('staff:manage');
    permSet.add('audit:view');
    permSet.add('sessions:revoke');
  }

  const portalInfo = resolvePortalsFromPermissions(
    roles.length > 0
      ? roles
      : isSuperAdmin
        ? [{ slug: 'super_admin', portalSlug: 'admin', isPrimary: true }]
        : [{ slug: 'general_staff', portalSlug: 'staff', isPrimary: true }],
    permSet
  );

  return {
    roles,
    permissions: Array.from(permSet).sort(),
    ...portalInfo,
    isSuperAdmin,
  };
}

export async function recordLoginAudit(entry: {
  userId?: number | null;
  email?: string | null;
  action: string;
  status: 'SUCCESS' | 'FAILED' | 'BLOCKED' | 'INFO';
  domain?: string | null;
  tenantId?: number | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  details: string;
}): Promise<void> {
  const activePool = pool || getOrInitPool();
  if (!activePool) return;
  try {
    await ensureEnterpriseAuthTables();
    await activePool.query(
      `INSERT INTO login_audit_logs (user_id, email, action, status, domain, tenant_id, ip_address, user_agent, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        entry.userId ?? null,
        entry.email ? entry.email.toLowerCase().trim() : null,
        entry.action,
        entry.status,
        entry.domain || null,
        entry.tenantId ?? null,
        (entry.ipAddress || '').slice(0, 100) || null,
        (entry.userAgent || '').slice(0, 250) || null,
        entry.details.slice(0, 1000),
      ]
    );
  } catch (err) {
    console.warn('[LOGIN_AUDIT_WRITE_WARN]', err);
  }
}

export async function verifyDomainDnsTxtRecord(host: string, expectedValue: string): Promise<{
  verified: boolean;
  foundValues: string[];
  error?: string;
}> {
  const cleanHost = normalizeHostname(host);
  if (!cleanHost) return { verified: false, foundValues: [], error: 'Invalid DNS verification hostname.' };
  try {
    const records = await dns.resolveTxt(cleanHost);
    const flattened = records.map((chunks) => chunks.join('').trim());
    const matched = flattened.some((val) => val === expectedValue.trim());
    return {
      verified: matched,
      foundValues: flattened.slice(0, 10),
      error: matched ? undefined : `TXT record found, but value did not match expected token.`,
    };
  } catch (err: any) {
    return {
      verified: false,
      foundValues: [],
      error: err?.code === 'ENOTFOUND' || err?.code === 'ENODATA'
        ? `No TXT record found at ${cleanHost}. Add the TXT record at your DNS provider and retry after propagation.`
        : `DNS lookup failed: ${err?.message || 'Unknown error'}`,
    };
  }
}

export function getBootstrapSecret(): string | null {
  const raw = (process.env.SUPER_ADMIN_BOOTSTRAP_TOKEN || process.env.ADMIN_ACCESS_KEY || '').trim();
  if (!raw || raw.length < 16 || raw.toLowerCase().startsWith('your_') || raw.toLowerCase().includes('change_me')) {
    return null;
  }
  return raw;
}

export function getSuperAdminTempPassword(): string | null {
  const raw = (process.env.SUPER_ADMIN_TEMP_PASSWORD || '').trim();
  const lower = raw.toLowerCase();
  if (
    !raw ||
    raw.length < 12 ||
    lower.startsWith('your_') ||
    lower.includes('change_me') ||
    lower.includes('placeholder') ||
    lower.includes('example')
  ) {
    return null;
  }
  return raw;
}

export function hashForStorage(value: string): string {
  return hashTokenSha256(value);
}

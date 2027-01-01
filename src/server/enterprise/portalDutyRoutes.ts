import express from 'express';
import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureEnterpriseAuthTables } from '../../db/ensureEnterpriseAuthTables.ts';
import { ensurePortalDutyTables } from '../../db/ensurePortalDutyTables.ts';
import { isAuthorizedAdminEmail } from '../../middleware/auth.ts';
import { isCloudinaryConfigured, isSupabaseConfigured } from '../storageService.ts';
import {
  ENTERPRISE_PORTALS,
  getRequestHostname,
  recordLoginAudit,
} from './enterpriseIdentityService.ts';
import {
  AuthenticatedEnterpriseUser,
  requireNeonAuth,
  requireSameOriginOrHeader,
} from './enterpriseAuthRoutes.ts';
import {
  DUTY_POSTS,
  DutyCadence,
  getCurrentPeriodKey,
  getDutyPost,
} from '../../shared/dutyPosts.ts';

const VALID_STATUSES = new Set(['OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE']);
const VALID_PRIORITIES = new Set(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const VALID_CADENCES = new Set<DutyCadence>(['DAILY', 'WEEKLY', 'MONTHLY']);
const VALID_ANNOUNCEMENT_PRIORITIES = new Set(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

function isSmtpConfigured(): boolean {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  return Boolean(host && user && pass && !pass.toLowerCase().startsWith('your_'));
}

function hasPortalAccess(user: AuthenticatedEnterpriseUser, portalSlug: string): boolean {
  const portalDef = ENTERPRISE_PORTALS.find((p) => p.slug === portalSlug);
  if (!portalDef) return false;
  const isLegacyPrimary = user.role === 'admin' && isAuthorizedAdminEmail(user.email);
  return (
    user.access.isSuperAdmin ||
    isLegacyPrimary ||
    user.access.permissions.includes(portalDef.requiredPermission)
  );
}

function canManagePortal(user: AuthenticatedEnterpriseUser, portalSlug: string): boolean {
  const isLegacyPrimary = user.role === 'admin' && isAuthorizedAdminEmail(user.email);
  if (user.access.isSuperAdmin || isLegacyPrimary || user.access.permissions.includes('platform:manage')) {
    return true;
  }
  if (portalSlug === 'staff') {
    return user.access.permissions.includes('hr:access') || user.access.permissions.includes('staff:manage');
  }
  if (portalSlug === 'client-portal') {
    return (
      user.access.permissions.includes('projects:access') ||
      user.access.permissions.includes('support:access')
    );
  }
  const portalDef = ENTERPRISE_PORTALS.find((p) => p.slug === portalSlug);
  return Boolean(portalDef && user.access.permissions.includes(portalDef.requiredPermission));
}

function canOpenAdminStudio(user: AuthenticatedEnterpriseUser): boolean {
  const isLegacyPrimary = user.role === 'admin' && isAuthorizedAdminEmail(user.email);
  if (user.access.isSuperAdmin || isLegacyPrimary) return true;
  if (user.role === 'admin') return true;
  return user.access.permissions.some((p) =>
    [
      'platform:manage',
      'cms:manage',
      'projects:access',
      'construction:access',
      'finance:access',
      'procurement:access',
      'inventory:access',
      'real_estate:access',
      'marketing:access',
      'support:access',
      'hr:access',
      'it:manage',
    ].includes(p)
  );
}

function parsePositiveInt(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function sanitizeText(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function normalizeDateInput(val: unknown): string | null {
  const s = String(val ?? '').trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const parsed = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return s;
}

async function safeCount(
  activePool: any,
  sqlText: string,
  params: any[] = []
): Promise<number> {
  try {
    const r = await activePool.query(sqlText, params);
    return Number(r.rows[0]?.cnt ?? 0);
  } catch {
    return 0;
  }
}

async function safeRows(
  activePool: any,
  sqlText: string,
  params: any[] = []
): Promise<any[]> {
  try {
    const r = await activePool.query(sqlText, params);
    return r.rows;
  } catch {
    return [];
  }
}

async function getPortalDomainData(
  activePool: any,
  slug: string,
  user: AuthenticatedEnterpriseUser
): Promise<{
  metrics: { label: string; value: string | number; hint?: string }[];
  records: { title: string; subtitle: string; status: string; date?: string }[];
  systemHealth?: Record<string, any>;
}> {
  const metrics: { label: string; value: string | number; hint?: string }[] = [];
  const records: { title: string; subtitle: string; status: string; date?: string }[] = [];

  if (slug === 'admin') {
    const [usersCnt, staffCnt, roleCnt, domCnt, sessCnt] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM users;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_profiles;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM roles WHERE is_active = TRUE;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM domain_settings;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM auth_sessions WHERE is_active = TRUE AND expires_at > NOW();`),
    ]);
    metrics.push(
      { label: 'User Accounts', value: usersCnt, hint: `${staffCnt} staff profiles` },
      { label: 'Active Roles', value: roleCnt, hint: 'Across 13 portals' },
      { label: 'Connected Domains', value: domCnt, hint: `${sessCnt} active sessions` }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT action, email, status, created_at FROM login_audit_logs ORDER BY created_at DESC LIMIT 15;`
    )) {
      records.push({
        title: String(r.action || 'EVENT'),
        subtitle: String(r.email || 'system'),
        status: String(r.status || 'INFO'),
        date: r.created_at,
      });
    }
  } else if (slug === 'hr') {
    const [total, active, pending, rosterCnt, attendanceToday] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_profiles;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_profiles WHERE status = 'ACTIVE';`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_profiles WHERE status = 'PENDING_INVITE';`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM worker_roster;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM worker_attendance WHERE attendance_date = CURRENT_DATE;`),
    ]);
    metrics.push(
      { label: 'Staff Profiles', value: total, hint: `${active} active` },
      { label: 'Pending Invites', value: pending, hint: 'Awaiting activation' },
      { label: 'Field Workforce', value: rosterCnt, hint: `${attendanceToday} logged today` }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT full_name, department, position, status, created_at FROM staff_profiles ORDER BY created_at DESC LIMIT 12;`
    )) {
      records.push({
        title: String(r.full_name || 'Staff Member'),
        subtitle: `${r.department || 'General'} • ${r.position || 'Staff'}`,
        status: String(r.status || 'ACTIVE'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT full_name, trade_category, skill_level, status, created_at FROM worker_roster ORDER BY created_at DESC LIMIT 8;`
    )) {
      records.push({
        title: String(r.full_name || 'Worker'),
        subtitle: `${r.trade_category || 'Trade'} • ${r.skill_level || 'SKILLED'}`,
        status: String(r.status || 'ACTIVE'),
        date: r.created_at,
      });
    }
  } else if (slug === 'finance') {
    const [receipts, invoices, contracts, orders] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM signed_receipts;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM project_invoices;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM signed_contracts;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM sales_orders;`),
    ]);
    metrics.push(
      { label: 'Issued Receipts', value: receipts, hint: `${contracts} signed contracts` },
      { label: 'Project Invoices', value: invoices, hint: 'Client billing ledger' },
      { label: 'Store Orders', value: orders, hint: 'Manuals & digital orders' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT receipt_no, client_name, amount_paid, status, created_at FROM signed_receipts ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: `Receipt ${r.receipt_no || ''}`.trim(),
        subtitle: `${r.client_name || 'Client'} • ${r.amount_paid || 0} XAF`,
        status: String(r.status || 'ISSUED'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT invoice_number, total_amount_xaf, balance_due_xaf, status, issue_date FROM project_invoices ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: `Invoice ${r.invoice_number || ''}`.trim(),
        subtitle: `Total ${r.total_amount_xaf || 0} XAF • Due ${r.balance_due_xaf || 0} XAF`,
        status: String(r.status || 'ISSUED'),
        date: r.issue_date,
      });
    }
  } else if (slug === 'projects') {
    const [projCount, quoteCount, boqCount, updatesCount] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM projects;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM quote_requests;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM boqs;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM project_updates;`),
    ]);
    metrics.push(
      { label: 'Projects', value: projCount, hint: `${updatesCount} site updates` },
      { label: 'Quote Requests', value: quoteCount, hint: 'Incoming estimates' },
      { label: 'BOQ Records', value: boqCount, hint: 'QS schedules' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT title, location, status, created_at FROM projects ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: String(r.title || 'Project'),
        subtitle: String(r.location || 'Cameroon'),
        status: String(r.status || 'active'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT client_name, project_type, status, created_at FROM quote_requests ORDER BY created_at DESC LIMIT 6;`
    )) {
      records.push({
        title: `Quote: ${r.client_name || 'Client'}`,
        subtitle: String(r.project_type || 'Project estimate'),
        status: String(r.status || 'pending'),
        date: r.created_at,
      });
    }
  } else if (slug === 'construction') {
    const [projCount, updateCount, subCount, attToday] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM projects;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM project_updates;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM subcontractors;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM worker_attendance WHERE attendance_date = CURRENT_DATE;`),
    ]);
    metrics.push(
      { label: 'Active Projects', value: projCount, hint: `${updateCount} field reports` },
      { label: 'Subcontractors', value: subCount, hint: 'Approved partners' },
      { label: 'Attendance Today', value: attToday, hint: 'Field workers logged' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT title, phase, completion_percentage, status_badge, update_date FROM project_updates ORDER BY created_at DESC LIMIT 12;`
    )) {
      records.push({
        title: String(r.title || 'Site Update'),
        subtitle: `${r.phase || 'Construction'} • ${r.completion_percentage ?? 0}% complete`,
        status: String(r.status_badge || 'ON_SCHEDULE'),
        date: r.update_date,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT title, location, status, created_at FROM projects ORDER BY created_at DESC LIMIT 6;`
    )) {
      records.push({
        title: String(r.title || 'Site'),
        subtitle: String(r.location || 'Cameroon'),
        status: String(r.status || 'active'),
        date: r.created_at,
      });
    }
  } else if (slug === 'procurement') {
    const [suppliers, subs, tenders, approvedSubs] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM supplier_applications;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM subcontractor_applications;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM tenders;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM subcontractors;`),
    ]);
    metrics.push(
      { label: 'Supplier Applications', value: suppliers, hint: 'Vendor vetting queue' },
      { label: 'Subcontractors', value: approvedSubs, hint: `${subs} applications` },
      { label: 'Tenders', value: tenders, hint: 'Open & archived' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT company_name, supplier_category, status, created_at FROM supplier_applications ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: String(r.company_name || 'Supplier'),
        subtitle: String(r.supplier_category || 'Supplier'),
        status: String(r.status || 'SUBMITTED'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT title, category, status, created_at FROM tenders ORDER BY created_at DESC LIMIT 6;`
    )) {
      records.push({
        title: String(r.title || 'Tender'),
        subtitle: String(r.category || 'Procurement'),
        status: String(r.status || 'OPEN'),
        date: r.created_at,
      });
    }
  } else if (slug === 'inventory') {
    const [equipCnt, maintCnt, movCnt] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM equipment;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM equipment_maintenance;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM inventory_movements;`),
    ]);
    metrics.push(
      { label: 'Equipment Assets', value: equipCnt, hint: `${maintCnt} service records` },
      { label: 'Stock Movements', value: movCnt, hint: 'Recorded warehouse logs' },
      { label: 'Maintenance Logs', value: maintCnt, hint: 'Fleet servicing history' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT name, asset_tag, location, status, created_at FROM equipment ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: `${r.name || 'Equipment'} (${r.asset_tag || 'TAG'})`,
        subtitle: String(r.location || 'Central Depot'),
        status: String(r.status || 'AVAILABLE'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT movement_type, quantity, unit, reference_doc, movement_date FROM inventory_movements ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: `${r.movement_type || 'MOVE'}: ${r.quantity ?? 0} ${r.unit || ''}`.trim(),
        subtitle: `Ref: ${r.reference_doc || '—'}`,
        status: String(r.movement_type || 'LOGGED'),
        date: r.movement_date,
      });
    }
  } else if (slug === 'real-estate') {
    const [props, quotes, contacts] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM real_estate_projects;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM quote_requests;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM contact_messages;`),
    ]);
    metrics.push(
      { label: 'Properties & Projects', value: props, hint: 'Real estate portfolio' },
      { label: 'Quote Requests', value: quotes, hint: 'Incoming project leads' },
      { label: 'General Inquiries', value: contacts, hint: 'Follow up with prospects' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT title, location, development_stage, created_at FROM real_estate_projects ORDER BY created_at DESC LIMIT 15;`
    )) {
      records.push({
        title: String(r.title || 'Property'),
        subtitle: String(r.location || 'Cameroon'),
        status: String(r.development_stage || 'PROPOSED'),
        date: r.created_at,
      });
    }
  } else if (slug === 'marketing') {
    const [posts, subs, reviews] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM blog_posts;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM newsletter_subscribers;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM reviews;`),
    ]);
    metrics.push(
      { label: 'Blog Articles', value: posts, hint: 'Insights & guides' },
      { label: 'Subscribers', value: subs, hint: 'Newsletter list' },
      { label: 'Client Reviews', value: reviews, hint: 'Moderation queue' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT title, category, publish_status, created_at FROM blog_posts ORDER BY created_at DESC LIMIT 12;`
    )) {
      records.push({
        title: String(r.title || 'Article'),
        subtitle: String(r.category || 'Article'),
        status: String(r.publish_status || 'DRAFT'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT name, rating, approved, created_at FROM reviews ORDER BY created_at DESC LIMIT 6;`
    )) {
      records.push({
        title: `Review by ${r.name || 'Client'}`,
        subtitle: `Rating: ${r.rating ?? '—'}/5`,
        status: r.approved ? 'APPROVED' : 'PENDING',
        date: r.created_at,
      });
    }
  } else if (slug === 'support') {
    const [msgs, appts, faqs] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM contact_messages;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM appointments;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM faqs;`),
    ]);
    metrics.push(
      { label: 'Customer Inquiries', value: msgs, hint: 'Contact messages' },
      { label: 'Consultations', value: appts, hint: 'Booked appointments' },
      { label: 'FAQ Entries', value: faqs, hint: 'Help Centre articles' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT name, subject, status, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: String(r.subject || 'Inquiry'),
        subtitle: String(r.name || 'Visitor'),
        status: String(r.status || 'unread'),
        date: r.created_at,
      });
    }
    for (const r of await safeRows(
      activePool,
      `SELECT name, service, status, preferred_date FROM appointments ORDER BY created_at DESC LIMIT 8;`
    )) {
      records.push({
        title: `Appointment: ${r.name || 'Client'}`,
        subtitle: String(r.service || 'Consultation'),
        status: String(r.status || 'pending'),
        date: r.preferred_date,
      });
    }
  } else if (slug === 'it') {
    const [domCount, sessCount, failCount] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM domain_settings;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM auth_sessions WHERE is_active = TRUE AND expires_at > NOW();`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM login_audit_logs WHERE status = 'FAILED';`),
    ]);
    metrics.push(
      { label: 'Registered Domains', value: domCount, hint: 'Multi-domain routing' },
      { label: 'Active Sessions', value: sessCount, hint: 'Valid login sessions' },
      { label: 'Failed Logins', value: failCount, hint: 'Recorded audit events' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT action, email, status, created_at FROM login_audit_logs ORDER BY created_at DESC LIMIT 15;`
    )) {
      records.push({
        title: String(r.action || 'AUDIT'),
        subtitle: String(r.email || 'system'),
        status: String(r.status || 'INFO'),
        date: r.created_at,
      });
    }
    const systemHealth = {
      databaseConnected: true,
      smtpConfigured: isSmtpConfigured(),
      cloudinaryConfigured: isCloudinaryConfigured(),
      supabaseConfigured: isSupabaseConfigured(),
      runtime: process.env.VERCEL ? 'vercel' : process.env.NETLIFY ? 'netlify' : 'node',
      nodeEnv: process.env.NODE_ENV || 'development',
      passwordHashing: 'argon2id',
      tlsRequired: process.env.NODE_ENV === 'production',
    };
    return { metrics, records, systemHealth };
  } else if (slug === 'client-portal') {
    const [clientCnt, assignedCnt, invCnt] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM clients;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM client_projects;`),
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM project_invoices;`),
    ]);
    metrics.push(
      { label: 'Client Accounts', value: clientCnt, hint: 'Registered portal users' },
      { label: 'Assigned Projects', value: assignedCnt, hint: 'Client-to-project links' },
      { label: 'Project Invoices', value: invCnt, hint: 'Issued billing items' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT full_name, company_name, status, created_at FROM clients ORDER BY created_at DESC LIMIT 12;`
    )) {
      records.push({
        title: String(r.full_name || 'Client'),
        subtitle: String(r.company_name || 'External Client'),
        status: String(r.status || 'ACTIVE'),
        date: r.created_at,
      });
    }
  } else {
    // 'staff' workspace
    const [annCount, myTasksOpen, myTasksDone] = await Promise.all([
      safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_announcements;`),
      safeCount(
        activePool,
        `SELECT COUNT(*)::int AS cnt FROM portal_duty_items
         WHERE status <> 'DONE' AND (LOWER(assigned_to_email) = $1 OR LOWER(created_by_email) = $1);`,
        [user.email.toLowerCase()]
      ),
      safeCount(
        activePool,
        `SELECT COUNT(*)::int AS cnt FROM portal_duty_items
         WHERE status = 'DONE' AND (LOWER(assigned_to_email) = $1 OR LOWER(created_by_email) = $1);`,
        [user.email.toLowerCase()]
      ),
    ]);
    metrics.push(
      { label: 'My Open Tasks', value: myTasksOpen, hint: 'Across workspaces' },
      { label: 'My Completed Tasks', value: myTasksDone, hint: 'Logged in Neon' },
      { label: 'Announcements', value: annCount, hint: 'Company notices' }
    );
    for (const r of await safeRows(
      activePool,
      `SELECT title, department, priority, created_at FROM staff_announcements ORDER BY created_at DESC LIMIT 10;`
    )) {
      records.push({
        title: String(r.title || 'Announcement'),
        subtitle: String(r.department || 'ALL'),
        status: String(r.priority || 'NORMAL'),
        date: r.created_at,
      });
    }
  }

  return { metrics, records };
}

async function getPrimaryDomainRecordCount(activePool: any, slug: string): Promise<number> {
  switch (slug) {
    case 'admin':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM users;`);
    case 'hr':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_profiles;`);
    case 'finance':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM signed_receipts;`);
    case 'projects':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM projects;`);
    case 'construction':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM project_updates;`);
    case 'procurement':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM supplier_applications;`);
    case 'inventory':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM equipment;`);
    case 'real-estate':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM real_estate_projects;`);
    case 'marketing':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM blog_posts;`);
    case 'support':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM contact_messages;`);
    case 'it':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM domain_settings;`);
    case 'client-portal':
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM clients;`);
    default:
      return safeCount(activePool, `SELECT COUNT(*)::int AS cnt FROM staff_announcements;`);
  }
}

export function setupPortalDutyRoutes(app: express.Application) {
  app.use('/api/portal', requireSameOriginOrHeader);

  // =========================================================================
  // 1. SUPER ADMIN COMMAND MATRIX: Summary across all 13 functional duty posts
  // =========================================================================
  app.get('/api/portal/duty-posts/summary', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const isLegacyPrimary = user.role === 'admin' && isAuthorizedAdminEmail(user.email);
    if (!user.access.isSuperAdmin && !isLegacyPrimary && !user.access.permissions.includes('platform:manage')) {
      return res.status(403).json({
        success: false,
        error: 'Super Admin access is required to view all 13 duty posts.',
      });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) {
      return res.status(503).json({
        success: false,
        error: 'Database is not configured in this environment.',
      });
    }

    await ensureEnterpriseAuthTables();
    await ensurePortalDutyTables();

    const dailyKey = getCurrentPeriodKey('DAILY');
    const weeklyKey = getCurrentPeriodKey('WEEKLY');
    const monthlyKey = getCurrentPeriodKey('MONTHLY');

    const [taskAggRows, checkAggRows, staffAggRows, annAggRows] = await Promise.all([
      safeRows(
        activePool,
        `SELECT portal_slug,
                COUNT(*) FILTER (WHERE status = 'OPEN')::int AS open_cnt,
                COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress_cnt,
                COUNT(*) FILTER (WHERE status = 'BLOCKED')::int AS blocked_cnt,
                COUNT(*) FILTER (WHERE status = 'DONE')::int AS done_cnt,
                COUNT(*)::int AS total_cnt
         FROM portal_duty_items
         GROUP BY portal_slug;`
      ),
      safeRows(
        activePool,
        `SELECT portal_slug, cadence, COUNT(*)::int AS cnt
         FROM portal_duty_checklogs
         WHERE (cadence = 'DAILY' AND period_key = $1)
            OR (cadence = 'WEEKLY' AND period_key = $2)
            OR (cadence = 'MONTHLY' AND period_key = $3)
         GROUP BY portal_slug, cadence;`,
        [dailyKey, weeklyKey, monthlyKey]
      ),
      safeRows(
        activePool,
        `SELECT r.portal_slug, COUNT(DISTINCT ur.user_id)::int AS cnt
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE r.is_active = TRUE
         GROUP BY r.portal_slug;`
      ),
      safeRows(
        activePool,
        `SELECT UPPER(COALESCE(department, 'ALL')) AS dept, COUNT(*)::int AS cnt
         FROM staff_announcements
         GROUP BY UPPER(COALESCE(department, 'ALL'));`
      ),
    ]);

    const taskMap = new Map<string, any>(taskAggRows.map((r) => [String(r.portal_slug), r]));
    const staffMap = new Map<string, number>(staffAggRows.map((r) => [String(r.portal_slug), Number(r.cnt)]));
    const checkMap = new Map<string, number>();
    for (const r of checkAggRows) {
      checkMap.set(`${r.portal_slug}:${r.cadence}`, Number(r.cnt));
    }
    const annMap = new Map<string, number>(annAggRows.map((r) => [String(r.dept), Number(r.cnt)]));
    const allAnnCnt = annMap.get('ALL') || 0;

    const staffOptions = await safeRows(
      activePool,
      `SELECT u.id, u.name, u.email
       FROM users u
       LEFT JOIN user_credentials uc ON uc.user_id = u.id
       WHERE COALESCE(uc.status, 'ACTIVE') = 'ACTIVE'
       ORDER BY u.name ASC, u.email ASC
       LIMIT 100;`
    );

    const summaries = await Promise.all(
      DUTY_POSTS.map(async (post) => {
        const t = taskMap.get(post.slug) || {};
        const domainRecordsCount = await getPrimaryDomainRecordCount(activePool, post.slug);
        const deptAnn = annMap.get(post.department.toUpperCase()) || 0;
        const slugAnn = annMap.get(post.slug.toUpperCase()) || 0;
        return {
          slug: post.slug,
          label: post.label,
          shortLabel: post.shortLabel,
          path: post.path,
          department: post.department,
          reportingTo: post.reportingTo,
          requiredPermission: post.requiredPermission,
          description: post.description,
          mission: post.mission,
          assignedStaffCount: staffMap.get(post.slug) || 0,
          domainRecordsCount,
          announcementsCount: allAnnCnt + deptAnn + (post.slug.toUpperCase() !== post.department.toUpperCase() ? slugAnn : 0),
          tasks: {
            open: Number(t.open_cnt || 0),
            inProgress: Number(t.in_progress_cnt || 0),
            blocked: Number(t.blocked_cnt || 0),
            done: Number(t.done_cnt || 0),
            total: Number(t.total_cnt || 0),
          },
          checklists: {
            dailyCompleted: checkMap.get(`${post.slug}:DAILY`) || 0,
            dailyTotal: post.dailyDuties.length,
            weeklyCompleted: checkMap.get(`${post.slug}:WEEKLY`) || 0,
            weeklyTotal: post.weeklyDuties.length,
            monthlyCompleted: checkMap.get(`${post.slug}:MONTHLY`) || 0,
            monthlyTotal: post.monthlyDuties.length,
          },
          dutyTypes: post.dutyTypes,
        };
      })
    );

    res.json({
      success: true,
      periods: { dailyKey, weeklyKey, monthlyKey },
      totals: {
        portals: summaries.length,
        openTasks: summaries.reduce((s, p) => s + p.tasks.open, 0),
        inProgressTasks: summaries.reduce((s, p) => s + p.tasks.inProgress, 0),
        blockedTasks: summaries.reduce((s, p) => s + p.tasks.blocked, 0),
        doneTasks: summaries.reduce((s, p) => s + p.tasks.done, 0),
        dailyDone: summaries.reduce((s, p) => s + p.checklists.dailyCompleted, 0),
        dailyTotal: summaries.reduce((s, p) => s + p.checklists.dailyTotal, 0),
      },
      dutyPosts: summaries,
      staffOptions,
    });
  });

  // =========================================================================
  // 2. ROLE-SPECIFIC PORTAL OVERVIEW (metrics, records, duty items, checklists)
  // =========================================================================
  app.get('/api/portal/:portalSlug/overview', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const portalDef = ENTERPRISE_PORTALS.find((p) => p.slug === slug);
    const dutyPost = getDutyPost(slug);

    if (!portalDef || !dutyPost) {
      return res.status(404).json({ success: false, error: 'Portal not found.' });
    }

    if (!hasPortalAccess(user, slug)) {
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
    let metrics: { label: string; value: string | number; hint?: string }[] = [];
    let records: { title: string; subtitle: string; status: string; date?: string }[] = [];
    let systemHealth: Record<string, any> | undefined;
    let dutyItems: any[] = [];
    let dutyChecklogs: any[] = [];
    let announcements: any[] = [];
    let staffOptions: any[] = [];

    const dailyKey = getCurrentPeriodKey('DAILY');
    const weeklyKey = getCurrentPeriodKey('WEEKLY');
    const monthlyKey = getCurrentPeriodKey('MONTHLY');
    const userCanManage = canManagePortal(user, slug);

    if (activePool) {
      await ensureEnterpriseAuthTables();
      await ensurePortalDutyTables();

      const domainData = await getPortalDomainData(activePool, slug, user);
      metrics = domainData.metrics;
      records = domainData.records;
      systemHealth = domainData.systemHealth;

      // For Staff Workspace, show tasks across all portals assigned to or created by the user, plus 'staff' items
      if (slug === 'staff' && !userCanManage) {
        dutyItems = await safeRows(
          activePool,
          `SELECT id, portal_slug, title, description, duty_type, priority, status,
                  assigned_to_user_id, assigned_to_email, assigned_to_name,
                  due_date, reference_code, resolution_note,
                  created_by_user_id, created_by_email, created_by_name,
                  created_at, updated_at
           FROM portal_duty_items
           WHERE (portal_slug = 'staff' AND (LOWER(assigned_to_email) = $1 OR LOWER(created_by_email) = $1))
              OR LOWER(assigned_to_email) = $1
           ORDER BY
             CASE status WHEN 'BLOCKED' THEN 1 WHEN 'OPEN' THEN 2 WHEN 'IN_PROGRESS' THEN 3 ELSE 4 END,
             CASE priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'NORMAL' THEN 3 ELSE 4 END,
             created_at DESC
           LIMIT 100;`,
          [user.email.toLowerCase()]
        );
      } else {
        dutyItems = await safeRows(
          activePool,
          `SELECT id, portal_slug, title, description, duty_type, priority, status,
                  assigned_to_user_id, assigned_to_email, assigned_to_name,
                  due_date, reference_code, resolution_note,
                  created_by_user_id, created_by_email, created_by_name,
                  created_at, updated_at
           FROM portal_duty_items
           WHERE portal_slug = $1
           ORDER BY
             CASE status WHEN 'BLOCKED' THEN 1 WHEN 'OPEN' THEN 2 WHEN 'IN_PROGRESS' THEN 3 ELSE 4 END,
             CASE priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'NORMAL' THEN 3 ELSE 4 END,
             created_at DESC
           LIMIT 100;`,
          [slug]
        );
      }

      dutyChecklogs = await safeRows(
        activePool,
        `SELECT id, cadence, period_key, duty_index, duty_label, completed_by_name, completed_at
         FROM portal_duty_checklogs
         WHERE portal_slug = $1
           AND ((cadence = 'DAILY' AND period_key = $2)
             OR (cadence = 'WEEKLY' AND period_key = $3)
             OR (cadence = 'MONTHLY' AND period_key = $4))
         ORDER BY cadence, duty_index;`,
        [slug, dailyKey, weeklyKey, monthlyKey]
      );

      announcements = await safeRows(
        activePool,
        `SELECT id, title, content, department, author, priority, created_at
         FROM staff_announcements
         WHERE UPPER(COALESCE(department, 'ALL')) IN ('ALL', $1, $2)
         ORDER BY created_at DESC
         LIMIT 25;`,
        [dutyPost.department.toUpperCase(), slug.toUpperCase()]
      );

      if (userCanManage) {
        staffOptions = await safeRows(
          activePool,
          `SELECT u.id, u.name, u.email
           FROM users u
           LEFT JOIN user_credentials uc ON uc.user_id = u.id
           WHERE COALESCE(uc.status, 'ACTIVE') = 'ACTIVE'
           ORDER BY u.name ASC, u.email ASC
           LIMIT 100;`
        );
      }
    }

    res.json({
      success: true,
      portal: portalDef,
      dutyPost,
      periods: { dailyKey, weeklyKey, monthlyKey },
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        roles: user.access.roles,
        isSuperAdmin: user.access.isSuperAdmin,
      },
      canManagePortal: userCanManage,
      canAccessAdminStudio: canOpenAdminStudio(user),
      metrics,
      records,
      dutyItems,
      dutyChecklogs,
      announcements,
      staffOptions,
      systemHealth: systemHealth || null,
      databaseConnected: Boolean(activePool),
    });
  });

  // =========================================================================
  // 3. CREATE DUTY ITEM (task / ticket / inspection / request / approval)
  // =========================================================================
  app.post('/api/portal/:portalSlug/items', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const dutyPost = getDutyPost(slug);
    if (!dutyPost) {
      return res.status(404).json({ success: false, error: 'Portal not found.' });
    }
    if (!hasPortalAccess(user, slug)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this duty post.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) {
      return res.status(503).json({ success: false, error: 'Database is not configured.' });
    }

    const title = sanitizeText(req.body?.title, 180);
    if (title.length < 3) {
      return res.status(400).json({ success: false, error: 'Please enter a clear title (at least 3 characters).' });
    }
    const description = sanitizeText(req.body?.description, 2000);
    const allowedTypes = new Set(dutyPost.dutyTypes.map((d) => d.code));
    const rawType = String(req.body?.dutyType || 'TASK').toUpperCase().trim();
    const dutyType = allowedTypes.has(rawType) ? rawType : (dutyPost.dutyTypes[0]?.code || 'TASK');

    const rawPriority = String(req.body?.priority || 'NORMAL').toUpperCase().trim();
    const priority = VALID_PRIORITIES.has(rawPriority) ? rawPriority : 'NORMAL';
    const dueDate = normalizeDateInput(req.body?.dueDate);
    const referenceCode = sanitizeText(req.body?.referenceCode, 80) || null;

    let assignedUserId: number | null = null;
    let assignedEmail: string | null = null;
    let assignedName: string | null = null;

    const requestedAssigneeEmail = sanitizeText(req.body?.assignedToEmail, 160).toLowerCase();
    if (requestedAssigneeEmail && canManagePortal(user, slug)) {
      const target = await activePool.query(
        `SELECT id, name, email FROM users WHERE LOWER(email) = $1 LIMIT 1;`,
        [requestedAssigneeEmail]
      );
      if (target.rows[0]) {
        assignedUserId = Number(target.rows[0].id);
        assignedEmail = String(target.rows[0].email);
        assignedName = String(target.rows[0].name || target.rows[0].email);
      }
    } else if (slug === 'staff') {
      assignedUserId = user.id;
      assignedEmail = user.email;
      assignedName = user.name;
    }

    await ensurePortalDutyTables();
    const insertRes = await activePool.query(
      `INSERT INTO portal_duty_items (
        portal_slug, title, description, duty_type, priority, status,
        assigned_to_user_id, assigned_to_email, assigned_to_name,
        due_date, reference_code, created_by_user_id, created_by_email, created_by_name
      ) VALUES ($1,$2,$3,$4,$5,'OPEN',$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING *;`,
      [
        slug,
        title,
        description,
        dutyType,
        priority,
        assignedUserId,
        assignedEmail,
        assignedName,
        dueDate,
        referenceCode,
        user.id,
        user.email,
        user.name,
      ]
    );

    await recordLoginAudit({
      userId: user.id,
      email: user.email,
      action: 'DUTY_ITEM_CREATED',
      status: 'INFO',
      domain: getRequestHostname(req.headers),
      details: `Created ${dutyType} item #${insertRes.rows[0]?.id} in /portal/${slug}: ${title}`,
    });

    res.status(201).json({ success: true, item: insertRes.rows[0] });
  });

  // =========================================================================
  // 4. UPDATE DUTY ITEM
  // =========================================================================
  app.patch('/api/portal/:portalSlug/items/:id', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid item ID.' });

    const dutyPost = getDutyPost(slug);
    if (!dutyPost) return res.status(404).json({ success: false, error: 'Portal not found.' });
    if (!hasPortalAccess(user, slug)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this duty post.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database is not configured.' });

    await ensurePortalDutyTables();
    const existingRes = await activePool.query(
      `SELECT * FROM portal_duty_items WHERE id = $1 LIMIT 1;`,
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing) return res.status(404).json({ success: false, error: 'Duty item not found.' });

    const manager = canManagePortal(user, slug);
    const isOwnerOrAssignee =
      String(existing.created_by_email || '').toLowerCase() === user.email.toLowerCase() ||
      String(existing.assigned_to_email || '').toLowerCase() === user.email.toLowerCase();

    if (existing.portal_slug !== slug && !(slug === 'staff' && isOwnerOrAssignee)) {
      return res.status(404).json({ success: false, error: 'Duty item not found in this portal.' });
    }
    if (!manager && !isOwnerOrAssignee) {
      return res.status(403).json({ success: false, error: 'You can only update your own assigned items.' });
    }

    const updates: string[] = [];
    const params: any[] = [];
    const push = (col: string, val: any) => {
      params.push(val);
      updates.push(`${col} = $${params.length}`);
    };

    if (req.body?.status !== undefined) {
      const st = String(req.body.status).toUpperCase().trim();
      if (!VALID_STATUSES.has(st)) {
        return res.status(400).json({ success: false, error: 'Invalid status value.' });
      }
      push('status', st);
    }
    if (req.body?.priority !== undefined && manager) {
      const pr = String(req.body.priority).toUpperCase().trim();
      if (!VALID_PRIORITIES.has(pr)) {
        return res.status(400).json({ success: false, error: 'Invalid priority value.' });
      }
      push('priority', pr);
    }
    if (req.body?.resolutionNote !== undefined) {
      push('resolution_note', sanitizeText(req.body.resolutionNote, 1500));
    }
    if (req.body?.description !== undefined && (manager || isOwnerOrAssignee)) {
      push('description', sanitizeText(req.body.description, 2000));
    }
    if (req.body?.dueDate !== undefined && manager) {
      push('due_date', normalizeDateInput(req.body.dueDate));
    }
    if (req.body?.assignedToEmail !== undefined && manager) {
      const ae = sanitizeText(req.body.assignedToEmail, 160).toLowerCase();
      if (!ae) {
        push('assigned_to_user_id', null);
        push('assigned_to_email', null);
        push('assigned_to_name', null);
      } else {
        const target = await activePool.query(
          `SELECT id, name, email FROM users WHERE LOWER(email) = $1 LIMIT 1;`,
          [ae]
        );
        if (target.rows[0]) {
          push('assigned_to_user_id', Number(target.rows[0].id));
          push('assigned_to_email', String(target.rows[0].email));
          push('assigned_to_name', String(target.rows[0].name || target.rows[0].email));
        }
      }
    }

    if (updates.length === 0) {
      return res.json({ success: true, item: existing });
    }

    updates.push(`updated_at = NOW()`);
    params.push(id);
    const updatedRes = await activePool.query(
      `UPDATE portal_duty_items SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING *;`,
      params
    );

    res.json({ success: true, item: updatedRes.rows[0] });
  });

  // =========================================================================
  // 5. DELETE DUTY ITEM
  // =========================================================================
  app.delete('/api/portal/:portalSlug/items/:id', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid item ID.' });
    if (!hasPortalAccess(user, slug)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this duty post.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database is not configured.' });

    await ensurePortalDutyTables();
    const existingRes = await activePool.query(
      `SELECT id, portal_slug, created_by_email FROM portal_duty_items WHERE id = $1 LIMIT 1;`,
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing || existing.portal_slug !== slug) {
      return res.status(404).json({ success: false, error: 'Duty item not found.' });
    }

    const manager = canManagePortal(user, slug);
    const isCreator = String(existing.created_by_email || '').toLowerCase() === user.email.toLowerCase();
    if (!manager && !isCreator) {
      return res.status(403).json({ success: false, error: 'Only portal managers or the creator can remove this item.' });
    }

    await activePool.query(`DELETE FROM portal_duty_items WHERE id = $1 AND portal_slug = $2;`, [id, slug]);
    res.json({ success: true, deletedId: id });
  });

  // =========================================================================
  // 6. TOGGLE DAILY / WEEKLY / MONTHLY DUTY CHECKLIST ITEM
  // =========================================================================
  app.post('/api/portal/:portalSlug/checklists/toggle', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const dutyPost = getDutyPost(slug);
    if (!dutyPost) return res.status(404).json({ success: false, error: 'Portal not found.' });
    if (!hasPortalAccess(user, slug)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this duty post.' });
    }

    const cadence = String(req.body?.cadence || '').toUpperCase().trim() as DutyCadence;
    if (!VALID_CADENCES.has(cadence)) {
      return res.status(400).json({ success: false, error: 'Invalid checklist cadence.' });
    }
    const duties =
      cadence === 'DAILY'
        ? dutyPost.dailyDuties
        : cadence === 'WEEKLY'
          ? dutyPost.weeklyDuties
          : dutyPost.monthlyDuties;
    const dutyIndex = Number(req.body?.dutyIndex);
    if (!Number.isInteger(dutyIndex) || dutyIndex < 0 || dutyIndex >= duties.length) {
      return res.status(400).json({ success: false, error: 'Invalid checklist duty item.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database is not configured.' });

    await ensurePortalDutyTables();
    const periodKey = getCurrentPeriodKey(cadence);
    const existing = await activePool.query(
      `SELECT id FROM portal_duty_checklogs
       WHERE portal_slug = $1 AND cadence = $2 AND period_key = $3 AND duty_index = $4 LIMIT 1;`,
      [slug, cadence, periodKey, dutyIndex]
    );

    if (existing.rows[0]) {
      await activePool.query(`DELETE FROM portal_duty_checklogs WHERE id = $1;`, [existing.rows[0].id]);
      return res.json({ success: true, completed: false, cadence, periodKey, dutyIndex });
    }

    const ins = await activePool.query(
      `INSERT INTO portal_duty_checklogs (
        portal_slug, cadence, period_key, duty_index, duty_label, completed_by_user_id, completed_by_name
      ) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (portal_slug, cadence, period_key, duty_index) DO NOTHING
      RETURNING *;`,
      [slug, cadence, periodKey, dutyIndex, duties[dutyIndex], user.id, user.name]
    );

    res.json({
      success: true,
      completed: true,
      cadence,
      periodKey,
      dutyIndex,
      entry: ins.rows[0] || null,
    });
  });

  // =========================================================================
  // 7. POST / DELETE ANNOUNCEMENT (scoped to department or ALL)
  // =========================================================================
  app.post('/api/portal/:portalSlug/announcements', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const dutyPost = getDutyPost(slug);
    if (!dutyPost) return res.status(404).json({ success: false, error: 'Portal not found.' });
    if (!canManagePortal(user, slug)) {
      return res.status(403).json({ success: false, error: 'Only authorized managers or Super Admin can post announcements.' });
    }

    const title = sanitizeText(req.body?.title, 160);
    const content = sanitizeText(req.body?.content, 2000);
    if (title.length < 3 || content.length < 5) {
      return res.status(400).json({ success: false, error: 'Please provide both a title and message.' });
    }

    const isSuper = user.access.isSuperAdmin || (user.role === 'admin' && isAuthorizedAdminEmail(user.email));
    const scopeAll = Boolean(req.body?.global) && (isSuper || user.access.permissions.includes('hr:access'));
    const department = scopeAll ? 'ALL' : dutyPost.department;

    const rawPri = String(req.body?.priority || 'NORMAL').toUpperCase().trim();
    const priority = VALID_ANNOUNCEMENT_PRIORITIES.has(rawPri) ? rawPri : 'NORMAL';

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database is not configured.' });

    await ensurePortalDutyTables();
    const ins = await activePool.query(
      `INSERT INTO staff_announcements (title, content, department, author, priority)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *;`,
      [title, content, department, user.name, priority]
    );
    res.status(201).json({ success: true, announcement: ins.rows[0] });
  });

  app.delete('/api/portal/:portalSlug/announcements/:id', requireNeonAuth, async (req, res) => {
    const user: AuthenticatedEnterpriseUser = (req as any).enterpriseUser;
    const slug = String(req.params.portalSlug || '').toLowerCase().trim();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid announcement ID.' });
    if (!canManagePortal(user, slug)) {
      return res.status(403).json({ success: false, error: 'Only authorized managers or Super Admin can remove announcements.' });
    }

    const activePool = pool || getOrInitPool();
    if (!activePool) return res.status(503).json({ success: false, error: 'Database is not configured.' });

    await ensurePortalDutyTables();
    const dutyPost = getDutyPost(slug);
    const isSuper = user.access.isSuperAdmin || (user.role === 'admin' && isAuthorizedAdminEmail(user.email));
    if (!isSuper && dutyPost) {
      await activePool.query(
        `DELETE FROM staff_announcements WHERE id = $1 AND UPPER(COALESCE(department, 'ALL')) IN ($2, $3);`,
        [id, dutyPost.department.toUpperCase(), slug.toUpperCase()]
      );
    } else {
      await activePool.query(`DELETE FROM staff_announcements WHERE id = $1;`, [id]);
    }
    res.json({ success: true, deletedId: id });
  });
}

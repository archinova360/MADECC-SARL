import { db, pool } from '../db/index.ts';
import { authorizedLoginEmails } from '../db/schema.ts';
import { eq, desc, sql } from 'drizzle-orm';

export const PRIMARY_ADMIN_EMAIL = 'kreboya603@gmail.com';

export type AssignableStaffRole = 'staff' | 'social_media_reviewer';
export type AssignableAdminSubRole =
  | 'CONTENT_ADMIN'
  | 'BUSINESS_ADMIN'
  | 'LEGAL_REVIEWER'
  | 'STANDARD';

export interface AuthorizedLoginEmailRecord {
  id: number;
  email: string;
  fullName: string;
  department: string;
  jobTitle: string;
  role: AssignableStaffRole;
  adminRole: AssignableAdminSubRole;
  notes: string;
  isActive: boolean;
  expiresAt: Date | null;
  assignedBy: string;
  lastLoginAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailAuthorizationResolution {
  authorized: boolean;
  isPrimaryAdmin: boolean;
  role: 'admin' | AssignableStaffRole | 'client';
  adminRole: 'SUPER_ADMIN' | AssignableAdminSubRole;
  fullName?: string;
  reason?: 'NOT_ASSIGNED' | 'SUSPENDED' | 'EXPIRED';
  record?: AuthorizedLoginEmailRecord;
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_STAFF_ROLES = new Set<string>(['staff', 'social_media_reviewer']);
const VALID_SUB_ROLES = new Set<string>([
  'CONTENT_ADMIN',
  'BUSINESS_ADMIN',
  'LEGAL_REVIEWER',
  'STANDARD',
]);

// In-memory store used ONLY when PostgreSQL (DATABASE_URL) is not attached (e.g. local preview)
const memoryAuthorizedEmails = new Map<string, AuthorizedLoginEmailRecord>();
let memoryNextId = 1;
let tableEnsured = false;

function hasActiveDatabase(): boolean {
  return Boolean(pool && db && typeof (db as any).select === 'function');
}

export function normalizeEmail(raw?: string | null): string {
  return (raw || '').toLowerCase().trim();
}

export function isValidEmailFormat(raw: string): boolean {
  const normalized = normalizeEmail(raw);
  return normalized.length >= 5 && normalized.length <= 254 && VALID_EMAIL_REGEX.test(normalized);
}

export function sanitizeStaffRole(raw?: string | null): AssignableStaffRole {
  const val = (raw || '').toLowerCase().trim();
  return VALID_STAFF_ROLES.has(val) ? (val as AssignableStaffRole) : 'staff';
}

export function sanitizeAdminSubRole(raw?: string | null): AssignableAdminSubRole {
  const val = (raw || '').toUpperCase().trim();
  return VALID_SUB_ROLES.has(val) ? (val as AssignableAdminSubRole) : 'CONTENT_ADMIN';
}

function mapDbRow(row: any): AuthorizedLoginEmailRecord {
  return {
    id: Number(row.id),
    email: normalizeEmail(row.email),
    fullName: String(row.fullName ?? row.full_name ?? ''),
    department: String(row.department ?? ''),
    jobTitle: String(row.jobTitle ?? row.job_title ?? ''),
    role: sanitizeStaffRole(row.role),
    adminRole: sanitizeAdminSubRole(row.adminRole ?? row.admin_role),
    notes: String(row.notes ?? ''),
    isActive: row.isActive !== undefined ? Boolean(row.isActive) : Boolean(row.is_active),
    expiresAt: row.expiresAt ? new Date(row.expiresAt) : row.expires_at ? new Date(row.expires_at) : null,
    assignedBy: String(row.assignedBy ?? row.assigned_by ?? PRIMARY_ADMIN_EMAIL),
    lastLoginAt: row.lastLoginAt ? new Date(row.lastLoginAt) : row.last_login_at ? new Date(row.last_login_at) : null,
    revokedAt: row.revokedAt ? new Date(row.revokedAt) : row.revoked_at ? new Date(row.revoked_at) : null,
    createdAt: row.createdAt ? new Date(row.createdAt) : new Date(row.created_at || Date.now()),
    updatedAt: row.updatedAt ? new Date(row.updatedAt) : new Date(row.updated_at || Date.now()),
  };
}

/**
 * Ensures the authorized_login_emails table exists in PostgreSQL.
 * Starts completely empty by default so ONLY kreboya603@gmail.com can log in until staff are assigned.
 */
export async function ensureAuthorizedLoginEmailsTable(): Promise<void> {
  if (!pool || tableEnsured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS authorized_login_emails (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        department TEXT NOT NULL DEFAULT '',
        job_title TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'staff',
        admin_role TEXT NOT NULL DEFAULT 'CONTENT_ADMIN',
        notes TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        expires_at TIMESTAMP,
        assigned_by TEXT NOT NULL DEFAULT 'kreboya603@gmail.com',
        last_login_at TIMESTAMP,
        revoked_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_authorized_login_emails_lower
        ON authorized_login_emails (LOWER(email));
    `);
    tableEnsured = true;
  } catch (err) {
    console.warn('[AUTHORIZED_EMAILS_INIT_WARN] Failed to check/create table:', err);
  }
}

export async function listAuthorizedStaffEmails(): Promise<AuthorizedLoginEmailRecord[]> {
  if (hasActiveDatabase()) {
    await ensureAuthorizedLoginEmailsTable();
    const rows = await db
      .select()
      .from(authorizedLoginEmails)
      .orderBy(desc(authorizedLoginEmails.createdAt));
    return rows.map(mapDbRow);
  }
  return Array.from(memoryAuthorizedEmails.values()).sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );
}

export async function findAuthorizedStaffEmail(
  rawEmail: string
): Promise<AuthorizedLoginEmailRecord | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;

  if (hasActiveDatabase()) {
    await ensureAuthorizedLoginEmailsTable();
    const rows = await db
      .select()
      .from(authorizedLoginEmails)
      .where(sql`lower(${authorizedLoginEmails.email}) = ${email}`)
      .limit(1);
    return rows.length > 0 ? mapDbRow(rows[0]) : null;
  }

  return memoryAuthorizedEmails.get(email) || null;
}

export async function findAuthorizedStaffEmailById(
  id: number
): Promise<AuthorizedLoginEmailRecord | null> {
  if (!Number.isInteger(id) || id <= 0) return null;

  if (hasActiveDatabase()) {
    await ensureAuthorizedLoginEmailsTable();
    const rows = await db
      .select()
      .from(authorizedLoginEmails)
      .where(eq(authorizedLoginEmails.id, id))
      .limit(1);
    return rows.length > 0 ? mapDbRow(rows[0]) : null;
  }

  for (const rec of memoryAuthorizedEmails.values()) {
    if (rec.id === id) return rec;
  }
  return null;
}

/**
 * Authoritative runtime decision for whether an email is permitted to sign in and hold a session.
 * - Primary super admin (kreboya603@gmail.com) is always authorized.
 * - Any other email MUST exist in authorized_login_emails, be active, and not expired.
 */
export async function resolveAuthorizedLoginEmail(
  rawEmail?: string | null
): Promise<EmailAuthorizationResolution> {
  const email = normalizeEmail(rawEmail);
  if (!email) {
    return {
      authorized: false,
      isPrimaryAdmin: false,
      role: 'client',
      adminRole: 'STANDARD',
      reason: 'NOT_ASSIGNED',
    };
  }

  if (email === PRIMARY_ADMIN_EMAIL) {
    return {
      authorized: true,
      isPrimaryAdmin: true,
      role: 'admin',
      adminRole: 'SUPER_ADMIN',
    };
  }

  try {
    const rec = await findAuthorizedStaffEmail(email);
    if (!rec) {
      return {
        authorized: false,
        isPrimaryAdmin: false,
        role: 'client',
        adminRole: 'STANDARD',
        reason: 'NOT_ASSIGNED',
      };
    }

    if (!rec.isActive) {
      return {
        authorized: false,
        isPrimaryAdmin: false,
        role: rec.role,
        adminRole: rec.adminRole,
        reason: 'SUSPENDED',
        record: rec,
      };
    }

    if (rec.expiresAt && rec.expiresAt.getTime() <= Date.now()) {
      return {
        authorized: false,
        isPrimaryAdmin: false,
        role: rec.role,
        adminRole: rec.adminRole,
        reason: 'EXPIRED',
        record: rec,
      };
    }

    return {
      authorized: true,
      isPrimaryAdmin: false,
      role: rec.role,
      adminRole: rec.adminRole,
      fullName: rec.fullName,
      record: rec,
    };
  } catch (err) {
    // Fail closed on DB error for non-primary accounts — never grant accidental access
    console.error('[AUTHORIZED_EMAIL_CHECK_ERROR]', err);
    return {
      authorized: false,
      isPrimaryAdmin: false,
      role: 'client',
      adminRole: 'STANDARD',
      reason: 'NOT_ASSIGNED',
    };
  }
}

export interface CreateAuthorizedStaffInput {
  email: string;
  fullName: string;
  department?: string;
  jobTitle?: string;
  role?: string;
  adminRole?: string;
  notes?: string;
  expiresAt?: Date | null;
  assignedBy?: string;
}

export async function createAuthorizedStaffEmail(
  input: CreateAuthorizedStaffInput
): Promise<AuthorizedLoginEmailRecord> {
  const email = normalizeEmail(input.email);
  if (!isValidEmailFormat(email)) {
    throw new Error('Please provide a valid email address.');
  }
  if (email === PRIMARY_ADMIN_EMAIL) {
    throw new Error(`${PRIMARY_ADMIN_EMAIL} is already the permanent Primary Administrator.`);
  }
  const fullName = (input.fullName || '').trim().slice(0, 120);
  if (fullName.length < 2) {
    throw new Error('Please enter the staff member’s full name (at least 2 characters).');
  }

  const department = (input.department || '').trim().slice(0, 100);
  const jobTitle = (input.jobTitle || '').trim().slice(0, 100);
  const notes = (input.notes || '').trim().slice(0, 500);
  const role = sanitizeStaffRole(input.role);
  const adminRole = sanitizeAdminSubRole(input.adminRole);
  const expiresAt = input.expiresAt instanceof Date && !Number.isNaN(input.expiresAt.getTime())
    ? input.expiresAt
    : null;
  const assignedBy = normalizeEmail(input.assignedBy) || PRIMARY_ADMIN_EMAIL;

  const existing = await findAuthorizedStaffEmail(email);
  if (existing) {
    const err = new Error(`Email ${email} is already assigned in the staff login list.`) as Error & {
      code?: string;
    };
    err.code = 'DUPLICATE_EMAIL';
    throw err;
  }

  if (hasActiveDatabase()) {
    await ensureAuthorizedLoginEmailsTable();
    const inserted = await db
      .insert(authorizedLoginEmails)
      .values({
        email,
        fullName,
        department,
        jobTitle,
        role,
        adminRole,
        notes,
        isActive: true,
        expiresAt,
        assignedBy,
        updatedAt: new Date(),
      })
      .returning();
    return mapDbRow(inserted[0]);
  }

  const now = new Date();
  const record: AuthorizedLoginEmailRecord = {
    id: memoryNextId++,
    email,
    fullName,
    department,
    jobTitle,
    role,
    adminRole,
    notes,
    isActive: true,
    expiresAt,
    assignedBy,
    lastLoginAt: null,
    revokedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  memoryAuthorizedEmails.set(email, record);
  return record;
}

export interface UpdateAuthorizedStaffInput {
  fullName?: string;
  department?: string;
  jobTitle?: string;
  role?: string;
  adminRole?: string;
  notes?: string;
  isActive?: boolean;
  expiresAt?: Date | null | undefined;
}

export async function updateAuthorizedStaffEmail(
  id: number,
  input: UpdateAuthorizedStaffInput
): Promise<AuthorizedLoginEmailRecord | null> {
  const existing = await findAuthorizedStaffEmailById(id);
  if (!existing) return null;

  const now = new Date();
  const nextFullName =
    input.fullName !== undefined ? input.fullName.trim().slice(0, 120) : existing.fullName;
  if (nextFullName.length < 2) {
    throw new Error('Staff full name must be at least 2 characters.');
  }
  const nextDepartment =
    input.department !== undefined ? input.department.trim().slice(0, 100) : existing.department;
  const nextJobTitle =
    input.jobTitle !== undefined ? input.jobTitle.trim().slice(0, 100) : existing.jobTitle;
  const nextNotes =
    input.notes !== undefined ? input.notes.trim().slice(0, 500) : existing.notes;
  const nextRole = input.role !== undefined ? sanitizeStaffRole(input.role) : existing.role;
  const nextAdminRole =
    input.adminRole !== undefined ? sanitizeAdminSubRole(input.adminRole) : existing.adminRole;
  const nextIsActive = input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive;
  const nextExpiresAt =
    input.expiresAt === undefined
      ? existing.expiresAt
      : input.expiresAt instanceof Date && !Number.isNaN(input.expiresAt.getTime())
        ? input.expiresAt
        : null;
  const nextRevokedAt =
    input.isActive === false ? now : input.isActive === true ? null : existing.revokedAt;

  if (hasActiveDatabase()) {
    await ensureAuthorizedLoginEmailsTable();
    const updated = await db
      .update(authorizedLoginEmails)
      .set({
        fullName: nextFullName,
        department: nextDepartment,
        jobTitle: nextJobTitle,
        role: nextRole,
        adminRole: nextAdminRole,
        notes: nextNotes,
        isActive: nextIsActive,
        expiresAt: nextExpiresAt,
        revokedAt: nextRevokedAt,
        updatedAt: now,
      })
      .where(eq(authorizedLoginEmails.id, id))
      .returning();
    return updated[0] ? mapDbRow(updated[0]) : null;
  }

  const updatedRec: AuthorizedLoginEmailRecord = {
    ...existing,
    fullName: nextFullName,
    department: nextDepartment,
    jobTitle: nextJobTitle,
    role: nextRole,
    adminRole: nextAdminRole,
    notes: nextNotes,
    isActive: nextIsActive,
    expiresAt: nextExpiresAt,
    revokedAt: nextRevokedAt,
    updatedAt: now,
  };
  memoryAuthorizedEmails.set(existing.email, updatedRec);
  return updatedRec;
}

export async function deleteAuthorizedStaffEmail(
  id: number
): Promise<AuthorizedLoginEmailRecord | null> {
  const existing = await findAuthorizedStaffEmailById(id);
  if (!existing) return null;

  if (hasActiveDatabase()) {
    await ensureAuthorizedLoginEmailsTable();
    await db.delete(authorizedLoginEmails).where(eq(authorizedLoginEmails.id, id));
    return existing;
  }

  memoryAuthorizedEmails.delete(existing.email);
  return existing;
}

export async function touchAuthorizedStaffLastLogin(rawEmail: string): Promise<void> {
  const email = normalizeEmail(rawEmail);
  if (!email || email === PRIMARY_ADMIN_EMAIL) return;
  const now = new Date();
  try {
    if (hasActiveDatabase()) {
      await ensureAuthorizedLoginEmailsTable();
      await db
        .update(authorizedLoginEmails)
        .set({ lastLoginAt: now, updatedAt: now })
        .where(sql`lower(${authorizedLoginEmails.email}) = ${email}`);
    } else {
      const rec = memoryAuthorizedEmails.get(email);
      if (rec) {
        rec.lastLoginAt = now;
        rec.updatedAt = now;
      }
    }
  } catch (err) {
    console.warn('[AUTHORIZED_EMAIL_LAST_LOGIN_WARN]', err);
  }
}

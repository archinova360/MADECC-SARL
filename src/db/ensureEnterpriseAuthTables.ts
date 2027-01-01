import { pool, getOrInitPool } from './index.ts';

export interface RoleSeed {
  slug: string;
  name: string;
  department: string;
  portalSlug: string;
  description: string;
  permissions: string[];
}

export const INITIAL_PERMISSION_SEEDS: { code: string; name: string; module: string; description: string }[] = [
  { code: 'platform:manage', name: 'Manage Platform', module: 'platform', description: 'Full control over platform settings, ownership, and security.' },
  { code: 'ownership:manage', name: 'Manage Ownership', module: 'platform', description: 'Manage Super Admin claiming allowlist and administrator succession.' },
  { code: 'domains:manage', name: 'Manage Domains', module: 'domains', description: 'Register, configure, verify, and activate connected domains.' },
  { code: 'tenants:manage', name: 'Manage Tenants', module: 'tenants', description: 'Create, edit, and isolate business tenants.' },
  { code: 'roles:manage', name: 'Manage Roles & Permissions', module: 'identity', description: 'Create and edit roles and permission assignments.' },
  { code: 'staff:manage', name: 'Manage Staff Accounts', module: 'hr', description: 'Provision, suspend, invite, and update staff accounts.' },
  { code: 'audit:view', name: 'View Security Audits', module: 'security', description: 'Inspect login, authentication, and configuration audit logs.' },
  { code: 'sessions:revoke', name: 'Revoke Sessions', module: 'security', description: 'Terminate active user and staff sessions.' },
  { code: 'hr:access', name: 'HR Portal Access', module: 'hr', description: 'Access staff records, leave, attendance, and recruitment.' },
  { code: 'finance:access', name: 'Finance Portal Access', module: 'finance', description: 'Access expenses, invoices, receipts, and financial reports.' },
  { code: 'projects:access', name: 'Projects Portal Access', module: 'projects', description: 'Access project tracking, assignments, and reports.' },
  { code: 'construction:access', name: 'Construction Portal Access', module: 'construction', description: 'Access site activities, inspections, schedules, and materials.' },
  { code: 'procurement:access', name: 'Procurement Portal Access', module: 'procurement', description: 'Access suppliers, purchase requests, and purchase orders.' },
  { code: 'inventory:access', name: 'Inventory Portal Access', module: 'inventory', description: 'Access stock counts, warehouse logs, and equipment registers.' },
  { code: 'real_estate:access', name: 'Real Estate Portal Access', module: 'real_estate', description: 'Access properties, listings, inquiries, and transactions.' },
  { code: 'marketing:access', name: 'Marketing Portal Access', module: 'marketing', description: 'Access campaigns, content, social channels, and analytics.' },
  { code: 'support:access', name: 'Support Portal Access', module: 'support', description: 'Access customer inquiries, support tickets, and complaints.' },
  { code: 'cms:manage', name: 'CMS & Content Management', module: 'content', description: 'Create, edit, and publish pages, blogs, and media.' },
  { code: 'it:manage', name: 'IT & Infrastructure', module: 'it', description: 'Monitor infrastructure health, integrations, and encryption status.' },
  { code: 'staff:self', name: 'Staff Self-Service', module: 'staff', description: 'Access own profile, announcements, and assigned tasks.' },
  { code: 'client:portal', name: 'External Client Portal', module: 'client', description: 'View assigned client projects, invoices, and deliverables.' },
];

export const INITIAL_ROLE_SEEDS: RoleSeed[] = [
  { slug: 'super_admin', name: 'Super Admin', department: 'Executive', portalSlug: 'admin', description: 'Ultimate platform owner with full multi-domain, identity, security, and infrastructure control.', permissions: INITIAL_PERMISSION_SEEDS.map((p) => p.code) },
  { slug: 'administrator', name: 'Administrator', department: 'Executive', portalSlug: 'admin', description: 'Senior platform administrator without ownership transfer rights.', permissions: ['domains:manage', 'tenants:manage', 'staff:manage', 'roles:manage', 'audit:view', 'sessions:revoke', 'cms:manage', 'hr:access', 'finance:access', 'projects:access', 'construction:access', 'procurement:access', 'inventory:access', 'real_estate:access', 'marketing:access', 'support:access', 'it:manage', 'staff:self'] },
  { slug: 'operations_manager', name: 'Operations Manager', department: 'Operations', portalSlug: 'projects', description: 'Oversees projects, construction delivery, procurement, and operational reporting.', permissions: ['projects:access', 'construction:access', 'procurement:access', 'inventory:access', 'hr:access', 'staff:self'] },
  { slug: 'general_manager', name: 'General Manager', department: 'Executive', portalSlug: 'admin', description: 'Executive oversight across all business divisions and reports.', permissions: ['hr:access', 'finance:access', 'projects:access', 'construction:access', 'procurement:access', 'real_estate:access', 'marketing:access', 'support:access', 'audit:view', 'staff:self'] },
  { slug: 'hr_manager', name: 'Human Resources Manager', department: 'Human Resources', portalSlug: 'hr', description: 'Manages staff records, recruitment, attendance, leave, and performance.', permissions: ['hr:access', 'staff:manage', 'staff:self'] },
  { slug: 'finance_manager', name: 'Finance Manager', department: 'Finance', portalSlug: 'finance', description: 'Manages budgets, invoices, receipts, approvals, and financial statements.', permissions: ['finance:access', 'procurement:access', 'staff:self'] },
  { slug: 'accountant', name: 'Accountant', department: 'Finance', portalSlug: 'finance', description: 'Handles bookkeeping, payment receipts, expenses, and reconciliations.', permissions: ['finance:access', 'staff:self'] },
  { slug: 'project_manager', name: 'Project Manager', department: 'Engineering', portalSlug: 'projects', description: 'Leads project schedules, tasks, documentation, and client progress updates.', permissions: ['projects:access', 'construction:access', 'staff:self'] },
  { slug: 'construction_manager', name: 'Construction Manager', department: 'Construction', portalSlug: 'construction', description: 'Directs field execution, site teams, safety, and material schedules.', permissions: ['construction:access', 'projects:access', 'inventory:access', 'staff:self'] },
  { slug: 'civil_engineer', name: 'Civil Engineer', department: 'Engineering', portalSlug: 'construction', description: 'Structural calculations, site inspections, QA/QC, and technical drawings.', permissions: ['construction:access', 'projects:access', 'staff:self'] },
  { slug: 'architect', name: 'Architect', department: 'Architecture', portalSlug: 'projects', description: 'Architectural designs, BIM deliverables, and client reviews.', permissions: ['projects:access', 'real_estate:access', 'staff:self'] },
  { slug: 'site_supervisor', name: 'Site Supervisor', department: 'Construction', portalSlug: 'construction', description: 'Daily site logs, workforce tracking, safety checks, and inspections.', permissions: ['construction:access', 'inventory:access', 'staff:self'] },
  { slug: 'procurement_officer', name: 'Procurement Officer', department: 'Procurement', portalSlug: 'procurement', description: 'Manages supplier vetting, purchase requests, purchase orders, and deliveries.', permissions: ['procurement:access', 'inventory:access', 'staff:self'] },
  { slug: 'inventory_officer', name: 'Inventory Officer', department: 'Logistics', portalSlug: 'inventory', description: 'Tracks warehouse stock, tool assignments, and delivery receipts.', permissions: ['inventory:access', 'procurement:access', 'staff:self'] },
  { slug: 'real_estate_manager', name: 'Real Estate Manager', department: 'Real Estate', portalSlug: 'real-estate', description: 'Manages properties, listings, inquiries, documentation, and transactions.', permissions: ['real_estate:access', 'staff:self'] },
  { slug: 'sales_marketing_officer', name: 'Sales and Marketing Officer', department: 'Marketing', portalSlug: 'marketing', description: 'Runs campaigns, social media links, promotional assets, and website analytics.', permissions: ['marketing:access', 'cms:manage', 'staff:self'] },
  { slug: 'customer_support_officer', name: 'Customer Support Officer', department: 'Support', portalSlug: 'support', description: 'Handles client inquiries, support tickets, complaints, and follow-ups.', permissions: ['support:access', 'staff:self'] },
  { slug: 'it_administrator', name: 'IT Administrator', department: 'IT', portalSlug: 'it', description: 'Maintains system integrations, security monitoring, and hosting health.', permissions: ['it:manage', 'domains:manage', 'audit:view', 'sessions:revoke', 'staff:self'] },
  { slug: 'content_manager', name: 'Content Manager', department: 'Communications', portalSlug: 'marketing', description: 'Publishes articles, website pages, SEO metadata, and media assets.', permissions: ['cms:manage', 'marketing:access', 'staff:self'] },
  { slug: 'receptionist', name: 'Receptionist', department: 'Administration', portalSlug: 'support', description: 'Logs visitor inquiries, consultation requests, and appointment schedules.', permissions: ['support:access', 'staff:self'] },
  { slug: 'general_staff', name: 'General Staff', department: 'General', portalSlug: 'staff', description: 'Standard staff access to announcements, tasks, and personal profile.', permissions: ['staff:self'] },
  { slug: 'external_client', name: 'External Client', department: 'Clients', portalSlug: 'client-portal', description: 'External client access to assigned projects, invoices, and progress updates.', permissions: ['client:portal'] },
  { slug: 'tenant_administrator', name: 'Tenant Administrator', department: 'Tenants', portalSlug: 'admin', description: 'Scoped administrator for a single connected business tenant.', permissions: ['staff:manage', 'cms:manage', 'projects:access', 'hr:access', 'finance:access', 'staff:self'] },
];

export const DEFAULT_CLAIM_ALLOWLIST_EMAILS = [
  'archinova360@gmail.com',
  'madeccco@gmail.com',
];

let enterpriseTablesEnsured = false;

export async function ensureEnterpriseAuthTables(): Promise<boolean> {
  const activePool = pool || getOrInitPool();
  if (!activePool) return false;
  if (enterpriseTablesEnsured) return true;

  const client = await activePool.connect();
  try {
    const ddlStatements: string[] = [
      `CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        uid TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'client',
        admin_role TEXT DEFAULT 'STANDARD',
        corporate_permissions JSONB,
        theme TEXT NOT NULL DEFAULT 'dark',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS user_credentials (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        hash_algorithm TEXT NOT NULL DEFAULT 'argon2id',
        must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
        password_changed_at TIMESTAMP,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TIMESTAMP,
        email_verified_at TIMESTAMP,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        last_login_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_user_credentials_email ON user_credentials (LOWER(email))`,
      `CREATE TABLE IF NOT EXISTS roles (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        department TEXT NOT NULL DEFAULT 'General',
        portal_slug TEXT NOT NULL DEFAULT 'staff',
        is_system BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS permissions (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        module TEXT NOT NULL DEFAULT 'core',
        description TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS role_permissions (
        id SERIAL PRIMARY KEY,
        role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (role_id, permission_id)
      )`,
      `CREATE TABLE IF NOT EXISTS user_roles (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        tenant_id INTEGER,
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        assigned_by TEXT NOT NULL DEFAULT 'system',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, role_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles (user_id)`,
      `CREATE TABLE IF NOT EXISTS user_permissions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
        effect TEXT NOT NULL DEFAULT 'ALLOW',
        assigned_by TEXT NOT NULL DEFAULT 'system',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, permission_id)
      )`,
      `CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        email TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        requested_domain TEXT,
        redirect_uri TEXT,
        expires_at TIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        ip_address TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_password_reset_hash ON password_reset_tokens (token_hash)`,
      `CREATE TABLE IF NOT EXISTS email_verification_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        email TEXT NOT NULL,
        purpose TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        code_hash TEXT,
        requested_domain TEXT,
        expires_at TIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_email_verify_hash ON email_verification_tokens (token_hash)`,
      `CREATE TABLE IF NOT EXISTS login_audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        email TEXT,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        domain TEXT,
        tenant_id INTEGER,
        ip_address TEXT,
        user_agent TEXT,
        details TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_login_audit_created ON login_audit_logs (created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS super_admin_claim_allowlist (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        notes TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        added_by TEXT NOT NULL DEFAULT 'system_seed',
        claimed_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS platform_ownership (
        id INTEGER PRIMARY KEY DEFAULT 1,
        claimed BOOLEAN NOT NULL DEFAULT FALSE,
        claimed_by_user_id INTEGER,
        claimed_by_email TEXT,
        claimed_at TIMESTAMP,
        claim_disabled BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS staff_profiles (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE,
        employee_number TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        department TEXT NOT NULL DEFAULT 'General',
        position TEXT NOT NULL DEFAULT 'Staff Member',
        job_description TEXT NOT NULL DEFAULT '',
        portal_slug TEXT NOT NULL DEFAULT 'staff',
        tenant_id INTEGER,
        activation_date TEXT,
        phone TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING_INVITE',
        created_by TEXT NOT NULL DEFAULT 'system',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS domain_settings (
        id SERIAL PRIMARY KEY,
        tenant_domain_id INTEGER NOT NULL UNIQUE,
        domain TEXT NOT NULL UNIQUE,
        tenant_id INTEGER,
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        default_portal_slug TEXT NOT NULL DEFAULT 'home',
        redirect_to_domain TEXT,
        require_https BOOLEAN NOT NULL DEFAULT TRUE,
        ssl_status TEXT NOT NULL DEFAULT 'UNKNOWN',
        site_name TEXT NOT NULL DEFAULT 'MADECC GROUP',
        tagline TEXT NOT NULL DEFAULT '',
        logo_url TEXT DEFAULT '',
        favicon_url TEXT DEFAULT '',
        brand_primary_color TEXT NOT NULL DEFAULT '#f59e0b',
        brand_bg_color TEXT NOT NULL DEFAULT '#0a0a0b',
        seo_title TEXT DEFAULT '',
        seo_description TEXT DEFAULT '',
        email_sender_name TEXT DEFAULT 'MADECC GROUP',
        email_sender_address TEXT DEFAULT '',
        ga4_measurement_id TEXT DEFAULT '',
        adsense_publisher_id TEXT DEFAULT '',
        public_content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS domain_integrations (
        id SERIAL PRIMARY KEY,
        domain_id INTEGER NOT NULL REFERENCES domain_settings(id) ON DELETE CASCADE,
        integration_key TEXT NOT NULL,
        display_name TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        secrets_encrypted TEXT,
        updated_by TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (domain_id, integration_key)
      )`,
      `CREATE TABLE IF NOT EXISTS domain_verification_records (
        id SERIAL PRIMARY KEY,
        domain_id INTEGER NOT NULL REFERENCES domain_settings(id) ON DELETE CASCADE,
        domain TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'DNS_TXT',
        record_host TEXT NOT NULL,
        record_value TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        last_checked_at TIMESTAMP,
        verified_at TIMESTAMP,
        last_error TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS cross_domain_auth_codes (
        id SERIAL PRIMARY KEY,
        code_hash TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        email TEXT NOT NULL,
        target_domain TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        portal_slug TEXT NOT NULL DEFAULT 'admin',
        expires_at TIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )`,
    ];

    for (const stmt of ddlStatements) {
      await client.query(stmt);
    }

    // Idempotent column upgrades for existing/older Neon PostgreSQL schemas
    const alterStatements: string[] = [
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS uid TEXT`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'client'`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_role TEXT DEFAULT 'STANDARD'`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS corporate_permissions JSONB`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'dark'`,
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW()`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS user_id INTEGER`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS email TEXT`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS password_hash TEXT`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS hash_algorithm TEXT NOT NULL DEFAULT 'argon2id'`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE'`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW()`,
      `ALTER TABLE user_credentials ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW()`,
      `ALTER TABLE platform_ownership ADD COLUMN IF NOT EXISTS claimed BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE platform_ownership ADD COLUMN IF NOT EXISTS claimed_by_user_id INTEGER`,
      `ALTER TABLE platform_ownership ADD COLUMN IF NOT EXISTS claimed_by_email TEXT`,
      `ALTER TABLE platform_ownership ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP`,
      `ALTER TABLE platform_ownership ADD COLUMN IF NOT EXISTS claim_disabled BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE platform_ownership ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW()`,
      `ALTER TABLE super_admin_claim_allowlist ADD COLUMN IF NOT EXISTS email TEXT`,
      `ALTER TABLE super_admin_claim_allowlist ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE super_admin_claim_allowlist ADD COLUMN IF NOT EXISTS added_by TEXT NOT NULL DEFAULT 'system_seed'`,
      `ALTER TABLE super_admin_claim_allowlist ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP`,
      `ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS user_id INTEGER`,
      `ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS role_id INTEGER`,
      `ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS tenant_id INTEGER`,
      `ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS assigned_by TEXT NOT NULL DEFAULT 'system'`,
      `ALTER TABLE roles ADD COLUMN IF NOT EXISTS slug TEXT`,
      `ALTER TABLE roles ADD COLUMN IF NOT EXISTS name TEXT`,
      `ALTER TABLE roles ADD COLUMN IF NOT EXISTS portal_slug TEXT NOT NULL DEFAULT 'staff'`,
      `ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE login_audit_logs ADD COLUMN IF NOT EXISTS tenant_id INTEGER`,
      `ALTER TABLE login_audit_logs ADD COLUMN IF NOT EXISTS domain TEXT`,
      `ALTER TABLE login_audit_logs ADD COLUMN IF NOT EXISTS ip_address TEXT`,
      `ALTER TABLE login_audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT`,
    ];
    for (const stmt of alterStatements) {
      await client.query(stmt);
    }

    // Backfill uid for any pre-existing user rows missing it
    await client.query(`UPDATE users SET uid = 'neon_' || id::text WHERE uid IS NULL OR uid = ''`).catch(() => {});

    // Auto-repair legacy NOT NULL columns with missing defaults (prevents 23502 on older Neon schemas)
    // and restore missing sequences on integer `id` columns.
    const managedTables = ['users', 'user_credentials', 'user_roles', 'roles', 'super_admin_claim_allowlist', 'platform_ownership'];
    const protectedRequired = new Set(['id', 'uid', 'email', 'user_id', 'role_id', 'password_hash', 'slug']);
    const safeIdent = (val: unknown): string | null => {
      const s = String(val || '');
      return /^[a-z_][a-z0-9_]*$/i.test(s) ? s : null;
    };

    try {
      const colMeta = await client.query(
        `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND table_name = ANY($1::text[])
           AND is_nullable = 'NO'
           AND is_identity = 'NO'
           AND column_default IS NULL;`,
        [managedTables]
      );
      for (const row of colMeta.rows) {
        const tbl = safeIdent(row.table_name);
        const col = safeIdent(row.column_name);
        const dtype = String(row.data_type || '').toLowerCase();
        if (!tbl || !col) continue;

        // Restore missing auto-increment sequence for integer `id` primary keys
        if (col === 'id' && tbl !== 'platform_ownership' && (dtype === 'integer' || dtype === 'bigint' || dtype === 'smallint')) {
          const seqName = `${tbl}_id_seq`;
          await client.query(`CREATE SEQUENCE IF NOT EXISTS "${seqName}"`).catch(() => {});
          await client.query(`SELECT setval('"${seqName}"', COALESCE((SELECT MAX("id") FROM "${tbl}"), 0) + 1, false)`).catch(() => {});
          await client.query(`ALTER TABLE "${tbl}" ALTER COLUMN "id" SET DEFAULT nextval('"${seqName}"'::regclass)`).catch(() => {});
          continue;
        }

        if (tbl === 'users' && col === 'password_hash') {
          await client.query(`ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL`).catch(() => {});
          continue;
        }

        if (protectedRequired.has(col)) continue;

        let defaultExpr: string | null = null;
        if (dtype === 'boolean') defaultExpr = col === 'is_active' ? 'TRUE' : 'FALSE';
        else if (dtype.includes('timestamp')) defaultExpr = 'NOW()';
        else if (dtype === 'date') defaultExpr = 'CURRENT_DATE';
        else if (dtype === 'integer' || dtype === 'bigint' || dtype === 'smallint' || dtype === 'numeric' || dtype === 'double precision' || dtype === 'real') defaultExpr = '0';
        else if (dtype === 'jsonb') defaultExpr = "'{}'::jsonb";
        else if (dtype === 'json') defaultExpr = "'{}'::json";
        else if (dtype === 'uuid') defaultExpr = 'gen_random_uuid()';
        else if (dtype === 'text' || dtype === 'character varying' || dtype === 'character') {
          if (col === 'status') defaultExpr = "'ACTIVE'";
          else if (col === 'theme') defaultExpr = "'dark'";
          else if (col === 'hash_algorithm') defaultExpr = "'argon2id'";
          else if (col === 'role') defaultExpr = "'client'";
          else if (col === 'admin_role') defaultExpr = "'STANDARD'";
          else defaultExpr = "''";
        }
        if (defaultExpr) {
          await client.query(`ALTER TABLE "${tbl}" ALTER COLUMN "${col}" SET DEFAULT ${defaultExpr}`).catch((defErr: any) => {
            console.warn('[ENTERPRISE_AUTH_DEFAULT_WARN]', `${tbl}.${col}`, defErr?.message || defErr);
          });
        }
      }
    } catch (metaErr: any) {
      console.warn('[ENTERPRISE_AUTH_COLMETA_WARN]', metaErr?.message || metaErr);
    }

    // Ensure singleton ownership row exists (unclaimed until securely claimed)
    await client.query(`
      INSERT INTO platform_ownership (id, claimed, claim_disabled, updated_at)
      VALUES (1, FALSE, FALSE, NOW())
      ON CONFLICT (id) DO NOTHING;
    `);

    // Seed default authorized claiming emails (idempotent — never overwrites removed rows if already seeded once)
    const countAllow = await client.query(`SELECT COUNT(*)::int AS cnt FROM super_admin_claim_allowlist;`);
    if ((countAllow.rows[0]?.cnt ?? 0) === 0) {
      for (const email of DEFAULT_CLAIM_ALLOWLIST_EMAILS) {
        await client.query(
          `INSERT INTO super_admin_claim_allowlist (email, notes, is_active, added_by)
           VALUES ($1, 'Initial authorized claiming address', TRUE, 'system_seed')
           ON CONFLICT (email) DO NOTHING;`,
          [email.toLowerCase()]
        );
      }
    }

    // Seed permissions idempotently
    for (const p of INITIAL_PERMISSION_SEEDS) {
      await client.query(
        `INSERT INTO permissions (code, name, module, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING;`,
        [p.code, p.name, p.module, p.description]
      );
    }

    // Seed all 23 standard roles + default permission mappings idempotently
    for (const r of INITIAL_ROLE_SEEDS) {
      const roleRes = await client.query(
        `INSERT INTO roles (slug, name, description, department, portal_slug, is_system, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE, TRUE)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id;`,
        [r.slug, r.name, r.description, r.department, r.portalSlug]
      );
      const roleId = roleRes.rows[0]?.id;
      if (roleId && r.permissions.length > 0) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT $1, id FROM permissions WHERE code = ANY($2::text[])
           ON CONFLICT (role_id, permission_id) DO NOTHING;`,
          [roleId, r.permissions]
        );
      }
    }

    enterpriseTablesEnsured = true;
    return true;
  } catch (err) {
    console.warn('[ENTERPRISE_AUTH_SCHEMA_WARN]', err);
    return false;
  } finally {
    client.release();
  }
}

export function resetEnterpriseTablesCacheForTests(): void {
  enterpriseTablesEnsured = false;
}

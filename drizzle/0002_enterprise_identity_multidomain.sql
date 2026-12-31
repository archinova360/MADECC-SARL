-- =============================================================================
-- Migration: 0002_enterprise_identity_multidomain.sql
-- Purpose:   Strictly additive Neon PostgreSQL enterprise identity, Argon2id
--            credentials, RBAC (23+ configurable roles), Super Admin claiming,
--            staff provisioning, multi-domain settings, DNS verification, and
--            short-lived cross-domain authorization codes.
-- Safety:    Idempotent (CREATE TABLE IF NOT EXISTS). Does NOT drop, truncate,
--            or overwrite any existing tables or user records.
-- =============================================================================

-- UP

CREATE TABLE IF NOT EXISTS user_credentials (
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
);
CREATE INDEX IF NOT EXISTS idx_user_credentials_email ON user_credentials (LOWER(email));

CREATE TABLE IF NOT EXISTS roles (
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
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT 'core',
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id SERIAL PRIMARY KEY,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  tenant_id INTEGER,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles (user_id);

CREATE TABLE IF NOT EXISTS user_permissions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  effect TEXT NOT NULL DEFAULT 'ALLOW',
  assigned_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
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
);
CREATE INDEX IF NOT EXISTS idx_password_reset_hash ON password_reset_tokens (token_hash);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL, -- 'EMAIL_VERIFY' | 'STAFF_INVITE' | 'SUPER_ADMIN_CLAIM'
  token_hash TEXT NOT NULL UNIQUE,
  code_hash TEXT,
  requested_domain TEXT,
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_verify_hash ON email_verification_tokens (token_hash);

CREATE TABLE IF NOT EXISTS login_audit_logs (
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
);
CREATE INDEX IF NOT EXISTS idx_login_audit_created ON login_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS super_admin_claim_allowlist (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  added_by TEXT NOT NULL DEFAULT 'system_seed',
  claimed_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_ownership (
  id INTEGER PRIMARY KEY DEFAULT 1,
  claimed BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_by_user_id INTEGER,
  claimed_by_email TEXT,
  claimed_at TIMESTAMP,
  claim_disabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_profiles (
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
);

CREATE TABLE IF NOT EXISTS domain_settings (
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
);

CREATE TABLE IF NOT EXISTS domain_integrations (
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
);

CREATE TABLE IF NOT EXISTS domain_verification_records (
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
);

CREATE TABLE IF NOT EXISTS cross_domain_auth_codes (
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
);

-- DOWN (manual rollback reference only — never run automatically in production)
-- DROP TABLE IF EXISTS cross_domain_auth_codes;
-- DROP TABLE IF EXISTS domain_verification_records;
-- DROP TABLE IF EXISTS domain_integrations;
-- DROP TABLE IF EXISTS domain_settings;
-- DROP TABLE IF EXISTS staff_profiles;
-- DROP TABLE IF EXISTS platform_ownership;
-- DROP TABLE IF EXISTS super_admin_claim_allowlist;
-- DROP TABLE IF EXISTS login_audit_logs;
-- DROP TABLE IF EXISTS email_verification_tokens;
-- DROP TABLE IF EXISTS password_reset_tokens;
-- DROP TABLE IF EXISTS user_permissions;
-- DROP TABLE IF EXISTS user_roles;
-- DROP TABLE IF EXISTS role_permissions;
-- DROP TABLE IF EXISTS permissions;
-- DROP TABLE IF EXISTS roles;
-- DROP TABLE IF EXISTS user_credentials;

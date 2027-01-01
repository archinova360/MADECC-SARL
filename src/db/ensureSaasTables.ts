import { pool, getOrInitPool } from './index.ts';

let saasTablesReady = false;
let ensurePromise: Promise<void> | null = null;

export const DEFAULT_SAAS_PAYMENT_CONFIG = {
  momoNumbers: ['+237671063511', '+237683316486'],
  orangeMoneyNumbers: ['+237689115595', '+237640194505'],
  bankAccount: {
    accountName: 'MADECC GROUP SAAS / DIRECT SERVICES',
    bankName: 'UBA Cameroon / Afriland First Bank',
    accountNumber: 'CM21 10005 00012 34567890123 45',
    ibanOrSwift: 'UNAFCMCXXXX'
  },
  contactWhatsApp: '+237671063511',
  contactEmail: 'kreboya603@gmail.com',
  promoNote: 'Enjoy 2 Months Free with Annual Billing! Instant Workspace Activation.'
};

export async function ensureSaasTables(): Promise<void> {
  if (saasTablesReady) return;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    const activePool = pool || getOrInitPool();
    if (!activePool) {
      console.warn('[ENSURE_SAAS_TABLES] No database pool available.');
      return;
    }

    const client = await activePool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS tenants (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          legal_name TEXT,
          logo_url TEXT,
          favicon_url TEXT,
          brand_cover_url TEXT,
          primary_domain TEXT,
          custom_domain TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          publish_status TEXT NOT NULL DEFAULT 'PUBLISHED',
          published_version INTEGER NOT NULL DEFAULT 1,
          published_at TIMESTAMP DEFAULT NOW(),
          last_republished_at TIMESTAMP,
          plan_code TEXT NOT NULL DEFAULT 'ENTERPRISE',
          currency TEXT NOT NULL DEFAULT 'XAF',
          timezone TEXT DEFAULT 'Africa/Douala',
          phone TEXT,
          email TEXT,
          address TEXT,
          country TEXT DEFAULT 'Cameroon',
          settings JSONB,
          ai_credits_balance INTEGER NOT NULL DEFAULT 10000,
          storage_usage_bytes BIGINT NOT NULL DEFAULT 0,
          is_flagship BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS brand_cover_url TEXT;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS publish_status TEXT NOT NULL DEFAULT 'PUBLISHED';
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS published_version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS published_at TIMESTAMP DEFAULT NOW();
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS last_republished_at TIMESTAMP;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS storage_usage_bytes BIGINT NOT NULL DEFAULT 0;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'ACTIVE';
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMP;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS grace_ends_at TIMESTAMP;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS suspended_reason TEXT;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS last_expiry_notified_at TIMESTAMP;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS last_quota_notified_at TIMESTAMP;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS owner_user_id INTEGER;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_read_only BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS website_template TEXT NOT NULL DEFAULT 'modern-corporate';
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS website_published BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE;

        CREATE TABLE IF NOT EXISTS tenant_memberships (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          user_id TEXT NOT NULL,
          email TEXT NOT NULL,
          full_name TEXT,
          role TEXT NOT NULL DEFAULT 'MEMBER',
          permissions JSONB,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          invited_by TEXT,
          invited_at TIMESTAMP,
          last_active_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS plans (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT,
          monthly_price INTEGER NOT NULL,
          annual_price INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'XAF',
          max_users INTEGER NOT NULL DEFAULT 3,
          max_projects INTEGER NOT NULL DEFAULT 5,
          max_storage_gb INTEGER NOT NULL DEFAULT 5,
          ai_credits_monthly INTEGER NOT NULL DEFAULT 100,
          features JSONB,
          is_popular BOOLEAN DEFAULT FALSE,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          publish_status TEXT NOT NULL DEFAULT 'PUBLISHED',
          version INTEGER NOT NULL DEFAULT 1,
          published_at TIMESTAMP DEFAULT NOW(),
          display_order INTEGER NOT NULL DEFAULT 1,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        ALTER TABLE plans ADD COLUMN IF NOT EXISTS publish_status TEXT NOT NULL DEFAULT 'PUBLISHED';
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS published_at TIMESTAMP DEFAULT NOW();
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS max_records INTEGER NOT NULL DEFAULT 100;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS max_branches INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS api_requests_monthly INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS api_rate_limit_per_min INTEGER NOT NULL DEFAULT 60;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS whatsapp_sms_monthly INTEGER NOT NULL DEFAULT 50;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS emails_monthly INTEGER NOT NULL DEFAULT 500;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS max_file_uploads_mb INTEGER NOT NULL DEFAULT 10;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS enabled_modules JSONB DEFAULT '["dashboard","billing","website","users","enquiries","support","security"]'::jsonb;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS custom_restrictions JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS grace_period_days INTEGER NOT NULL DEFAULT 7;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS billing_cycle_days INTEGER NOT NULL DEFAULT 30;
        ALTER TABLE plans ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;

        CREATE TABLE IF NOT EXISTS subscriptions (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          plan_code TEXT NOT NULL,
          billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
          amount INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'XAF',
          status TEXT NOT NULL DEFAULT 'PENDING_CONFIRMATION',
          payment_method TEXT,
          payment_reference TEXT,
          sender_phone TEXT,
          proof_url TEXT,
          notes TEXT,
          start_date TIMESTAMP NOT NULL DEFAULT NOW(),
          renewal_date TIMESTAMP NOT NULL,
          confirmed_at TIMESTAMP,
          confirmed_by TEXT,
          thank_you_shown BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS proof_url TEXT;

        CREATE TABLE IF NOT EXISTS tenant_domains (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          domain TEXT NOT NULL UNIQUE,
          domain_type TEXT NOT NULL DEFAULT 'CUSTOM',
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          ssl_status TEXT DEFAULT 'PROVISIONED',
          verification_token TEXT,
          verified_at TIMESTAMP DEFAULT NOW(),
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS usage_events (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          user_id TEXT,
          event_type TEXT NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          unit TEXT NOT NULL DEFAULT 'credit',
          estimated_cost INTEGER DEFAULT 0,
          metadata JSONB,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS platform_audit_logs (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER,
          user_id TEXT,
          user_email TEXT,
          action TEXT NOT NULL,
          resource_type TEXT NOT NULL,
          resource_id TEXT,
          ip_address TEXT,
          metadata JSONB,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS saas_workspace_versions (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          version_number INTEGER NOT NULL,
          version_label TEXT NOT NULL,
          changelog TEXT,
          snapshot JSONB NOT NULL,
          publish_status TEXT NOT NULL DEFAULT 'DRAFT',
          created_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS saas_plan_versions (
          id SERIAL PRIMARY KEY,
          plan_id INTEGER NOT NULL,
          plan_code TEXT NOT NULL,
          version_number INTEGER NOT NULL,
          changelog TEXT,
          snapshot JSONB NOT NULL,
          created_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_websites (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL UNIQUE,
          slug TEXT NOT NULL UNIQUE,
          business_name TEXT NOT NULL,
          tagline TEXT NOT NULL DEFAULT '',
          logo_url TEXT NOT NULL DEFAULT '',
          favicon_url TEXT NOT NULL DEFAULT '',
          theme_template TEXT NOT NULL DEFAULT 'modern-corporate',
          primary_color TEXT NOT NULL DEFAULT '#0f172a',
          secondary_color TEXT NOT NULL DEFAULT '#f59e0b',
          accent_color TEXT NOT NULL DEFAULT '#0284c7',
          font_family TEXT NOT NULL DEFAULT 'Inter',
          hero_title TEXT NOT NULL DEFAULT '',
          hero_subtitle TEXT NOT NULL DEFAULT '',
          hero_cta_text TEXT NOT NULL DEFAULT 'Get in Touch',
          hero_cta_link TEXT NOT NULL DEFAULT '#contact',
          hero_image_url TEXT NOT NULL DEFAULT '',
          about_content TEXT NOT NULL DEFAULT '',
          services_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          gallery_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          blog_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          testimonials_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          faqs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          contact_email TEXT NOT NULL DEFAULT '',
          contact_phone TEXT NOT NULL DEFAULT '',
          whatsapp_number TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT '',
          country TEXT NOT NULL DEFAULT '',
          social_links_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          nav_links_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          footer_text TEXT NOT NULL DEFAULT '',
          seo_title TEXT NOT NULL DEFAULT '',
          seo_description TEXT NOT NULL DEFAULT '',
          og_image_url TEXT NOT NULL DEFAULT '',
          adsense_publisher_id TEXT NOT NULL DEFAULT '',
          custom_domain TEXT NOT NULL DEFAULT '',
          published BOOLEAN NOT NULL DEFAULT FALSE,
          maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
          maintenance_message TEXT NOT NULL DEFAULT 'We are currently updating our website. Please check back shortly.',
          published_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_records (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          record_type TEXT NOT NULL DEFAULT 'CUSTOMER',
          full_name TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          reference_code TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          notes TEXT NOT NULL DEFAULT '',
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_branches (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          code TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          manager_name TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_enquiries (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          source TEXT NOT NULL DEFAULT 'WEBSITE_CONTACT',
          sender_name TEXT NOT NULL,
          sender_email TEXT NOT NULL,
          sender_phone TEXT NOT NULL DEFAULT '',
          subject TEXT NOT NULL DEFAULT 'Website Enquiry',
          message TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'NEW',
          dedupe_hash TEXT,
          ip_address TEXT,
          smtp_notified BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_notifications (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL,
          category TEXT NOT NULL DEFAULT 'SYSTEM',
          severity TEXT NOT NULL DEFAULT 'INFO',
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          action_url TEXT,
          is_read BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_support_tickets (
          id SERIAL PRIMARY KEY,
          ticket_number TEXT NOT NULL UNIQUE,
          tenant_id INTEGER NOT NULL,
          created_by_email TEXT NOT NULL,
          subject TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'GENERAL',
          priority TEXT NOT NULL DEFAULT 'NORMAL',
          status TEXT NOT NULL DEFAULT 'OPEN',
          message TEXT NOT NULL,
          admin_reply TEXT,
          replied_by TEXT,
          replied_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS tenant_invoices (
          id SERIAL PRIMARY KEY,
          invoice_number TEXT NOT NULL UNIQUE,
          tenant_id INTEGER NOT NULL,
          subscription_id INTEGER,
          plan_code TEXT NOT NULL,
          billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
          amount INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'XAF',
          status TEXT NOT NULL DEFAULT 'PENDING',
          payment_method TEXT,
          payment_reference TEXT,
          payer_phone TEXT,
          proof_url TEXT,
          period_start TIMESTAMP,
          period_end TIMESTAMP,
          paid_at TIMESTAMP,
          verified_by TEXT,
          notes TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS email_delivery_logs (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER,
          category TEXT NOT NULL DEFAULT 'SYSTEM',
          recipient TEXT NOT NULL,
          subject TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'SENT',
          provider_source TEXT NOT NULL DEFAULT 'unconfigured',
          message_id TEXT,
          attempts INTEGER NOT NULL DEFAULT 1,
          error_message TEXT,
          payload_text TEXT,
          payload_html TEXT,
          last_attempt_at TIMESTAMP NOT NULL DEFAULT NOW(),
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
      `);

      // Useful additive indexes (guarded individually so existing DBs never fail)
      const indexSqls = [
        `CREATE INDEX IF NOT EXISTS idx_tenant_records_tenant ON tenant_records(tenant_id)`,
        `CREATE INDEX IF NOT EXISTS idx_tenant_branches_tenant ON tenant_branches(tenant_id)`,
        `CREATE INDEX IF NOT EXISTS idx_tenant_enquiries_tenant ON tenant_enquiries(tenant_id)`,
        `CREATE INDEX IF NOT EXISTS idx_tenant_notifications_tenant ON tenant_notifications(tenant_id, is_read)`,
        `CREATE INDEX IF NOT EXISTS idx_tenant_invoices_tenant ON tenant_invoices(tenant_id)`,
        `CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status ON email_delivery_logs(status, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_tenant ON email_delivery_logs(tenant_id, created_at DESC)`,
      ];
      for (const sqlStmt of indexSqls) {
        await client.query(sqlStmt).catch(() => {});
      }

      // Seed default plans if plans table is empty
      const planCount = await client.query(`SELECT COUNT(*)::int AS cnt FROM plans`);
      if ((planCount.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          INSERT INTO plans (
            code, name, description, monthly_price, annual_price, currency,
            max_users, max_projects, max_storage_gb, ai_credits_monthly,
            max_records, max_branches, api_requests_monthly, api_rate_limit_per_min,
            whatsapp_sms_monthly, emails_monthly, max_file_uploads_mb,
            enabled_modules, grace_period_days, billing_cycle_days,
            features, is_popular, status, publish_status, version, display_order
          )
          VALUES
          (
            'STARTER',
            'Starter Business Portal',
            'For small businesses, schools, contractors, and emerging teams launching an independently branded portal.',
            50000, 500000, 'XAF',
            3, 5, 5, 100,
            250, 1, 2000, 30,
            100, 500, 10,
            '["dashboard","billing","website","users","records","enquiries","branding","support","security"]'::jsonb,
            7, 30,
            '["Independent Branded Public Website","Up to 3 Staff Users & 250 Records","1 Branch / Department","2,000 API Requests/month","500 Branded Emails & 100 SMS/WhatsApp","5 GB Cloud Storage","Email & Ticket Support"]'::jsonb,
            false, 'ACTIVE', 'PUBLISHED', 1, 1
          ),
          (
            'PROFESSIONAL',
            'Professional Growth Suite',
            'For growing organizations requiring full CMS, multi-branch operations, API access, and automated communications.',
            100000, 1000000, 'XAF',
            15, 25, 25, 500,
            5000, 5, 25000, 120,
            1000, 5000, 25,
            '["dashboard","billing","website","cms","users","records","branches","branding","enquiries","communications","api","support","analytics","security"]'::jsonb,
            7, 30,
            '["Full Independent Website Builder & Custom Domain","Up to 15 Staff Users & 5,000 Records","5 Branches / Departments","25,000 API Requests/month (120 req/min)","5,000 Emails & 1,000 SMS/WhatsApp","25 GB Cloud Storage","Analytics, RBAC & Priority Support"]'::jsonb,
            true, 'ACTIVE', 'PUBLISHED', 1, 2
          ),
          (
            'ENTERPRISE',
            'Enterprise Cloud Platform',
            'Unlimited capacity platform for large institutions, multi-branch enterprises, and high-volume API ecosystems.',
            250000, 2500000, 'XAF',
            -1, -1, 100, 5000,
            -1, -1, 250000, 600,
            10000, 50000, 100,
            '["dashboard","billing","website","cms","users","records","branches","branding","enquiries","communications","api","support","analytics","security","projects","documents","crm"]'::jsonb,
            14, 30,
            '["Unlimited Staff Users & Records","Unlimited Branches & Locations","Custom Domain + Full White-Label Identity","250,000 API Requests/month (600 req/min)","50,000 Emails & 10,000 SMS/WhatsApp","100 GB Cloud Storage","Dedicated Account & 24/7 Support"]'::jsonb,
            false, 'ACTIVE', 'PUBLISHED', 1, 3
          )
          ON CONFLICT (code) DO NOTHING
        `);
      } else {
        // Backfill default enriched quotas/modules on existing plans only if still at narrow starter defaults
        await client.query(`
          UPDATE plans SET
            max_records = CASE WHEN code='ENTERPRISE' THEN -1 WHEN code='PROFESSIONAL' THEN 5000 ELSE 250 END,
            max_branches = CASE WHEN code='ENTERPRISE' THEN -1 WHEN code='PROFESSIONAL' THEN 5 ELSE 1 END,
            api_requests_monthly = CASE WHEN code='ENTERPRISE' THEN 250000 WHEN code='PROFESSIONAL' THEN 25000 ELSE 2000 END,
            api_rate_limit_per_min = CASE WHEN code='ENTERPRISE' THEN 600 WHEN code='PROFESSIONAL' THEN 120 ELSE 30 END,
            whatsapp_sms_monthly = CASE WHEN code='ENTERPRISE' THEN 10000 WHEN code='PROFESSIONAL' THEN 1000 ELSE 100 END,
            emails_monthly = CASE WHEN code='ENTERPRISE' THEN 50000 WHEN code='PROFESSIONAL' THEN 5000 ELSE 500 END,
            max_file_uploads_mb = CASE WHEN code='ENTERPRISE' THEN 100 WHEN code='PROFESSIONAL' THEN 25 ELSE 10 END,
            enabled_modules = CASE
              WHEN code='ENTERPRISE' THEN '["dashboard","billing","website","cms","users","records","branches","branding","enquiries","communications","api","support","analytics","security","projects","documents","crm"]'::jsonb
              WHEN code='PROFESSIONAL' THEN '["dashboard","billing","website","cms","users","records","branches","branding","enquiries","communications","api","support","analytics","security"]'::jsonb
              ELSE '["dashboard","billing","website","users","records","enquiries","branding","support","security"]'::jsonb
            END
          WHERE api_requests_monthly = 0
        `).catch(() => {});
      }

      // Seed starter tenants if tenants table is empty
      const tenantCount = await client.query(`SELECT COUNT(*)::int AS cnt FROM tenants`);
      if ((tenantCount.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          INSERT INTO tenants (name, slug, legal_name, logo_url, primary_domain, custom_domain, status, publish_status, published_version, plan_code, currency, timezone, phone, email, address, country, settings, ai_credits_balance, storage_usage_bytes, is_flagship, subscription_status, subscription_expires_at)
          VALUES
          (
            'MADECC GROUP',
            'madecc-construction',
            'MADECC Group (Individual establishment registration pending)',
            '/logo.png',
            'madecc-construction.madecccloud.com',
            'madeccgroup.online',
            'ACTIVE', 'PUBLISHED', 1, 'ENTERPRISE', 'XAF', 'Africa/Douala',
            '+237 671 063 511 / +237 683 316 486',
            'kreboya603@gmail.com',
            'Yaoundé, Cameroon',
            'Cameroon',
            '{"primaryColor":"#0f172a","secondaryColor":"#f59e0b","accentColor":"#2563eb","fontFamily":"Plus Jakarta Sans","tagline":"Building Cameroon''s Future — Civil Engineering, Construction & Multi-Division Enterprise","companyAddress":"Yaoundé, Cameroon","phone":"+237 671 063 511","email":"kreboya603@gmail.com","whatsappNumber":"+237671063511","taxNumber":"P030217852934P","currency":"XAF"}'::jsonb,
            50000, 3435973836, true, 'ACTIVE', NOW() + INTERVAL '365 days'
          )
          ON CONFLICT (slug) DO NOTHING
        `);
      } else {
        // Ensure existing active tenants have a non-null subscription_expires_at on flagship
        await client.query(`
          UPDATE tenants
          SET subscription_expires_at = NOW() + INTERVAL '365 days'
          WHERE is_flagship = TRUE AND subscription_expires_at IS NULL
        `).catch(() => {});
      }

      // Ensure every existing tenant has at least v1 in saas_workspace_versions
      const versionCount = await client.query(`SELECT COUNT(*)::int AS cnt FROM saas_workspace_versions`);
      if ((versionCount.rows[0]?.cnt || 0) === 0) {
        const allTenants = await client.query(`SELECT * FROM tenants ORDER BY id ASC`);
        for (const t of allTenants.rows) {
          await client.query(
            `INSERT INTO saas_workspace_versions (tenant_id, version_number, version_label, changelog, snapshot, publish_status, created_by)
             VALUES ($1, 1, 'v1.0', 'Initial live workspace baseline snapshot', $2::jsonb, $3, 'system')`,
            [t.id, JSON.stringify(t), t.publish_status || 'PUBLISHED']
          );
        }
      }

      // Ensure saas_platform_settings has persistent saas_payment_config and lifecycle policy
      await client.query(`
        CREATE TABLE IF NOT EXISTS saas_platform_settings (
          id SERIAL PRIMARY KEY,
          key TEXT NOT NULL UNIQUE,
          value JSONB,
          category TEXT NOT NULL DEFAULT 'saas',
          description TEXT,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_by TEXT
        )
      `);

      await client.query(
        `INSERT INTO saas_platform_settings (key, value, category, description, updated_by)
         VALUES ('saas_payment_config', $1::jsonb, 'saas', 'MADECC Cloud Direct Payment Receiving Accounts', 'system')
         ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify(DEFAULT_SAAS_PAYMENT_CONFIG)]
      );

      const defaultLifecyclePolicy = {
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
      await client.query(
        `INSERT INTO saas_platform_settings (key, value, category, description, updated_by)
         VALUES ('saas_lifecycle_policy', $1::jsonb, 'saas', 'Configurable subscription expiry, grace period, quota warning, and restoration policy', 'system')
         ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify(defaultLifecyclePolicy)]
      );

      // Seed initial platform audit log if empty
      const auditCount = await client.query(`SELECT COUNT(*)::int AS cnt FROM platform_audit_logs`);
      if ((auditCount.rows[0]?.cnt || 0) === 0) {
        await client.query(`
          INSERT INTO platform_audit_logs (tenant_id, user_id, user_email, action, resource_type, resource_id, metadata)
          VALUES
          (1, 'system', 'kreboya603@gmail.com', 'SAAS_PLATFORM_INITIALIZED', 'SAAS_WORKSPACE', '1', '{"note":"Multi-tenant SaaS ecosystem initialized in Neon PostgreSQL"}'::jsonb)
        `);
      }

      saasTablesReady = true;
    } catch (err) {
      console.error('[ENSURE_SAAS_TABLES_ERROR]', err);
      ensurePromise = null;
    } finally {
      client.release();
    }
  })();

  return ensurePromise;
}

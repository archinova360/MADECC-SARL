import { pool, getOrInitPool } from './index.ts';

let integrationsTablesEnsured = false;

/**
 * Strictly additive schema initializer for the Universal External Platform
 * Integrations, Synchronization, Domain/DNS Verification, and Visual Site
 * Builder modules. Never modifies or drops any existing MADECC table.
 */
export async function ensureIntegrationsTables(): Promise<void> {
  if (integrationsTablesEnsured) return;
  const activePool = pool || getOrInitPool();
  if (!activePool) {
    return;
  }

  try {
    const client = await activePool.connect();
    try {
      // 1. Connected external platform definitions (credentials encrypted server-side)
      await client.query(`
        CREATE TABLE IF NOT EXISTS external_integrations (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          adapter_type TEXT NOT NULL,
          description TEXT DEFAULT '',
          base_url TEXT DEFAULT '',
          auth_method TEXT NOT NULL DEFAULT 'manual',
          credentials_encrypted TEXT DEFAULT '',
          credential_hints_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          data_owner TEXT NOT NULL DEFAULT 'external_platform',
          sync_direction TEXT NOT NULL DEFAULT 'manual_only',
          sync_frequency TEXT NOT NULL DEFAULT 'manual',
          supported_data_types JSONB NOT NULL DEFAULT '[]'::jsonb,
          field_mappings JSONB NOT NULL DEFAULT '[]'::jsonb,
          conflict_resolution TEXT NOT NULL DEFAULT 'manual_review',
          status TEXT NOT NULL DEFAULT 'awaiting_credentials',
          last_test_at TIMESTAMP WITHOUT TIME ZONE,
          last_test_result JSONB,
          last_sync_at TIMESTAMP WITHOUT TIME ZONE,
          last_error TEXT,
          created_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 2. Real connection test & synchronization audit runs
      await client.query(`
        CREATE TABLE IF NOT EXISTS external_sync_runs (
          id SERIAL PRIMARY KEY,
          integration_id INTEGER REFERENCES external_integrations(id) ON DELETE CASCADE,
          integration_name TEXT NOT NULL DEFAULT '',
          adapter_type TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          direction TEXT NOT NULL DEFAULT 'manual_only',
          resource_type TEXT NOT NULL DEFAULT 'system',
          status TEXT NOT NULL DEFAULT 'RUNNING',
          items_processed INTEGER NOT NULL DEFAULT 0,
          items_created INTEGER NOT NULL DEFAULT 0,
          items_updated INTEGER NOT NULL DEFAULT 0,
          conflicts_detected INTEGER NOT NULL DEFAULT 0,
          summary TEXT DEFAULT '',
          details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          triggered_by TEXT,
          started_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          completed_at TIMESTAMP WITHOUT TIME ZONE
        );
      `);

      // 3. Explicit synchronization conflict queue requiring authorized resolution
      await client.query(`
        CREATE TABLE IF NOT EXISTS external_sync_conflicts (
          id SERIAL PRIMARY KEY,
          integration_id INTEGER REFERENCES external_integrations(id) ON DELETE CASCADE NOT NULL,
          resource_type TEXT NOT NULL,
          external_id TEXT NOT NULL,
          local_key TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          local_hash TEXT NOT NULL,
          remote_hash TEXT NOT NULL,
          local_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
          remote_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
          status TEXT NOT NULL DEFAULT 'PENDING',
          resolution_action TEXT,
          resolution_note TEXT,
          resolved_by TEXT,
          resolved_at TIMESTAMP WITHOUT TIME ZONE,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 4. Domain registrar, DNS verification, SSL status, and hosting target separation
      await client.query(`
        CREATE TABLE IF NOT EXISTS external_domain_mappings (
          id SERIAL PRIMARY KEY,
          domain_name TEXT NOT NULL UNIQUE,
          registrar_provider TEXT NOT NULL DEFAULT 'other',
          dns_provider TEXT NOT NULL DEFAULT 'manual',
          hosting_target_type TEXT NOT NULL DEFAULT 'madecc_node',
          target_endpoint TEXT DEFAULT '',
          integration_id INTEGER REFERENCES external_integrations(id) ON DELETE SET NULL,
          expected_records_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          last_dns_check_at TIMESTAMP WITHOUT TIME ZONE,
          last_dns_result_json JSONB,
          ssl_status TEXT NOT NULL DEFAULT 'unchecked',
          ssl_details_json JSONB,
          ssl_checked_at TIMESTAMP WITHOUT TIME ZONE,
          notes TEXT DEFAULT '',
          created_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 5. Visual website builder projects with cross-platform export/publish support
      await client.query(`
        CREATE TABLE IF NOT EXISTS external_builder_sites (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          description TEXT DEFAULT '',
          target_integration_id INTEGER REFERENCES external_integrations(id) ON DELETE SET NULL,
          target_platform TEXT NOT NULL DEFAULT 'standalone_html',
          theme_tokens_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          blocks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          seo_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          status TEXT NOT NULL DEFAULT 'DRAFT',
          last_published_at TIMESTAMP WITHOUT TIME ZONE,
          last_remote_id TEXT,
          last_remote_url TEXT,
          updated_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 6. Content sync hash ledger (prevents blind overwrites & enables accurate conflict detection)
      await client.query(`
        CREATE TABLE IF NOT EXISTS external_sync_ledger (
          id SERIAL PRIMARY KEY,
          integration_id INTEGER REFERENCES external_integrations(id) ON DELETE CASCADE NOT NULL,
          resource_type TEXT NOT NULL,
          local_key TEXT NOT NULL,
          external_id TEXT NOT NULL,
          last_local_hash TEXT NOT NULL,
          last_remote_hash TEXT NOT NULL,
          last_synced_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          UNIQUE (integration_id, resource_type, local_key)
        );
      `);

      // 7. Additive Virtual Builder Studio upgrades (visibility, header/footer/nav, revisions, components)
      await client.query(`
        ALTER TABLE external_builder_sites
          ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'DRAFT',
          ADD COLUMN IF NOT EXISTS header_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS footer_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS navigation_menu_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS responsive_settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS published_internal_slug TEXT,
          ADD COLUMN IF NOT EXISTS current_revision INTEGER NOT NULL DEFAULT 1;
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS external_builder_revisions (
          id SERIAL PRIMARY KEY,
          site_id INTEGER REFERENCES external_builder_sites(id) ON DELETE CASCADE NOT NULL,
          revision_number INTEGER NOT NULL DEFAULT 1,
          name TEXT NOT NULL,
          slug TEXT NOT NULL,
          snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          change_summary TEXT DEFAULT '',
          created_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS external_builder_components (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'section',
          description TEXT DEFAULT '',
          block_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          is_system BOOLEAN NOT NULL DEFAULT false,
          created_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      const compCountRes = await client.query(`SELECT count(*)::int AS cnt FROM external_builder_components`);
      if ((compCountRes.rows[0]?.cnt ?? 0) === 0) {
        const starterComponents = [
          {
            name: 'MADECC Executive Hero Banner',
            category: 'hero',
            description: 'Gold-accented engineering hero banner with dual action buttons.',
            block: {
              id: 'comp-hero-exec',
              type: 'hero',
              eyebrow: 'MADECC GROUP — Cameroon Engineering',
              heading: "Building Cameroon's Future with Precision Engineering",
              subheading: 'Structural design, turnkey construction, infrastructure drainage, and real estate development delivered to Eurocode standards.',
              ctaLabel: 'Request Technical Quote',
              ctaUrl: '/request-quote',
              secondaryCtaLabel: 'Explore Projects',
              secondaryCtaUrl: '/projects',
              alignment: 'left',
              style: { paddingY: 'spacious', maxWidth: 'standard', fontScale: 'base' },
              items: [],
            },
          },
          {
            name: 'Cameroon Delivery KPI Strip',
            category: 'metrics',
            description: '4-column tabular KPI showcase for engineering capacity and milestones.',
            block: {
              id: 'comp-metrics-kpi',
              type: 'metrics',
              eyebrow: 'Verified Delivery Record',
              heading: 'Operational Capacity & Engineering Standards',
              alignment: 'left',
              style: { paddingY: 'normal', maxWidth: 'standard', desktopColumns: 4, tabletColumns: 2 },
              items: [
                { title: 'Structural Compliance', value: 'Eurocode 2', description: 'Certified calculation notes & material lab testing' },
                { title: 'Core Hubs', value: 'Yaoundé · Douala', description: 'Active field supervision teams across Cameroon' },
                { title: 'Cost Transparency', value: 'Stage BOQ', description: 'Milestone valuations and real-time client reporting' },
                { title: 'Turnkey Scope', value: 'Design–Build', description: 'Civil works, infrastructure & property delivery' },
              ],
            },
          },
          {
            name: '4-Division Capabilities Grid',
            category: 'features',
            description: 'Structured overview of Construction, Infrastructure, Real Estate & Technology.',
            block: {
              id: 'comp-features-divisions',
              type: 'features',
              eyebrow: 'Integrated Divisions',
              heading: 'Multidisciplinary Execution Under One Roof',
              subheading: 'Each project combines site supervision, quantity surveying, and digital progress tracking.',
              alignment: 'left',
              style: { paddingY: 'normal', maxWidth: 'standard', desktopColumns: 3, tabletColumns: 2 },
              items: [
                { title: 'Civil Construction', description: 'Residential villas, multi-storey commercial complexes, and industrial structures.' },
                { title: 'Hydraulic & Road Infrastructure', description: 'Stormwater drainage, retaining walls, earthworks, and urban roadworks.' },
                { title: 'Real Estate & Engineering Tech', description: 'Feasibility modeling, investment estates, and live Client Portal tracking.' },
              ],
            },
          },
          {
            name: 'Engineering Desk Consultation CTA',
            category: 'cta',
            description: 'High-contrast conversion section linking directly to quote & consultation workflow.',
            block: {
              id: 'comp-cta-desk',
              type: 'cta',
              eyebrow: 'Project Initiation',
              heading: 'Ready to Scope Your Site or Technical Tender?',
              subheading: 'Submit architectural briefs or site coordinates to receive a structured BOQ estimate and schedule.',
              ctaLabel: 'Request Engineering Consultation',
              ctaUrl: '/contact',
              secondaryCtaLabel: 'Calculate Budget',
              secondaryCtaUrl: '/calculator',
              alignment: 'center',
              style: { paddingY: 'normal', maxWidth: 'standard' },
              items: [],
            },
          },
        ];

        for (const item of starterComponents) {
          await client.query(
            `INSERT INTO external_builder_components (name, category, description, block_json, is_system, created_by)
             VALUES ($1, $2, $3, $4::jsonb, true, 'System Seeder')`,
            [item.name, item.category, item.description, JSON.stringify(item.block)]
          );
        }
      }

      integrationsTablesEnsured = true;
      console.log('✅ [DATABASE] Universal platform integration tables verified.');
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.warn('⚠️ [DATABASE WARN] Could not verify integration tables:', err?.message || err);
  }
}

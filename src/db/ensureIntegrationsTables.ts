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

      integrationsTablesEnsured = true;
      console.log('✅ [DATABASE] Universal platform integration tables verified.');
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.warn('⚠️ [DATABASE WARN] Could not verify integration tables:', err?.message || err);
  }
}

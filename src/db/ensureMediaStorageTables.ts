import { pool, getOrInitPool } from './index.ts';

export const PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB (10,737,418,240 bytes)
export const DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES = 200 * 1024 * 1024 * 1024; // 200 GiB (214,748,364,800 bytes)
export const DEFAULT_SINGLE_FILE_MAX_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB direct upload single-file ceiling
export const DEFAULT_FS_OVERHEAD_RESERVE_BYTES = 15 * 1024 * 1024 * 1024; // 15 GiB reserved for filesystem overhead/journal/safety

let mediaStorageTablesEnsured = false;
let ensureInFlight: Promise<void> | null = null;

/**
 * Strictly additive, idempotent, zero-breakage initializer for the
 * MADECC-Owned 200 GB Media Library quota, checksums, telemetry,
 * access logs, fallback/failure ledger, threshold alerts, and backup/recovery tables.
 *
 * SAFETY GUARANTEES:
 * - Never drops, renames, truncates, or modifies existing column types.
 * - Never updates, overwrites, or deletes existing `media_library` rows.
 * - Safe across concurrent dev and Netlify serverless cold starts.
 */
export async function ensureMediaStorageTables(force = false): Promise<void> {
  if (mediaStorageTablesEnsured && !force) return;
  if (ensureInFlight && !force) return ensureInFlight;

  const activePool = pool || getOrInitPool();
  if (!activePool) {
    return;
  }

  const run = async () => {
    const client = await activePool.connect();
    try {
      await client.query(`
        -- 1. Singleton quota, alert threshold & backup schedule configuration for MADECC Media Library
        CREATE TABLE IF NOT EXISTS media_storage_config (
          id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          library_name TEXT NOT NULL DEFAULT 'MADECC Group Media Library',
          previous_quota_bytes BIGINT NOT NULL DEFAULT ${PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES},
          allocated_quota_bytes BIGINT NOT NULL DEFAULT ${DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES},
          single_file_max_bytes BIGINT NOT NULL DEFAULT ${DEFAULT_SINGLE_FILE_MAX_BYTES},
          filesystem_overhead_reserve_bytes BIGINT NOT NULL DEFAULT ${DEFAULT_FS_OVERHEAD_RESERVE_BYTES},
          alert_threshold_monitoring INTEGER NOT NULL DEFAULT 70,
          alert_threshold_warning INTEGER NOT NULL DEFAULT 80,
          alert_threshold_high INTEGER NOT NULL DEFAULT 90,
          alert_threshold_critical INTEGER NOT NULL DEFAULT 95,
          alert_threshold_full INTEGER NOT NULL DEFAULT 100,
          last_alert_level TEXT DEFAULT 'NORMAL',
          last_alert_percent DOUBLE PRECISION DEFAULT 0,
          last_alert_notified_at TIMESTAMP,
          preferred_order JSONB NOT NULL DEFAULT '["cloudinary","supabase","madecc_library"]'::jsonb,
          persistent_backend_mode TEXT DEFAULT 'madecc_owned',
          backup_schedule_cron TEXT NOT NULL DEFAULT '0 2 * * *',
          backup_retention_days INTEGER NOT NULL DEFAULT 30,
          backup_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          backup_target_label TEXT DEFAULT 'Separate MADECC Backup Volume',
          updated_by TEXT DEFAULT 'MADECC Storage Upgrade',
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        -- Additive columns if media_storage_config was created before backup schedule fields
        ALTER TABLE media_storage_config ADD COLUMN IF NOT EXISTS filesystem_overhead_reserve_bytes BIGINT NOT NULL DEFAULT ${DEFAULT_FS_OVERHEAD_RESERVE_BYTES};
        ALTER TABLE media_storage_config ADD COLUMN IF NOT EXISTS backup_schedule_cron TEXT NOT NULL DEFAULT '0 2 * * *';
        ALTER TABLE media_storage_config ADD COLUMN IF NOT EXISTS backup_retention_days INTEGER NOT NULL DEFAULT 30;
        ALTER TABLE media_storage_config ADD COLUMN IF NOT EXISTS backup_enabled BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE media_storage_config ADD COLUMN IF NOT EXISTS backup_target_label TEXT DEFAULT 'Separate MADECC Backup Volume';

        -- 2. Upload events ledger (real failures, fallback transitions, quota rejections)
        CREATE TABLE IF NOT EXISTS media_upload_events (
          id SERIAL PRIMARY KEY,
          filename TEXT NOT NULL,
          mime_type TEXT,
          file_type TEXT DEFAULT 'image',
          category TEXT DEFAULT 'General',
          file_size BIGINT NOT NULL DEFAULT 0,
          attempted_provider TEXT NOT NULL,
          resolved_provider TEXT,
          status TEXT NOT NULL DEFAULT 'FAILED',
          error_code TEXT,
          error_message TEXT,
          fallback_chain JSONB,
          performed_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_media_upload_events_created_at
          ON media_upload_events (created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_media_upload_events_status
          ON media_upload_events (status, created_at DESC);

        -- 3. Immutable threshold alert & admin notification audit log (70/80/90/95/100%)
        CREATE TABLE IF NOT EXISTS media_storage_alerts (
          id SERIAL PRIMARY KEY,
          level TEXT NOT NULL,
          threshold_percent INTEGER NOT NULL,
          usage_percent DOUBLE PRECISION NOT NULL,
          used_bytes BIGINT NOT NULL DEFAULT 0,
          quota_bytes BIGINT NOT NULL DEFAULT ${DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES},
          message TEXT NOT NULL,
          email_notified BOOLEAN NOT NULL DEFAULT FALSE,
          acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
          acknowledged_by TEXT,
          acknowledged_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_media_storage_alerts_created_at
          ON media_storage_alerts (created_at DESC);

        -- 4. Media access & delivery security audit log (downloads, private access grants/denials, checksum checks)
        CREATE TABLE IF NOT EXISTS media_access_logs (
          id SERIAL PRIMARY KEY,
          media_id INTEGER,
          filename TEXT,
          action TEXT NOT NULL,
          access_level TEXT DEFAULT 'public',
          actor_email TEXT,
          ip_hash TEXT,
          status_code INTEGER NOT NULL DEFAULT 200,
          bytes_served BIGINT NOT NULL DEFAULT 0,
          storage_provider TEXT,
          user_agent TEXT,
          reason TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_media_access_logs_created_at
          ON media_access_logs (created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_media_access_logs_media_id
          ON media_access_logs (media_id, created_at DESC);

        -- 5. Backup snapshots & recovery verification log (tracked SEPARATELY from 200 GB usable library quota!)
        CREATE TABLE IF NOT EXISTS media_backup_runs (
          id SERIAL PRIMARY KEY,
          snapshot_id TEXT NOT NULL UNIQUE,
          backend_mode TEXT NOT NULL,
          backup_location TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'COMPLETED',
          files_backed_up INTEGER NOT NULL DEFAULT 0,
          backup_bytes BIGINT NOT NULL DEFAULT 0,
          manifest_sha256 TEXT,
          verified_ok BOOLEAN NOT NULL DEFAULT FALSE,
          restore_tested_at TIMESTAMP,
          restore_test_status TEXT,
          restore_test_details TEXT,
          triggered_by TEXT DEFAULT 'Admin',
          notes TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_media_backup_runs_created_at
          ON media_backup_runs (created_at DESC);
      `);

      // 6. Strictly additive nullable telemetry/security columns on existing media_library (zero row mutations!)
      await client.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'media_library'
          ) THEN
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS storage_tier TEXT;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS verified_bytes BIGINT;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS fallback_from TEXT;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS size_verified_at TIMESTAMP;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS sha256_checksum TEXT;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS access_level TEXT;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS storage_node TEXT;
            ALTER TABLE media_library ADD COLUMN IF NOT EXISTS backup_verified_at TIMESTAMP;
          END IF;
        END $$;
      `);

      // 7. Seed default 200 GB allocation row if absent (respects MEDIA_LIBRARY_QUOTA_GB override if set)
      const envQuotaGb = Number(process.env.MEDIA_LIBRARY_QUOTA_GB || 0);
      const targetQuotaBytes =
        Number.isFinite(envQuotaGb) && envQuotaGb >= 1 && envQuotaGb <= 10240
          ? Math.round(envQuotaGb * 1024 * 1024 * 1024)
          : DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES;

      await client.query(
        `
          INSERT INTO media_storage_config (
            id,
            library_name,
            previous_quota_bytes,
            allocated_quota_bytes,
            single_file_max_bytes,
            preferred_order,
            persistent_backend_mode,
            updated_by
          )
          VALUES (1, 'MADECC Group Media Library', $1, $2, $3, '["cloudinary","supabase","madecc_library"]'::jsonb, 'madecc_owned', 'System 10GB-to-200GB Upgrade')
          ON CONFLICT (id) DO NOTHING;
        `,
        [PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES, targetQuotaBytes, DEFAULT_SINGLE_FILE_MAX_BYTES]
      );

      // Upgrade legacy 10 GB exact value to 200 GB total if present
      await client.query(
        `
          UPDATE media_storage_config
          SET previous_quota_bytes = $1,
              allocated_quota_bytes = $2,
              persistent_backend_mode = 'madecc_owned',
              updated_by = 'System 10GB-to-200GB Upgrade',
              updated_at = NOW()
          WHERE id = 1
            AND allocated_quota_bytes = $1
            AND $2 > $1;
        `,
        [PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES, targetQuotaBytes]
      );

      mediaStorageTablesEnsured = true;
    } finally {
      client.release();
    }
  };

  ensureInFlight = run().finally(() => {
    ensureInFlight = null;
  });

  return ensureInFlight;
}

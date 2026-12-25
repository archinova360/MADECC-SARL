import { pool, getOrInitPool } from './index.ts';

let sustainabilityTablesEnsured = false;
let ensureInFlight: Promise<void> | null = null;

/**
 * Strictly additive, idempotent, zero-breakage initializer for the
 * MADECC Sustainability & ESG CMS tables on Neon PostgreSQL.
 *
 * SAFETY GUARANTEES:
 * - Never drops, renames, truncates, or modifies existing column types.
 * - Never updates, overwrites, or deletes existing production rows.
 * - Safe across concurrent dev and Netlify serverless cold starts.
 */
export async function ensureSustainabilityTables(force = false): Promise<void> {
  if (sustainabilityTablesEnsured && !force) return;
  if (ensureInFlight && !force) return ensureInFlight;

  const activePool = pool || getOrInitPool();
  if (!activePool) {
    return;
  }

  const run = async () => {
    const client = await activePool.connect();
    try {
      // 1. Ensure existing core sustainability tables exist (no-op if already present)
      await client.query(`
        CREATE TABLE IF NOT EXISTS sustainability_content (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL DEFAULT 'Sustainability & Social Impact',
          hero_subtitle TEXT NOT NULL DEFAULT 'Building responsibly. Creating lasting value.',
          introduction TEXT NOT NULL DEFAULT '',
          environmental_policy TEXT,
          safety_policy TEXT,
          local_economic_commitment TEXT,
          documents JSON,
          updated_by TEXT,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS sustainability_initiatives (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Sustainable Construction',
          description TEXT NOT NULL,
          impact_summary TEXT,
          image TEXT,
          documents JSON,
          display_order INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'PUBLISHED',
          featured BOOLEAN NOT NULL DEFAULT FALSE,
          created_by TEXT,
          updated_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS social_impact_projects (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Community Participation',
          location TEXT NOT NULL,
          date_completed TEXT,
          description TEXT NOT NULL,
          impact_metrics_text TEXT,
          image TEXT,
          gallery JSON,
          documents JSON,
          display_order INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'PUBLISHED',
          featured BOOLEAN NOT NULL DEFAULT FALSE,
          created_by TEXT,
          updated_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS impact_metrics (
          id SERIAL PRIMARY KEY,
          label TEXT NOT NULL,
          value TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Social Impact',
          icon TEXT DEFAULT 'Users',
          display_order INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'PUBLISHED',
          updated_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
      `);

      // 2. Strictly additive nullable / defaulted columns on sustainability_content
      //    for draft/published separation, media, section visibility, CTA, SEO, versioning & scheduling.
      await client.query(`
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS eyebrow TEXT DEFAULT 'ESG & Environmental Responsibility';
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS hero_image TEXT;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS cta_title TEXT;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS cta_subtitle TEXT;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS cta_button_label TEXT;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS cta_button_target TEXT DEFAULT 'request-a-quote';
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS section_visibility JSONB;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS seo_config JSONB;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS draft_payload JSONB;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'PUBLISHED';
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS scheduled_publish_at TIMESTAMP;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS published_at TIMESTAMP;
        ALTER TABLE sustainability_content ADD COLUMN IF NOT EXISTS published_by TEXT;
      `);

      // 3. Immutable version history & rollback snapshots table
      await client.query(`
        CREATE TABLE IF NOT EXISTS sustainability_revisions (
          id SERIAL PRIMARY KEY,
          version INTEGER NOT NULL,
          snapshot_json JSONB NOT NULL,
          action TEXT NOT NULL DEFAULT 'PUBLISH',
          change_summary TEXT,
          created_by TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Sustainable Construction';
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS impact_summary TEXT;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS image TEXT;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS documents JSON;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 1;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'PUBLISHED';
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS featured BOOLEAN DEFAULT FALSE;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS created_by TEXT;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS updated_by TEXT;
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
        ALTER TABLE sustainability_initiatives ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Community Participation';
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS location TEXT DEFAULT '';
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS date_completed TEXT;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS impact_metrics_text TEXT;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS image TEXT;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS gallery JSON;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS documents JSON;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 1;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'PUBLISHED';
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS featured BOOLEAN DEFAULT FALSE;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS created_by TEXT;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS updated_by TEXT;
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
        ALTER TABLE social_impact_projects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Social Impact';
        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS icon TEXT DEFAULT 'Users';
        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 1;
        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'PUBLISHED';
        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS updated_by TEXT;
        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
        ALTER TABLE impact_metrics ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

        ALTER TABLE sustainability_revisions ADD COLUMN IF NOT EXISTS action TEXT DEFAULT 'PUBLISH';
        ALTER TABLE sustainability_revisions ADD COLUMN IF NOT EXISTS change_summary TEXT;
        ALTER TABLE sustainability_revisions ADD COLUMN IF NOT EXISTS created_by TEXT;
        ALTER TABLE sustainability_revisions ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();

        CREATE INDEX IF NOT EXISTS idx_sustainability_revisions_created
          ON sustainability_revisions (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sustainability_revisions_version
          ON sustainability_revisions (version DESC);
      `);

      sustainabilityTablesEnsured = true;
    } finally {
      client.release();
    }
  };

  ensureInFlight = run()
    .catch((err) => {
      sustainabilityTablesEnsured = false;
      throw err;
    })
    .finally(() => {
      ensureInFlight = null;
    });

  return ensureInFlight;
}

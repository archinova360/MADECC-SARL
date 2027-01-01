import { pool, getOrInitPool } from './index.ts';

let portalDutyTablesEnsured = false;

/**
 * Idempotently creates Neon PostgreSQL tables powering the 13 functional duty posts:
 * - portal_duty_items: real operational tasks, requests, inspections, tickets, approvals, stock moves
 * - portal_duty_checklogs: real daily/weekly/monthly duty-post checklist completions per period
 * Reuses existing staff_announcements and domain tables without duplicating them.
 */
export async function ensurePortalDutyTables(): Promise<boolean> {
  const activePool = pool || getOrInitPool();
  if (!activePool) return false;
  if (portalDutyTablesEnsured) return true;

  const client = await activePool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS portal_duty_items (
        id SERIAL PRIMARY KEY,
        portal_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        duty_type TEXT NOT NULL DEFAULT 'TASK',
        priority TEXT NOT NULL DEFAULT 'NORMAL',
        status TEXT NOT NULL DEFAULT 'OPEN',
        assigned_to_user_id INTEGER,
        assigned_to_email TEXT,
        assigned_to_name TEXT,
        due_date DATE,
        reference_code TEXT,
        resolution_note TEXT NOT NULL DEFAULT '',
        created_by_user_id INTEGER,
        created_by_email TEXT NOT NULL DEFAULT '',
        created_by_name TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_portal_duty_items_slug_status ON portal_duty_items (portal_slug, status, created_at DESC);`
    );
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_portal_duty_items_assignee ON portal_duty_items (LOWER(assigned_to_email));`
    );

    await client.query(`
      CREATE TABLE IF NOT EXISTS portal_duty_checklogs (
        id SERIAL PRIMARY KEY,
        portal_slug TEXT NOT NULL,
        cadence TEXT NOT NULL,
        period_key TEXT NOT NULL,
        duty_index INTEGER NOT NULL,
        duty_label TEXT NOT NULL,
        completed_by_user_id INTEGER,
        completed_by_name TEXT NOT NULL DEFAULT '',
        completed_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (portal_slug, cadence, period_key, duty_index)
      );
    `);
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_portal_duty_checklogs_lookup ON portal_duty_checklogs (portal_slug, cadence, period_key);`
    );

    // Ensure staff_announcements exists if running against a fresh database
    await client.query(`
      CREATE TABLE IF NOT EXISTS staff_announcements (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        department TEXT DEFAULT 'ALL',
        author TEXT DEFAULT 'Super Admin',
        priority TEXT DEFAULT 'NORMAL',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    portalDutyTablesEnsured = true;
    return true;
  } catch (err) {
    console.warn('[PORTAL_DUTY_SCHEMA_WARN]', err);
    return false;
  } finally {
    client.release();
  }
}

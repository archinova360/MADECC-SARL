import { getOrInitPool } from './index.ts';
import { normalizeJsonField, type PublishingStatus } from '../server/publishingContract.ts';

let publishingTablesReady = false;
let publishingEnsureInFlight: Promise<void> | null = null;

export interface PublishingOperationRecord {
  id: number;
  moduleType: string;
  entityId: string | null;
  entitySlug: string | null;
  entityTitle: string;
  action: string;
  status: PublishingStatus | string;
  fromStatus: string | null;
  requiresDeploy: boolean;
  netlifyDeployId: string | null;
  payloadSnapshot: Record<string, any> | null;
  errorCode: string | null;
  errorMessage: string | null;
  retryCount: number;
  scheduledFor: string | null;
  performedBy: string;
  verifiedLive: boolean;
  verifiedUrl: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NetlifyDeploymentRecord {
  id: number;
  deployId: string | null;
  siteId: string | null;
  idempotencyKey: string | null;
  triggerType: string;
  targetScope: string;
  status: string;
  netlifyState: string | null;
  deployUrl: string | null;
  sslUrl: string | null;
  adminUrl: string | null;
  branch: string | null;
  commitRef: string | null;
  title: string;
  errorMessage: string | null;
  logSummary: string | null;
  filesCount: number | null;
  triggeredBy: string;
  verifiedLive: boolean;
  verifiedAt: string | null;
  verifiedHttpStatus: number | null;
  rollbackFromDeployId: string | null;
  metadata: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

// In-memory ring buffer strictly used when DATABASE_URL is absent in local preview
const memoryOperations: PublishingOperationRecord[] = [];
const memoryDeployments: NetlifyDeploymentRecord[] = [];
let memoryOpSeq = 1;
let memoryDeploySeq = 1;

export async function ensurePublishingTables(force = false): Promise<void> {
  const activePool = getOrInitPool();
  if (!activePool) return;
  if (publishingTablesReady && !force) return;
  if (publishingEnsureInFlight && !force) return publishingEnsureInFlight;

  const run = async () => {
    try {
      await activePool.query(`
        CREATE TABLE IF NOT EXISTS publishing_operations (
          id SERIAL PRIMARY KEY,
          module_type TEXT NOT NULL,
          entity_id TEXT,
          entity_slug TEXT,
          entity_title TEXT NOT NULL,
          action TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'DRAFT',
          from_status TEXT,
          requires_deploy BOOLEAN NOT NULL DEFAULT FALSE,
          netlify_deploy_id TEXT,
          payload_snapshot JSONB,
          error_code TEXT,
          error_message TEXT,
          retry_count INTEGER NOT NULL DEFAULT 0,
          scheduled_for TIMESTAMP WITHOUT TIME ZONE,
          performed_by TEXT NOT NULL,
          verified_live BOOLEAN NOT NULL DEFAULT FALSE,
          verified_url TEXT,
          verified_at TIMESTAMP WITHOUT TIME ZONE,
          created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
          updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now()
        );

        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS entity_id TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS entity_slug TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS from_status TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS requires_deploy BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS netlify_deploy_id TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS payload_snapshot JSONB;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS error_code TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS error_message TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMP WITHOUT TIME ZONE;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS verified_live BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS verified_url TEXT;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITHOUT TIME ZONE;
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now();
        ALTER TABLE publishing_operations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now();
      `);

      await activePool.query(`
        CREATE INDEX IF NOT EXISTS idx_publishing_ops_status ON publishing_operations(status);
        CREATE INDEX IF NOT EXISTS idx_publishing_ops_module ON publishing_operations(module_type);
        CREATE INDEX IF NOT EXISTS idx_publishing_ops_created ON publishing_operations(created_at DESC);
      `);

      await activePool.query(`
        CREATE TABLE IF NOT EXISTS netlify_deployments (
          id SERIAL PRIMARY KEY,
          deploy_id TEXT,
          site_id TEXT,
          idempotency_key TEXT UNIQUE,
          trigger_type TEXT NOT NULL DEFAULT 'API_BUILD',
          target_scope TEXT NOT NULL DEFAULT 'full_site',
          status TEXT NOT NULL DEFAULT 'DEPLOYMENT_PENDING',
          netlify_state TEXT,
          deploy_url TEXT,
          ssl_url TEXT,
          admin_url TEXT,
          branch TEXT,
          commit_ref TEXT,
          title TEXT NOT NULL,
          error_message TEXT,
          log_summary TEXT,
          files_count INTEGER,
          triggered_by TEXT NOT NULL,
          verified_live BOOLEAN NOT NULL DEFAULT FALSE,
          verified_at TIMESTAMP WITHOUT TIME ZONE,
          verified_http_status INTEGER,
          rollback_from_deploy_id TEXT,
          metadata JSONB,
          created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
          updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
          completed_at TIMESTAMP WITHOUT TIME ZONE
        );

        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS deploy_id TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS site_id TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS trigger_type TEXT NOT NULL DEFAULT 'API_BUILD';
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS target_scope TEXT NOT NULL DEFAULT 'full_site';
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS netlify_state TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS deploy_url TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS ssl_url TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS admin_url TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS branch TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS commit_ref TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS error_message TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS log_summary TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS files_count INTEGER;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS verified_live BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITHOUT TIME ZONE;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS verified_http_status INTEGER;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS rollback_from_deploy_id TEXT;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS metadata JSONB;
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now();
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now();
        ALTER TABLE netlify_deployments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP WITHOUT TIME ZONE;
      `);

      await activePool.query(`
        CREATE INDEX IF NOT EXISTS idx_netlify_deploys_deploy_id ON netlify_deployments(deploy_id);
        CREATE INDEX IF NOT EXISTS idx_netlify_deploys_created ON netlify_deployments(created_at DESC);
      `);

      publishingTablesReady = true;
    } catch (err: any) {
      publishingTablesReady = false;
      console.error('[ENSURE_PUBLISHING_TABLES_ERROR]', err?.message || err);
      if (force) throw err;
    }
  };

  publishingEnsureInFlight = run().finally(() => {
    publishingEnsureInFlight = null;
  });

  return publishingEnsureInFlight;
}

function mapOperationRow(row: any): PublishingOperationRecord {
  return {
    id: row.id,
    moduleType: row.module_type,
    entityId: row.entity_id ?? null,
    entitySlug: row.entity_slug ?? null,
    entityTitle: row.entity_title,
    action: row.action,
    status: row.status,
    fromStatus: row.from_status ?? null,
    requiresDeploy: Boolean(row.requires_deploy),
    netlifyDeployId: row.netlify_deploy_id ?? null,
    payloadSnapshot: row.payload_snapshot ?? null,
    errorCode: row.error_code ?? null,
    errorMessage: row.error_message ?? null,
    retryCount: Number(row.retry_count || 0),
    scheduledFor: row.scheduled_for ? new Date(row.scheduled_for).toISOString() : null,
    performedBy: row.performed_by,
    verifiedLive: Boolean(row.verified_live),
    verifiedUrl: row.verified_url ?? null,
    verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function mapDeploymentRow(row: any): NetlifyDeploymentRecord {
  return {
    id: row.id,
    deployId: row.deploy_id ?? null,
    siteId: row.site_id ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    triggerType: row.trigger_type,
    targetScope: row.target_scope,
    status: row.status,
    netlifyState: row.netlify_state ?? null,
    deployUrl: row.deploy_url ?? null,
    sslUrl: row.ssl_url ?? null,
    adminUrl: row.admin_url ?? null,
    branch: row.branch ?? null,
    commitRef: row.commit_ref ?? null,
    title: row.title,
    errorMessage: row.error_message ?? null,
    logSummary: row.log_summary ?? null,
    filesCount: row.files_count !== null && row.files_count !== undefined ? Number(row.files_count) : null,
    triggeredBy: row.triggered_by,
    verifiedLive: Boolean(row.verified_live),
    verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    verifiedHttpStatus: row.verified_http_status !== null && row.verified_http_status !== undefined ? Number(row.verified_http_status) : null,
    rollbackFromDeployId: row.rollback_from_deploy_id ?? null,
    metadata: row.metadata ?? null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
  };
}

export async function recordPublishingOperation(input: {
  moduleType: string;
  entityId?: string | number | null;
  entitySlug?: string | null;
  entityTitle: string;
  action: string;
  status: PublishingStatus | string;
  fromStatus?: string | null;
  requiresDeploy?: boolean;
  netlifyDeployId?: string | null;
  payloadSnapshot?: Record<string, any> | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  scheduledFor?: Date | string | null;
  performedBy: string;
}): Promise<PublishingOperationRecord | null> {
  const safeSnapshot = input.payloadSnapshot
    ? normalizeJsonField<Record<string, any>>(input.payloadSnapshot, {})
    : null;
  const schedDate =
    input.scheduledFor instanceof Date
      ? input.scheduledFor
      : input.scheduledFor
        ? new Date(input.scheduledFor)
        : null;
  const validSched = schedDate && !Number.isNaN(schedDate.getTime()) ? schedDate : null;

  const activePool = getOrInitPool();
  if (!activePool) {
    const nowIso = new Date().toISOString();
    const rec: PublishingOperationRecord = {
      id: memoryOpSeq++,
      moduleType: input.moduleType,
      entityId: input.entityId !== undefined && input.entityId !== null ? String(input.entityId) : null,
      entitySlug: input.entitySlug ?? null,
      entityTitle: String(input.entityTitle || 'Untitled').slice(0, 240),
      action: input.action,
      status: input.status,
      fromStatus: input.fromStatus ?? null,
      requiresDeploy: Boolean(input.requiresDeploy),
      netlifyDeployId: input.netlifyDeployId ?? null,
      payloadSnapshot: safeSnapshot,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
      retryCount: 0,
      scheduledFor: validSched ? validSched.toISOString() : null,
      performedBy: input.performedBy || 'Admin',
      verifiedLive: false,
      verifiedUrl: null,
      verifiedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    memoryOperations.unshift(rec);
    if (memoryOperations.length > 200) memoryOperations.pop();
    return rec;
  }

  try {
    await ensurePublishingTables();
    const res = await activePool.query(
      `INSERT INTO publishing_operations (
        module_type, entity_id, entity_slug, entity_title, action, status, from_status,
        requires_deploy, netlify_deploy_id, payload_snapshot, error_code, error_message,
        scheduled_for, performed_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14)
      RETURNING *`,
      [
        input.moduleType,
        input.entityId !== undefined && input.entityId !== null ? String(input.entityId) : null,
        input.entitySlug ?? null,
        String(input.entityTitle || 'Untitled').slice(0, 240),
        input.action,
        input.status,
        input.fromStatus ?? null,
        Boolean(input.requiresDeploy),
        input.netlifyDeployId ?? null,
        safeSnapshot ? JSON.stringify(safeSnapshot) : null,
        input.errorCode ?? null,
        input.errorMessage ? String(input.errorMessage).slice(0, 1000) : null,
        validSched,
        input.performedBy || 'Admin',
      ]
    );
    return mapOperationRow(res.rows[0]);
  } catch (err: any) {
    console.warn('[RECORD_PUBLISHING_OP_WARN]', err?.message || err);
    return null;
  }
}

export async function listPublishingOperations(filters?: {
  moduleType?: string;
  status?: string;
  search?: string;
  limit?: number;
}): Promise<PublishingOperationRecord[]> {
  const limit = Math.min(200, Math.max(1, filters?.limit || 80));
  const activePool = getOrInitPool();
  if (!activePool) {
    let rows = [...memoryOperations];
    if (filters?.moduleType && filters.moduleType !== 'ALL') {
      rows = rows.filter((r) => r.moduleType.toLowerCase() === filters.moduleType!.toLowerCase());
    }
    if (filters?.status && filters.status !== 'ALL') {
      rows = rows.filter((r) => r.status.toUpperCase() === filters.status!.toUpperCase());
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.entityTitle.toLowerCase().includes(q) ||
          (r.entitySlug || '').toLowerCase().includes(q) ||
          r.performedBy.toLowerCase().includes(q)
      );
    }
    return rows.slice(0, limit);
  }

  await ensurePublishingTables();
  const clauses: string[] = [];
  const params: any[] = [];
  if (filters?.moduleType && filters.moduleType !== 'ALL') {
    params.push(filters.moduleType);
    clauses.push(`LOWER(module_type) = LOWER($${params.length})`);
  }
  if (filters?.status && filters.status !== 'ALL') {
    params.push(filters.status);
    clauses.push(`UPPER(status) = UPPER($${params.length})`);
  }
  if (filters?.search) {
    params.push(`%${filters.search}%`);
    clauses.push(
      `(entity_title ILIKE $${params.length} OR COALESCE(entity_slug, '') ILIKE $${params.length} OR performed_by ILIKE $${params.length})`
    );
  }
  params.push(limit);
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await activePool.query(
    `SELECT * FROM publishing_operations ${whereSql} ORDER BY created_at DESC LIMIT $${params.length}`,
    params
  );
  return result.rows.map(mapOperationRow);
}

export function getMemoryDeploymentsStore() {
  return {
    list: memoryDeployments,
    nextId: () => memoryDeploySeq++,
  };
}

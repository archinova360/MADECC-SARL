import crypto from 'crypto';
import { getOrInitPool } from '../db/index.ts';
import {
  ensurePublishingTables,
  getMemoryDeploymentsStore,
  mapDeploymentRow,
  recordPublishingOperation,
  type NetlifyDeploymentRecord,
} from '../db/ensurePublishingTables.ts';
import { normalizeJsonField } from './publishingContract.ts';

const NETLIFY_API_BASE = 'https://api.netlify.com/api/v1';

export interface NetlifyConfigStatus {
  configured: boolean;
  canUseApi: boolean;
  canUseBuildHook: boolean;
  canDeployStaticBundle: boolean;
  canRollback: boolean;
  hasApiToken: boolean;
  hasSiteId: boolean;
  hasBuildHook: boolean;
  liveUrl: string;
  siteIdMasked: string | null;
  missingVars: string[];
}

function getNetlifyAuthToken(): string | null {
  const token = (process.env.NETLIFY_AUTH_TOKEN || process.env.NETLIFY_ACCESS_TOKEN || '').trim();
  return token || null;
}

function getNetlifySiteId(): string | null {
  const siteId = (process.env.NETLIFY_SITE_ID || process.env.SITE_ID || '').trim();
  return siteId || null;
}

function getNetlifyBuildHookUrl(): string | null {
  const url = (process.env.NETLIFY_BUILD_HOOK_URL || '').trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.netlify.com') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getConfiguredLiveUrl(): string {
  const raw = (
    process.env.NETLIFY_LIVE_URL ||
    process.env.VITE_PUBLIC_SITE_URL ||
    process.env.PUBLIC_APP_URL ||
    process.env.PRODUCTION_URL ||
    process.env.URL ||
    'https://madeccgroup.online'
  ).trim();
  try {
    const u = new URL(raw);
    return u.origin;
  } catch {
    return 'https://madeccgroup.online';
  }
}

/**
 * Returns truthful Netlify integration readiness. NEVER returns tokens or build hook URLs.
 */
export function getNetlifyConfigStatus(): NetlifyConfigStatus {
  const token = getNetlifyAuthToken();
  const siteId = getNetlifySiteId();
  const hook = getNetlifyBuildHookUrl();
  const hasApiToken = Boolean(token);
  const hasSiteId = Boolean(siteId);
  const hasBuildHook = Boolean(hook);
  const canUseApi = hasApiToken && hasSiteId;

  const missingVars: string[] = [];
  if (!hasApiToken) missingVars.push('NETLIFY_AUTH_TOKEN');
  if (!hasSiteId) missingVars.push('NETLIFY_SITE_ID');

  const siteIdMasked = siteId
    ? siteId.length > 8
      ? `${siteId.slice(0, 4)}…${siteId.slice(-4)}`
      : '••••'
    : null;

  return {
    configured: canUseApi || hasBuildHook,
    canUseApi,
    canUseBuildHook: hasBuildHook,
    canDeployStaticBundle: canUseApi,
    canRollback: canUseApi,
    hasApiToken,
    hasSiteId,
    hasBuildHook,
    liveUrl: getConfiguredLiveUrl(),
    siteIdMasked,
    missingVars,
  };
}

export function mapNetlifyStateToStatus(state?: string | null): string {
  switch ((state || '').toLowerCase()) {
    case 'ready':
      return 'DEPLOYMENT_SUCCESSFUL';
    case 'error':
    case 'failed':
      return 'DEPLOYMENT_FAILED';
    case 'building':
    case 'processing':
    case 'preparing':
    case 'prepared':
      return 'PUBLISHING';
    case 'cancelled':
    case 'rejected':
      return 'CANCELLED';
    case 'new':
    case 'enqueued':
    case 'uploading':
    case 'uploaded':
    default:
      return 'DEPLOYMENT_PENDING';
  }
}

async function saveDeploymentRecord(input: {
  deployId?: string | null;
  siteId?: string | null;
  idempotencyKey?: string | null;
  triggerType: string;
  targetScope: string;
  status: string;
  netlifyState?: string | null;
  deployUrl?: string | null;
  sslUrl?: string | null;
  adminUrl?: string | null;
  branch?: string | null;
  commitRef?: string | null;
  title: string;
  errorMessage?: string | null;
  logSummary?: string | null;
  filesCount?: number | null;
  triggeredBy: string;
  rollbackFromDeployId?: string | null;
  metadata?: Record<string, any> | null;
}): Promise<NetlifyDeploymentRecord> {
  const safeMeta = input.metadata ? normalizeJsonField(input.metadata, {}) : null;
  const activePool = getOrInitPool();
  if (!activePool) {
    const store = getMemoryDeploymentsStore();
    const nowIso = new Date().toISOString();
    const rec: NetlifyDeploymentRecord = {
      id: store.nextId(),
      deployId: input.deployId ?? null,
      siteId: input.siteId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      triggerType: input.triggerType,
      targetScope: input.targetScope,
      status: input.status,
      netlifyState: input.netlifyState ?? null,
      deployUrl: input.deployUrl ?? null,
      sslUrl: input.sslUrl ?? null,
      adminUrl: input.adminUrl ?? null,
      branch: input.branch ?? null,
      commitRef: input.commitRef ?? null,
      title: input.title,
      errorMessage: input.errorMessage ?? null,
      logSummary: input.logSummary ?? null,
      filesCount: input.filesCount ?? null,
      triggeredBy: input.triggeredBy,
      verifiedLive: false,
      verifiedAt: null,
      verifiedHttpStatus: null,
      rollbackFromDeployId: input.rollbackFromDeployId ?? null,
      metadata: safeMeta,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt:
        input.status === 'DEPLOYMENT_SUCCESSFUL' || input.status === 'DEPLOYMENT_FAILED' ? nowIso : null,
    };
    store.list.unshift(rec);
    if (store.list.length > 100) store.list.pop();
    return rec;
  }

  await ensurePublishingTables();
  const completedAt =
    input.status === 'DEPLOYMENT_SUCCESSFUL' || input.status === 'DEPLOYMENT_FAILED' ? new Date() : null;
  const result = await activePool.query(
    `INSERT INTO netlify_deployments (
      deploy_id, site_id, idempotency_key, trigger_type, target_scope, status, netlify_state,
      deploy_url, ssl_url, admin_url, branch, commit_ref, title, error_message, log_summary,
      files_count, triggered_by, rollback_from_deploy_id, metadata, completed_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20)
    RETURNING *`,
    [
      input.deployId ?? null,
      input.siteId ?? null,
      input.idempotencyKey ?? null,
      input.triggerType,
      input.targetScope,
      input.status,
      input.netlifyState ?? null,
      input.deployUrl ?? null,
      input.sslUrl ?? null,
      input.adminUrl ?? null,
      input.branch ?? null,
      input.commitRef ?? null,
      input.title.slice(0, 240),
      input.errorMessage ? input.errorMessage.slice(0, 1000) : null,
      input.logSummary ? input.logSummary.slice(0, 2000) : null,
      input.filesCount ?? null,
      input.triggeredBy,
      input.rollbackFromDeployId ?? null,
      safeMeta ? JSON.stringify(safeMeta) : null,
      completedAt,
    ]
  );
  return mapDeploymentRow(result.rows[0]);
}

async function findByIdempotencyKey(key: string): Promise<NetlifyDeploymentRecord | null> {
  const activePool = getOrInitPool();
  if (!activePool) {
    return getMemoryDeploymentsStore().list.find((d) => d.idempotencyKey === key) || null;
  }
  await ensurePublishingTables();
  const res = await activePool.query(
    `SELECT * FROM netlify_deployments WHERE idempotency_key = $1 LIMIT 1`,
    [key]
  );
  return res.rows.length > 0 ? mapDeploymentRow(res.rows[0]) : null;
}

export async function listStoredDeployments(limit = 30): Promise<NetlifyDeploymentRecord[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const activePool = getOrInitPool();
  if (!activePool) {
    return getMemoryDeploymentsStore().list.slice(0, safeLimit);
  }
  await ensurePublishingTables();
  const res = await activePool.query(
    `SELECT * FROM netlify_deployments ORDER BY created_at DESC LIMIT $1`,
    [safeLimit]
  );
  return res.rows.map(mapDeploymentRow);
}

/**
 * Triggers a genuine Netlify build via REST API (`POST /sites/{site_id}/builds`)
 * or fallback build hook (`POST NETLIFY_BUILD_HOOK_URL`).
 * NEVER fakes a deployment if credentials are absent.
 * NEVER claims DEPLOYMENT_SUCCESSFUL when Netlify only accepted the build trigger!
 */
export async function triggerNetlifyBuild(params: {
  title?: string;
  clearCache?: boolean;
  idempotencyKey?: string;
  triggeredBy: string;
  preferBuildHook?: boolean;
}): Promise<{
  ok: boolean;
  code: string;
  status: number;
  message: string;
  deployment?: NetlifyDeploymentRecord;
  deduplicated?: boolean;
  config: NetlifyConfigStatus;
}> {
  const config = getNetlifyConfigStatus();
  const cleanKey = params.idempotencyKey?.trim().slice(0, 120) || null;

  if (cleanKey) {
    const existing = await findByIdempotencyKey(cleanKey);
    if (existing) {
      return {
        ok: true,
        code: 'IDEMPOTENT_REPLAY',
        status: 200,
        message: 'Deployment already triggered for this idempotency key.',
        deployment: existing,
        deduplicated: true,
        config,
      };
    }
  }

  const title = (params.title || 'MADECC Admin Production Rebuild').trim().slice(0, 200);
  const token = getNetlifyAuthToken();
  const siteId = getNetlifySiteId();
  const buildHook = getNetlifyBuildHookUrl();

  if (!token && !buildHook) {
    return {
      ok: false,
      code: 'NETLIFY_CREDENTIALS_REQUIRED',
      status: 503,
      message:
        'Live Netlify deployment is not configured. Set NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID (or NETLIFY_BUILD_HOOK_URL) in your server/Netlify environment variables.',
      config,
    };
  }

  // Prefer authenticated REST API for real deploy ID + polling + rollback
  if (token && siteId && !params.preferBuildHook) {
    try {
      const apiRes = await fetch(`${NETLIFY_API_BASE}/sites/${encodeURIComponent(siteId)}/builds`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          clear_cache: Boolean(params.clearCache),
          title,
        }),
      });

      const bodyText = await apiRes.text();
      let payload: any = {};
      try {
        payload = bodyText ? JSON.parse(bodyText) : {};
      } catch {
        payload = { raw: bodyText.slice(0, 400) };
      }

      if (!apiRes.ok) {
        const errMsg = payload?.message || payload?.error || `Netlify API returned HTTP ${apiRes.status}`;
        const failed = await saveDeploymentRecord({
          siteId,
          idempotencyKey: cleanKey,
          triggerType: 'API_BUILD',
          targetScope: 'full_site',
          status: 'DEPLOYMENT_FAILED',
          netlifyState: 'error',
          title,
          errorMessage: errMsg,
          triggeredBy: params.triggeredBy,
          metadata: { httpStatus: apiRes.status, clearCache: Boolean(params.clearCache) },
        });
        await recordPublishingOperation({
          moduleType: 'netlify_deploy',
          entityId: failed.id,
          entityTitle: title,
          action: 'PUBLISH',
          status: 'DEPLOYMENT_FAILED',
          requiresDeploy: true,
          errorCode: `NETLIFY_HTTP_${apiRes.status}`,
          errorMessage: errMsg,
          performedBy: params.triggeredBy,
        });
        return {
          ok: false,
          code: `NETLIFY_HTTP_${apiRes.status}`,
          status: apiRes.status >= 400 && apiRes.status < 600 ? apiRes.status : 502,
          message: `Netlify rejected build trigger: ${errMsg}`,
          deployment: failed,
          config,
        };
      }

      const deployId = String(payload?.deploy_id || payload?.id || '');
      const initialStatus = payload?.done ? 'DEPLOYMENT_SUCCESSFUL' : 'DEPLOYMENT_PENDING';
      const deployment = await saveDeploymentRecord({
        deployId: deployId || null,
        siteId,
        idempotencyKey: cleanKey,
        triggerType: 'API_BUILD',
        targetScope: 'full_site',
        status: initialStatus,
        netlifyState: payload?.done ? 'ready' : 'enqueued',
        sslUrl: config.liveUrl,
        commitRef: payload?.sha || null,
        title,
        logSummary: `Netlify build queued (build id: ${payload?.id || 'pending'}, deploy id: ${deployId || 'pending'}). Poll status until Netlify reports "ready".`,
        triggeredBy: params.triggeredBy,
        metadata: {
          buildId: payload?.id || null,
          clearCache: Boolean(params.clearCache),
          createdAt: payload?.created_at || null,
        },
      });

      await recordPublishingOperation({
        moduleType: 'netlify_deploy',
        entityId: deployId || deployment.id,
        entityTitle: title,
        action: 'PUBLISH',
        status: initialStatus,
        requiresDeploy: true,
        netlifyDeployId: deployId || null,
        performedBy: params.triggeredBy,
      });

      return {
        ok: true,
        code: 'DEPLOYMENT_QUEUED',
        status: 202,
        message: 'Netlify build queued. Status is DEPLOYMENT_PENDING until Netlify finishes building and reports ready.',
        deployment,
        config,
      };
    } catch (err: any) {
      return {
        ok: false,
        code: 'NETLIFY_NETWORK_ERROR',
        status: 502,
        message: `Failed to reach Netlify API: ${err?.message || 'network error'}`,
        config,
      };
    }
  }

  // Fallback: Build hook trigger (honest DEPLOYMENT_PENDING — cannot verify completion without API token)
  if (buildHook) {
    try {
      const hookUrl = new URL(buildHook);
      if (params.clearCache) hookUrl.searchParams.set('clear_cache', 'true');
      hookUrl.searchParams.set('trigger_title', title);

      const hookRes = await fetch(hookUrl.toString(), { method: 'POST' });
      if (!hookRes.ok) {
        const failed = await saveDeploymentRecord({
          siteId,
          idempotencyKey: cleanKey,
          triggerType: 'BUILD_HOOK',
          targetScope: 'full_site',
          status: 'DEPLOYMENT_FAILED',
          netlifyState: 'error',
          title,
          errorMessage: `Build hook returned HTTP ${hookRes.status}`,
          triggeredBy: params.triggeredBy,
        });
        return {
          ok: false,
          code: `BUILD_HOOK_HTTP_${hookRes.status}`,
          status: 502,
          message: `Netlify build hook failed with HTTP ${hookRes.status}.`,
          deployment: failed,
          config,
        };
      }

      const deployment = await saveDeploymentRecord({
        siteId,
        idempotencyKey: cleanKey,
        triggerType: 'BUILD_HOOK',
        targetScope: 'full_site',
        status: 'DEPLOYMENT_PENDING',
        netlifyState: 'enqueued',
        sslUrl: config.liveUrl,
        title,
        logSummary:
          'Build hook accepted (HTTP 200). A 200 from a build hook only means Netlify queued the hook — add NETLIFY_AUTH_TOKEN & NETLIFY_SITE_ID to monitor actual build completion.',
        triggeredBy: params.triggeredBy,
        metadata: { viaBuildHook: true, clearCache: Boolean(params.clearCache) },
      });

      await recordPublishingOperation({
        moduleType: 'netlify_deploy',
        entityId: deployment.id,
        entityTitle: title,
        action: 'PUBLISH',
        status: 'DEPLOYMENT_PENDING',
        requiresDeploy: true,
        performedBy: params.triggeredBy,
      });

      return {
        ok: true,
        code: 'BUILD_HOOK_QUEUED',
        status: 202,
        message:
          'Netlify build hook accepted (HTTP 200). Deployment status remains DEPLOYMENT_PENDING until verified in Netlify or via NETLIFY_AUTH_TOKEN.',
        deployment,
        config,
      };
    } catch (err: any) {
      return {
        ok: false,
        code: 'BUILD_HOOK_NETWORK_ERROR',
        status: 502,
        message: `Could not invoke Netlify build hook: ${err?.message || 'network error'}`,
        config,
      };
    }
  }

  return {
    ok: false,
    code: 'NETLIFY_SITE_ID_REQUIRED',
    status: 503,
    message: 'NETLIFY_AUTH_TOKEN is set, but NETLIFY_SITE_ID is missing. Add NETLIFY_SITE_ID in environment variables.',
    config,
  };
}

/**
 * Real Netlify file-digest static bundle deploy (used by Visual Site Builder static export).
 * Uses SHA-1 file manifest per Netlify OpenAPI spec (`POST /sites/{id}/deploys` + `PUT /deploys/{id}/files/{path}`).
 */
export async function deployStaticBundleToNetlify(params: {
  files: Record<string, string>;
  title: string;
  draft?: boolean;
  targetSiteId?: string;
  idempotencyKey?: string;
  triggeredBy: string;
}): Promise<{
  ok: boolean;
  code: string;
  status: number;
  message: string;
  deployment?: NetlifyDeploymentRecord;
  config: NetlifyConfigStatus;
}> {
  const config = getNetlifyConfigStatus();
  const token = getNetlifyAuthToken();
  const siteId = (params.targetSiteId || getNetlifySiteId() || '').trim();

  if (!token || !siteId) {
    return {
      ok: false,
      code: 'NETLIFY_CREDENTIALS_REQUIRED',
      status: 503,
      message:
        'Static bundle deployment requires NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID in server environment variables.',
      config,
    };
  }

  const normalizedFiles: Record<string, { content: Buffer; sha1: string }> = {};
  const digestMap: Record<string, string> = {};

  for (const [rawPath, content] of Object.entries(params.files || {})) {
    const cleanPath = ('/' + rawPath.replace(/^\/+/, '')).replace(/\.\./g, '');
    if (!cleanPath || cleanPath === '/' || typeof content !== 'string') continue;
    const buf = Buffer.from(content, 'utf8');
    const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
    normalizedFiles[cleanPath] = { content: buf, sha1 };
    digestMap[cleanPath] = sha1;
  }

  const fileCount = Object.keys(digestMap).length;
  if (fileCount === 0) {
    return {
      ok: false,
      code: 'EMPTY_BUNDLE',
      status: 400,
      message: 'At least one valid static file is required to deploy a bundle.',
      config,
    };
  }

  try {
    const createRes = await fetch(
      `${NETLIFY_API_BASE}/sites/${encodeURIComponent(siteId)}/deploys?title=${encodeURIComponent(params.title.slice(0, 120))}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          files: digestMap,
          draft: params.draft !== false, // Default to draft preview URL so live main app isn't accidentally overwritten!
        }),
      }
    );

    const created: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created?.id) {
      const errMsg = created?.message || `Netlify rejected deploy manifest (HTTP ${createRes.status})`;
      const failed = await saveDeploymentRecord({
        siteId,
        idempotencyKey: params.idempotencyKey || null,
        triggerType: 'STATIC_BUNDLE',
        targetScope: params.draft !== false ? 'visual_builder_draft_preview' : 'visual_builder_production',
        status: 'DEPLOYMENT_FAILED',
        netlifyState: 'error',
        title: params.title,
        filesCount: fileCount,
        errorMessage: errMsg,
        triggeredBy: params.triggeredBy,
      });
      return { ok: false, code: `NETLIFY_HTTP_${createRes.status}`, status: 502, message: errMsg, deployment: failed, config };
    }

    const requiredHashes = new Set<string>(Array.isArray(created.required) ? created.required : []);
    let uploadedCount = 0;

    for (const [filePath, info] of Object.entries(normalizedFiles)) {
      if (!requiredHashes.has(info.sha1)) continue;
      const encodedPath = filePath
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const upRes = await fetch(
        `${NETLIFY_API_BASE}/deploys/${encodeURIComponent(created.id)}/files/${encodedPath}`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
          },
          body: new Uint8Array(info.content),
        }
      );
      if (!upRes.ok) {
        const upErr = await upRes.text().catch(() => '');
        const failed = await saveDeploymentRecord({
          deployId: created.id,
          siteId,
          idempotencyKey: params.idempotencyKey || null,
          triggerType: 'STATIC_BUNDLE',
          targetScope: 'visual_builder',
          status: 'DEPLOYMENT_FAILED',
          netlifyState: 'error',
          title: params.title,
          filesCount: fileCount,
          errorMessage: `Failed uploading ${filePath}: HTTP ${upRes.status} ${upErr.slice(0, 120)}`,
          triggeredBy: params.triggeredBy,
        });
        return {
          ok: false,
          code: 'NETLIFY_FILE_UPLOAD_FAILED',
          status: 502,
          message: failed.errorMessage || 'Static file upload failed.',
          deployment: failed,
          config,
        };
      }
      uploadedCount++;
    }

    const mappedStatus = mapNetlifyStateToStatus(created.state);
    const deployment = await saveDeploymentRecord({
      deployId: created.id,
      siteId,
      idempotencyKey: params.idempotencyKey || null,
      triggerType: 'STATIC_BUNDLE',
      targetScope: params.draft !== false ? 'visual_builder_draft_preview' : 'visual_builder_production',
      status: mappedStatus,
      netlifyState: created.state || 'uploaded',
      deployUrl: created.deploy_ssl_url || created.deploy_url || null,
      sslUrl: created.ssl_url || created.url || null,
      adminUrl: created.admin_url || null,
      title: params.title,
      filesCount: fileCount,
      logSummary: `Uploaded ${uploadedCount}/${fileCount} changed static file(s) to Netlify deploy ${created.id}.`,
      triggeredBy: params.triggeredBy,
      metadata: { draft: params.draft !== false, requiredCount: requiredHashes.size },
    });

    return {
      ok: true,
      code: mappedStatus,
      status: 202,
      message: `Static bundle submitted to Netlify (${uploadedCount} file(s) uploaded). Poll status to confirm live readiness.`,
      deployment,
      config,
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'NETLIFY_NETWORK_ERROR',
      status: 502,
      message: `Netlify static deploy error: ${err?.message || 'network failure'}`,
      config,
    };
  }
}

/**
 * Fetches live status for a single Netlify deploy and updates our DB ledger.
 */
export async function syncNetlifyDeployStatus(deployId: string): Promise<{
  ok: boolean;
  code: string;
  status: number;
  message: string;
  deploy?: any;
  deployment?: NetlifyDeploymentRecord;
}> {
  const token = getNetlifyAuthToken();
  if (!token) {
    return {
      ok: false,
      code: 'NETLIFY_CREDENTIALS_REQUIRED',
      status: 503,
      message: 'NETLIFY_AUTH_TOKEN is required to poll real Netlify deployment status.',
    };
  }

  try {
    const res = await fetch(`${NETLIFY_API_BASE}/deploys/${encodeURIComponent(deployId)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        code: `NETLIFY_HTTP_${res.status}`,
        status: res.status >= 400 && res.status < 600 ? res.status : 502,
        message: data?.message || `Netlify returned HTTP ${res.status} for deploy ${deployId}`,
      };
    }

    const mappedStatus = mapNetlifyStateToStatus(data.state);
    const errorMsg = data.error_message || null;
    const summaryText = Array.isArray(data?.summary?.messages)
      ? data.summary.messages.map((m: any) => `${m.title || ''}: ${m.description || ''}`).join(' | ')
      : data.title || `Netlify state: ${data.state}`;

    const activePool = getOrInitPool();
    let updated: NetlifyDeploymentRecord | undefined;
    if (activePool) {
      await ensurePublishingTables();
      const q = await activePool.query(
        `UPDATE netlify_deployments
         SET status = $1,
             netlify_state = $2,
             deploy_url = COALESCE($3, deploy_url),
             ssl_url = COALESCE($4, ssl_url),
             admin_url = COALESCE($5, admin_url),
             branch = COALESCE($6, branch),
             commit_ref = COALESCE($7, commit_ref),
             error_message = $8,
             log_summary = $9,
             updated_at = now(),
             completed_at = CASE WHEN $1 IN ('DEPLOYMENT_SUCCESSFUL','DEPLOYMENT_FAILED','CANCELLED') THEN COALESCE(completed_at, now()) ELSE completed_at END
         WHERE deploy_id = $10
         RETURNING *`,
        [
          mappedStatus,
          data.state || null,
          data.deploy_ssl_url || data.deploy_url || null,
          data.ssl_url || data.url || null,
          data.admin_url || null,
          data.branch || null,
          data.commit_ref || null,
          errorMsg,
          summaryText.slice(0, 2000),
          deployId,
        ]
      );
      if (q.rows.length > 0) updated = mapDeploymentRow(q.rows[0]);
    }

    return {
      ok: true,
      code: mappedStatus,
      status: 200,
      message: `Deploy ${deployId} is currently "${data.state}" (${mappedStatus}).`,
      deploy: {
        id: data.id,
        state: data.state,
        status: mappedStatus,
        branch: data.branch,
        commitRef: data.commit_ref,
        title: data.title,
        deployUrl: data.deploy_ssl_url || data.deploy_url,
        sslUrl: data.ssl_url || data.url,
        adminUrl: data.admin_url,
        errorMessage: errorMsg,
        createdAt: data.created_at,
        publishedAt: data.published_at,
        deployTimeSeconds: data.deploy_time,
        summaryMessages: data?.summary?.messages || [],
      },
      deployment: updated,
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'NETLIFY_NETWORK_ERROR',
      status: 502,
      message: `Failed to sync Netlify deploy status: ${err?.message || 'network error'}`,
    };
  }
}

/**
 * Fetches recent live deployments straight from Netlify API (returns truthful unconfigured flag if token absent).
 */
export async function listLiveNetlifyDeploys(perPage = 15): Promise<{
  configured: boolean;
  ok: boolean;
  deploys: any[];
  error?: string;
}> {
  const token = getNetlifyAuthToken();
  const siteId = getNetlifySiteId();
  if (!token || !siteId) {
    return {
      configured: false,
      ok: false,
      deploys: [],
      error: 'Set NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID to load live Netlify deploy history.',
    };
  }

  try {
    const res = await fetch(
      `${NETLIFY_API_BASE}/sites/${encodeURIComponent(siteId)}/deploys?per_page=${Math.min(50, Math.max(1, perPage))}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
    );
    const data: any = await res.json().catch(() => []);
    if (!res.ok || !Array.isArray(data)) {
      return {
        configured: true,
        ok: false,
        deploys: [],
        error: data?.message || `Netlify API returned HTTP ${res.status}`,
      };
    }

    return {
      configured: true,
      ok: true,
      deploys: data.map((d: any) => ({
        deployId: d.id,
        siteId: d.site_id,
        state: d.state,
        status: mapNetlifyStateToStatus(d.state),
        context: d.context,
        branch: d.branch,
        commitRef: d.commit_ref,
        title: d.title || d.commit_url || `Deploy ${String(d.id).slice(0, 8)}`,
        deployUrl: d.deploy_ssl_url || d.deploy_url || null,
        sslUrl: d.ssl_url || d.url || null,
        adminUrl: d.admin_url || null,
        errorMessage: d.error_message || null,
        deployTimeSeconds: d.deploy_time ?? null,
        createdAt: d.created_at,
        publishedAt: d.published_at,
      })),
    };
  } catch (err: any) {
    return {
      configured: true,
      ok: false,
      deploys: [],
      error: err?.message || 'Failed to contact Netlify API',
    };
  }
}

/**
 * Genuine Netlify production rollback (`POST /sites/{site_id}/deploys/{deploy_id}/restore`).
 */
export async function rollbackNetlifyDeploy(
  targetDeployId: string,
  triggeredBy: string
): Promise<{
  ok: boolean;
  code: string;
  status: number;
  message: string;
  deployment?: NetlifyDeploymentRecord;
}> {
  const token = getNetlifyAuthToken();
  const siteId = getNetlifySiteId();
  if (!token || !siteId) {
    return {
      ok: false,
      code: 'NETLIFY_CREDENTIALS_REQUIRED',
      status: 503,
      message: 'NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID are required to rollback a Netlify deployment.',
    };
  }

  try {
    const res = await fetch(
      `${NETLIFY_API_BASE}/sites/${encodeURIComponent(siteId)}/deploys/${encodeURIComponent(targetDeployId)}/restore`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.message || `Netlify restore failed (HTTP ${res.status})`;
      return {
        ok: false,
        code: `NETLIFY_HTTP_${res.status}`,
        status: res.status >= 400 && res.status < 600 ? res.status : 502,
        message: errMsg,
      };
    }

    const mappedStatus = mapNetlifyStateToStatus(data.state);
    const deployment = await saveDeploymentRecord({
      deployId: data.id || targetDeployId,
      siteId,
      triggerType: 'ROLLBACK',
      targetScope: 'full_site',
      status: mappedStatus,
      netlifyState: data.state || 'ready',
      deployUrl: data.deploy_ssl_url || data.deploy_url || null,
      sslUrl: data.ssl_url || data.url || getConfiguredLiveUrl(),
      adminUrl: data.admin_url || null,
      branch: data.branch || null,
      commitRef: data.commit_ref || null,
      title: `Rollback to deploy ${targetDeployId.slice(0, 10)}`,
      rollbackFromDeployId: targetDeployId,
      triggeredBy,
      logSummary: `Restored production traffic to Netlify deploy ${targetDeployId}.`,
    });

    await recordPublishingOperation({
      moduleType: 'netlify_deploy',
      entityId: targetDeployId,
      entityTitle: `Rollback to ${targetDeployId.slice(0, 10)}`,
      action: 'ROLLBACK',
      status: mappedStatus,
      requiresDeploy: true,
      netlifyDeployId: data.id || targetDeployId,
      performedBy: triggeredBy,
    });

    return {
      ok: true,
      code: mappedStatus,
      status: 200,
      message: `Production restored to Netlify deploy ${targetDeployId}.`,
      deployment,
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'NETLIFY_NETWORK_ERROR',
      status: 502,
      message: `Rollback request failed: ${err?.message || 'network error'}`,
    };
  }
}

/**
 * SSRF-protected live HTTP verification restricted strictly to the configured
 * live Netlify/production website origin (`NETLIFY_LIVE_URL` / `PRODUCTION_URL`).
 */
export async function verifyLiveWebsitePath(rawPath: string): Promise<{
  ok: boolean;
  url: string;
  httpStatus: number | null;
  latencyMs: number;
  contentType: string;
  cacheControl: string;
  isJson: boolean;
  error?: string;
  checkedAt: string;
}> {
  const origin = getConfiguredLiveUrl();
  const safePath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  if (safePath.includes('..') || /^\/\//.test(safePath)) {
    return {
      ok: false,
      url: origin,
      httpStatus: null,
      latencyMs: 0,
      contentType: '',
      cacheControl: '',
      isJson: false,
      error: 'Invalid verification path.',
      checkedAt: new Date().toISOString(),
    };
  }

  const target = new URL(safePath, origin);
  if (target.origin !== origin) {
    return {
      ok: false,
      url: origin,
      httpStatus: null,
      latencyMs: 0,
      contentType: '',
      cacheControl: '',
      isJson: false,
      error: 'Cross-origin verification requests are blocked.',
      checkedAt: new Date().toISOString(),
    };
  }

  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(target.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'Cache-Control': 'no-cache',
        'User-Agent': 'MADECC-Publishing-Verifier/1.0',
      },
    });
    const contentType = res.headers.get('content-type') || '';
    const cacheControl = res.headers.get('cache-control') || '';
    const isJson = contentType.toLowerCase().includes('application/json');
    return {
      ok: res.ok && (!safePath.startsWith('/api/') || isJson),
      url: target.toString(),
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      contentType,
      cacheControl,
      isJson,
      error:
        res.ok && safePath.startsWith('/api/') && !isJson
          ? 'API path returned non-JSON content (check Netlify function deployment).'
          : undefined,
      checkedAt: new Date().toISOString(),
    };
  } catch (err: any) {
    return {
      ok: false,
      url: target.toString(),
      httpStatus: null,
      latencyMs: Date.now() - started,
      contentType: '',
      cacheControl: '',
      isJson: false,
      error: err?.name === 'AbortError' ? 'Verification timed out after 10s' : err?.message || 'Fetch error',
      checkedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

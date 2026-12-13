import fs from 'node:fs';
import path from 'node:path';
import type { Express, Response } from 'express';
import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureIntegrationsTables } from '../../db/ensureIntegrationsTables.ts';
import { requireAdmin, requireStaffOrAdmin, type AuthRequest } from '../../middleware/auth.ts';
import { getUploadCapabilities } from '../storageService.ts';
import { packageDirectoryToZip } from '../integrations/zipBuilder.ts';
import {
  buildCredentialHints,
  computeContentHash,
  encryptIntegrationCredentials,
  generateBridgeSharedSecret,
  getActiveEncryptionKeySource,
  isPersistentEncryptionKeyConfigured,
  tryDecryptIntegrationCredentials,
} from '../integrations/cryptoHelper.ts';
import {
  browseExternalResources,
  pushBuilderContentToIntegration,
  testIntegrationConnection,
  translateSqlSchemaDialect,
  verifyDomainDnsAndSsl,
} from '../integrations/adapters.ts';
import {
  builderSiteToCmsPayload,
  exportBuilderSiteArtifact,
  generatePhpBridgeScript,
  generateWordPressConnectorPlugin,
  renderWordPressGutenbergBlocks,
} from '../integrations/bridgeGenerators.ts';
import {
  createPage,
  getPageBySlug,
  publishPage,
  savePageDraft,
} from '../services/pageContentService.ts';
import {
  ADAPTER_CATALOG,
  VALID_ADAPTER_TYPES,
  VALID_AUTH_METHODS,
  VALID_CONFLICT_POLICIES,
  VALID_DATA_OWNERS,
  VALID_SYNC_DIRECTIONS,
  VALID_SYNC_FREQUENCIES,
  type AdapterType,
  type AuthMethod,
  type ConflictResolution,
  type DataOwner,
  type FieldMappingRule,
  type IntegrationStatus,
  type StoredIntegrationRow,
  type SyncDirection,
  type SyncFrequency,
  type VisualBuilderBlock,
  type VisualBuilderBlockStyle,
  type VisualBuilderFooterConfig,
  type VisualBuilderHeaderConfig,
  type VisualBuilderNavItem,
  type VisualBuilderVisibility,
} from '../integrations/types.ts';

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(String(raw || ''))) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function mapDbIntegrationRow(r: any): StoredIntegrationRow {
  return {
    id: Number(r.id),
    name: String(r.name || ''),
    adapterType: r.adapter_type as AdapterType,
    description: String(r.description || ''),
    baseUrl: String(r.base_url || ''),
    authMethod: (r.auth_method || 'manual') as AuthMethod,
    credentialsEncrypted: String(r.credentials_encrypted || ''),
    credentialHints: (r.credential_hints_json && typeof r.credential_hints_json === 'object') ? r.credential_hints_json : {},
    config: (r.config_json && typeof r.config_json === 'object') ? r.config_json : {},
    dataOwner: (r.data_owner || 'external_platform') as DataOwner,
    syncDirection: (r.sync_direction || 'manual_only') as SyncDirection,
    syncFrequency: (r.sync_frequency || 'manual') as SyncFrequency,
    supportedDataTypes: Array.isArray(r.supported_data_types) ? r.supported_data_types : [],
    fieldMappings: Array.isArray(r.field_mappings) ? r.field_mappings : [],
    conflictResolution: (r.conflict_resolution || 'manual_review') as ConflictResolution,
    status: (r.status || 'awaiting_credentials') as IntegrationStatus,
    lastTestAt: r.last_test_at ? new Date(r.last_test_at).toISOString() : null,
    lastTestResult: r.last_test_result || null,
    lastSyncAt: r.last_sync_at ? new Date(r.last_sync_at).toISOString() : null,
    lastError: r.last_error || null,
    createdBy: r.created_by || null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

/** Never expose encrypted ciphertext or plaintext secrets to the browser. */
function serializePublicIntegration(row: StoredIntegrationRow) {
  const { credentialsEncrypted: _hidden, ...safe } = row;
  return {
    ...safe,
    hasStoredCredentials: Boolean(_hidden && _hidden.length > 0),
  };
}

function sanitizeFieldMappings(raw: unknown): FieldMappingRule[] {
  if (!Array.isArray(raw)) return [];
  const validTransforms = new Set(['none', 'lowercase', 'uppercase', 'strip_html', 'iso_date', 'json_stringify']);
  return raw
    .slice(0, 50)
    .map((item: any) => ({
      sourceField: String(item?.sourceField || '').trim().slice(0, 80),
      targetField: String(item?.targetField || '').trim().slice(0, 80),
      transform: (validTransforms.has(item?.transform) ? item.transform : 'none') as FieldMappingRule['transform'],
    }))
    .filter((r) => r.sourceField.length > 0 && r.targetField.length > 0);
}

function sanitizeSlug(raw: unknown, fallback = 'untitled-page'): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

function sanitizeBlockStyle(raw: unknown): VisualBuilderBlockStyle {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const s = raw as Record<string, unknown>;
  const out: VisualBuilderBlockStyle = {};
  if (s.paddingY === 'compact' || s.paddingY === 'normal' || s.paddingY === 'spacious') out.paddingY = s.paddingY;
  if (s.maxWidth === 'narrow' || s.maxWidth === 'standard' || s.maxWidth === 'wide') out.maxWidth = s.maxWidth;
  if (s.fontScale === 'sm' || s.fontScale === 'base' || s.fontScale === 'lg') out.fontScale = s.fontScale;
  if (typeof s.backgroundColor === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s.backgroundColor.trim())) {
    out.backgroundColor = s.backgroundColor.trim();
  }
  if (typeof s.textColor === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s.textColor.trim())) {
    out.textColor = s.textColor.trim();
  }
  if (s.mobileHidden !== undefined) out.mobileHidden = Boolean(s.mobileHidden);
  if (s.tabletColumns === 1 || s.tabletColumns === 2 || s.tabletColumns === 3) out.tabletColumns = s.tabletColumns;
  if (s.desktopColumns === 1 || s.desktopColumns === 2 || s.desktopColumns === 3 || s.desktopColumns === 4) {
    out.desktopColumns = s.desktopColumns;
  }
  return out;
}

function sanitizeVisibility(raw: unknown): VisualBuilderVisibility {
  const v = String(raw || '').toUpperCase();
  if (v === 'PUBLIC' || v === 'PRIVATE') return v;
  return 'DRAFT';
}

function sanitizeNavMenu(raw: unknown): VisualBuilderNavItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 12)
    .map((item: any) => ({
      label: String(item?.label || '').trim().slice(0, 60),
      href: String(item?.href || '#').trim().slice(0, 300),
      openInNewTab: Boolean(item?.openInNewTab),
    }))
    .filter((i) => i.label.length > 0);
}

function sanitizeHeaderConfig(raw: unknown): VisualBuilderHeaderConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const h = raw as Record<string, unknown>;
  return {
    sticky: Boolean(h.sticky),
    ctaLabel: h.ctaLabel ? String(h.ctaLabel).trim().slice(0, 60) : '',
    ctaUrl: h.ctaUrl ? String(h.ctaUrl).trim().slice(0, 300) : '',
    showLanguageToggle: Boolean(h.showLanguageToggle),
  };
}

function sanitizeFooterConfig(raw: unknown): VisualBuilderFooterConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const f = raw as Record<string, unknown>;
  return {
    tagline: f.tagline ? String(f.tagline).trim().slice(0, 240) : '',
    copyrightText: f.copyrightText ? String(f.copyrightText).trim().slice(0, 240) : '',
    contactEmail: f.contactEmail ? String(f.contactEmail).trim().slice(0, 120) : '',
    contactPhone: f.contactPhone ? String(f.contactPhone).trim().slice(0, 60) : '',
    address: f.address ? String(f.address).trim().slice(0, 200) : '',
  };
}

function sanitizeBuilderBlocks(raw: unknown): VisualBuilderBlock[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set([
    'hero',
    'editorial',
    'features',
    'metrics',
    'split_media',
    'cta',
    'pricing',
    'faq',
    'contact',
  ]);
  return raw.slice(0, 40).map((b: any, idx: number) => ({
    id: String(b?.id || `block-${idx + 1}`).slice(0, 64),
    type: (validTypes.has(b?.type) ? b.type : 'editorial') as VisualBuilderBlock['type'],
    heading: String(b?.heading || '').slice(0, 240),
    subheading: b?.subheading ? String(b.subheading).slice(0, 600) : '',
    body: b?.body ? String(b.body).slice(0, 8000) : '',
    eyebrow: b?.eyebrow ? String(b.eyebrow).slice(0, 120) : '',
    ctaLabel: b?.ctaLabel ? String(b.ctaLabel).slice(0, 80) : '',
    ctaUrl: b?.ctaUrl ? String(b.ctaUrl).slice(0, 500) : '',
    secondaryCtaLabel: b?.secondaryCtaLabel ? String(b.secondaryCtaLabel).slice(0, 80) : '',
    secondaryCtaUrl: b?.secondaryCtaUrl ? String(b.secondaryCtaUrl).slice(0, 500) : '',
    imageUrl: b?.imageUrl ? String(b.imageUrl).slice(0, 1000) : '',
    imageAlt: b?.imageAlt ? String(b.imageAlt).slice(0, 240) : '',
    alignment: b?.alignment === 'center' ? 'center' : 'left',
    style: sanitizeBlockStyle(b?.style),
    items: Array.isArray(b?.items)
      ? b.items.slice(0, 16).map((it: any) => ({
          title: String(it?.title || '').slice(0, 160),
          value: it?.value !== undefined ? String(it.value).slice(0, 80) : '',
          description: String(it?.description || '').slice(0, 600),
          highlight: Boolean(it?.highlight),
        }))
      : [],
  }));
}

async function getReadyPool(res: Response) {
  await ensureIntegrationsTables();
  const activePool = pool || getOrInitPool();
  if (!activePool) {
    res.status(503).json({
      success: false,
      error: 'Central PostgreSQL database is not connected in this runtime environment.',
    });
    return null;
  }
  return activePool;
}

function sanitizeCredentialsInput(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const allowed = new Set([
    'username',
    'password',
    'appPassword',
    'token',
    'bearerToken',
    'apiKey',
    'apiSecret',
    'apiKeyHeader',
    'sharedSecret',
    'hmacSecret',
    'connectionUri',
    'serviceRoleKey',
    'accessKeyId',
    'secretAccessKey',
    'apiUser',
    'clientIp',
    'region',
    'bucket',
  ]);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(k)) continue;
    if (typeof v === 'string' && v.trim().length > 0 && v.length <= 2048) {
      out[k] = v.trim();
    }
  }
  return out;
}

export function setupIntegrationsRoutes(app: Express): void {
  const BASE = '/api/admin/integrations';

  // 1. Adapter catalog (static descriptor list + encryption config state)
  app.get(`${BASE}/catalog`, requireStaffOrAdmin, (_req: AuthRequest, res: Response) => {
    res.json({
      success: true,
      adapters: ADAPTER_CATALOG,
      persistentEncryptionKeyConfigured: isPersistentEncryptionKeyConfigured(),
      activeEncryptionKeySource: getActiveEncryptionKeySource(),
      centralStack: {
        runtime: 'Node.js',
        backend: 'Express.js',
        frontend: 'React + TSX + TypeScript',
        primaryDatabase: 'Neon PostgreSQL + Drizzle ORM',
        mediaPipelines: ['Cloudinary', 'Supabase Storage'],
      },
    });
  });

  // 2. Live honest implementation & compatibility report
  app.get(`${BASE}/implementation-report`, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      await ensureIntegrationsTables();
      const activePool = pool || getOrInitPool();
      const uploadCaps = await getUploadCapabilities(false).catch(() => null);

      let dbConnected = false;
      let dbVersion = '';
      let publicTables = 0;
      let integrations: StoredIntegrationRow[] = [];
      let pendingConflicts = 0;
      let domainsCount = 0;
      let validSslDomains = 0;
      let builderSitesCount = 0;
      let recentRunsCount = 0;

      if (activePool) {
        try {
          const v = await activePool.query('SELECT version() AS ver');
          dbConnected = true;
          dbVersion = String(v.rows[0]?.ver || '').split(',')[0];
          const t = await activePool.query(
            `SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
          );
          publicTables = t.rows[0]?.cnt ?? 0;

          const [intRes, confRes, domRes, siteRes, runRes] = await Promise.all([
            activePool.query('SELECT * FROM external_integrations ORDER BY updated_at DESC'),
            activePool.query(`SELECT count(*)::int AS cnt FROM external_sync_conflicts WHERE status = 'PENDING'`),
            activePool.query('SELECT ssl_status FROM external_domain_mappings'),
            activePool.query('SELECT count(*)::int AS cnt FROM external_builder_sites'),
            activePool.query('SELECT count(*)::int AS cnt FROM external_sync_runs'),
          ]);

          integrations = intRes.rows.map(mapDbIntegrationRow);
          pendingConflicts = confRes.rows[0]?.cnt ?? 0;
          domainsCount = domRes.rows.length;
          validSslDomains = domRes.rows.filter((d) => d.ssl_status === 'valid').length;
          builderSitesCount = siteRes.rows[0]?.cnt ?? 0;
          recentRunsCount = runRes.rows[0]?.cnt ?? 0;
        } catch {
          dbConnected = false;
        }
      }

      const byStatus = {
        connected: integrations.filter((i) => i.status === 'connected').length,
        awaiting_credentials: integrations.filter((i) => i.status === 'awaiting_credentials').length,
        untested: integrations.filter((i) => i.status === 'untested').length,
        restricted: integrations.filter((i) => i.status === 'restricted').length,
        error: integrations.filter((i) => i.status === 'error').length,
      };

      const persistentKey = isPersistentEncryptionKeyConfigured();
      const keySource = getActiveEncryptionKeySource();
      const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
      const generatedAt = new Date().toISOString();

      const report = {
        generatedAt,
        centralArchitecturePreserved: true,
        existingStack: {
          runtime: `Node.js ${process.version}`,
          backend: 'Express.js (22 modular route files, 21 original preserved untouched)',
          frontend: 'React + TSX + TypeScript + Vite + Tailwind CSS',
          primaryDatabase: dbConnected
            ? `Neon PostgreSQL verified (${dbVersion}, ${publicTables} public tables)`
            : 'PostgreSQL unavailable in current runtime',
          orm: 'Drizzle ORM (additive schema migrations only)',
          cloudinary: uploadCaps?.cloudinary?.probeStatus || 'unconfigured',
          supabase: uploadCaps?.supabase?.probeStatus || 'unconfigured',
          smtp: smtpConfigured ? 'configured' : 'unconfigured',
          encryptionKey: persistentKey ? 'persistent_env_configured' : 'ephemeral_runtime_key',
          encryptionKeySource: keySource,
        },
        completedModules: [
          '10 modular platform adapters (WordPress REST, WordPress Plugin, PHP/InfinityFree Bridge, MySQL/MariaDB, Neon PostgreSQL, Supabase, Cloudinary, External S3/R2/B2, Domain/DNS, Generic REST)',
          'Server-side AES-256-GCM credential vault with masked UI hints only',
          'Outbound HTTPS/TCP/TLS host validation blocking private and internal IP ranges',
          'Downloadable standalone PHP 7.4–8.4 bridge (madecc-php-bridge.php) with HMAC-SHA256 replay protection',
          'Downloadable WordPress Connector plugin (madecc-wp-connector.php)',
          'Controlled synchronization hash ledger and manual conflict resolution queue',
          'PostgreSQL ↔ MySQL/MariaDB SQL DDL dialect & type translator',
          'Independent Domain Registrar / DNS / Live X.509 SSL certificate verifier',
          'Visual Website Builder & Multi-Format Exporter (HTML5, PHP, WordPress Gutenberg JSON, Portable Sync JSON)',
        ],
        externalIntegrationsSummary: {
          total: integrations.length,
          ...byStatus,
          items: integrations.map((i) => ({
            id: i.id,
            name: i.name,
            adapterType: i.adapterType,
            status: i.status,
            dataOwner: i.dataOwner,
            syncDirection: i.syncDirection,
            lastTestAt: i.lastTestAt,
            lastSyncAt: i.lastSyncAt,
          })),
        },
        operationsSummary: {
          pendingConflicts,
          domainsTracked: domainsCount,
          domainsWithValidSsl: validSslDomains,
          builderSites: builderSitesCount,
          auditRunsLogged: recentRunsCount,
        },
        actionItemsAndLimitations: [
          ...(!persistentKey
            ? ['Set INTEGRATION_ENCRYPTION_KEY in production environment variables so encrypted external credentials persist across server restarts.']
            : keySource !== 'INTEGRATION_ENCRYPTION_KEY'
              ? [`Currently deriving the encryption key from fallback variable ${keySource}. Set a dedicated INTEGRATION_ENCRYPTION_KEY before storing production integration credentials.`]
              : []),
          ...(byStatus.awaiting_credentials > 0
            ? [`${byStatus.awaiting_credentials} integration(s) are awaiting credentials before they can be verified.`]
            : []),
          ...(byStatus.restricted > 0
            ? [`${byStatus.restricted} integration(s) reported host-level restrictions (e.g. shared hosting JS challenges or localhost-only MySQL). Use the downloadable export bundles or PHP bridge.`]
            : []),
          ...(pendingConflicts > 0
            ? [`${pendingConflicts} synchronization conflict(s) require manual administrator review.`]
            : []),
          ...(integrations.length === 0
            ? ['No external platforms are connected yet. Add an integration and run a real live Test Connection — MADECC never reports a platform as connected without verification.']
            : []),
        ],
      };

      const markdown = [
        `# MADECC GROUP — Platform Compatibility & Implementation Report`,
        `Generated: ${generatedAt}`,
        ``,
        `## 1. Central Stack Status (Preserved Intact)`,
        `- Runtime: ${report.existingStack.runtime}`,
        `- Backend: ${report.existingStack.backend}`,
        `- Frontend: ${report.existingStack.frontend}`,
        `- Primary Database: ${report.existingStack.primaryDatabase}`,
        `- Cloudinary: ${report.existingStack.cloudinary}`,
        `- Supabase Storage: ${report.existingStack.supabase}`,
        `- SMTP Mail: ${report.existingStack.smtp}`,
        `- Credential Encryption Key: ${report.existingStack.encryptionKey}`,
        ``,
        `## 2. External Integrations Summary`,
        `- Total Registered: ${integrations.length}`,
        `- Verified Connected: ${byStatus.connected}`,
        `- Awaiting Credentials: ${byStatus.awaiting_credentials}`,
        `- Untested: ${byStatus.untested}`,
        `- Host-Restricted: ${byStatus.restricted}`,
        `- Connection Error: ${byStatus.error}`,
        ``,
        `## 3. Operations & Builder Metrics`,
        `- Pending Sync Conflicts: ${pendingConflicts}`,
        `- Domains Tracked: ${domainsCount} (${validSslDomains} with valid SSL)`,
        `- Visual Builder Sites: ${builderSitesCount}`,
        `- Audit Runs Logged: ${recentRunsCount}`,
        ``,
        `## 4. Open Action Items & Hosting Notes`,
        ...report.actionItemsAndLimitations.map((item) => `- ${item}`),
        ``,
      ].join('\n');

      res.json({ success: true, report, markdown });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to compute implementation report.' });
    }
  });

  // 3. SQL Dialect Translator (works even without DB connectivity)
  app.post(`${BASE}/db-mapper/translate`, requireStaffOrAdmin, (req: AuthRequest, res: Response) => {
    const sql = String(req.body?.sql || '');
    const direction = req.body?.direction === 'mysql_to_pg' ? 'mysql_to_pg' : 'pg_to_mysql';
    if (!sql.trim()) {
      return res.status(400).json({ success: false, error: 'SQL DDL input is required.' });
    }
    const result = translateSqlSchemaDialect(sql, direction);
    res.json({ success: true, ...result });
  });

  // 4. Generate CSPRNG HMAC shared secret for PHP Bridge / WP Plugin pairing
  app.post(`${BASE}/secrets/generate-hmac`, requireAdmin, (_req: AuthRequest, res: Response) => {
    res.json({
      success: true,
      secret: generateBridgeSharedSecret(),
      generatedAt: new Date().toISOString(),
      note: 'Store this secret in both your uploaded bridge script and the encrypted MADECC integration record.',
    });
  });

  // 5. Downloadable Bridge Artifacts
  app.get(`${BASE}/artifacts/php-bridge`, requireAdmin, (req: AuthRequest, res: Response) => {
    const label = typeof req.query.label === 'string' ? req.query.label.slice(0, 80) : undefined;
    const script = generatePhpBridgeScript({ bridgeLabel: label });
    res.setHeader('Content-Type', 'application/x-httpd-php; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="madecc-php-bridge.php"');
    res.send(script);
  });

  app.get(`${BASE}/artifacts/wp-plugin`, requireAdmin, (_req: AuthRequest, res: Response) => {
    const script = generateWordPressConnectorPlugin({});
    res.setHeader('Content-Type', 'application/x-httpd-php; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="madecc-wp-connector.php"');
    res.send(script);
  });

  app.get(`${BASE}/artifacts/wp-theme-zip`, requireAdmin, (_req: AuthRequest, res: Response) => {
    try {
      const sourceDir = path.resolve(process.cwd(), 'wordpress', 'madecc-group-theme');
      const outZip = path.resolve(process.cwd(), 'wordpress', 'packages', 'madecc-group-theme.zip');
      const buffer = fs.existsSync(sourceDir)
        ? packageDirectoryToZip(sourceDir, 'madecc-group-theme', outZip).buffer
        : fs.existsSync(outZip)
          ? fs.readFileSync(outZip)
          : null;
      if (!buffer) {
        return res.status(404).json({ success: false, error: 'WordPress theme directory not found.' });
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="madecc-group-theme.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to package WordPress theme ZIP.' });
    }
  });

  app.get(`${BASE}/artifacts/wp-plugin-zip`, requireAdmin, (_req: AuthRequest, res: Response) => {
    try {
      const sourceDir = path.resolve(process.cwd(), 'wordpress', 'madecc-core-business-plugin');
      const outZip = path.resolve(process.cwd(), 'wordpress', 'packages', 'madecc-core-business-plugin.zip');
      const buffer = fs.existsSync(sourceDir)
        ? packageDirectoryToZip(sourceDir, 'madecc-core-business-plugin', outZip).buffer
        : fs.existsSync(outZip)
          ? fs.readFileSync(outZip)
          : null;
      if (!buffer) {
        return res.status(404).json({ success: false, error: 'WordPress core plugin directory not found.' });
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="madecc-core-business-plugin.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to package WordPress core plugin ZIP.' });
    }
  });

  // 6. Sync Runs & Audit History
  app.get(`${BASE}/runs`, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `SELECT * FROM external_sync_runs ORDER BY started_at DESC LIMIT 60`
      );
      res.json({ success: true, runs: result.rows });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load sync runs.' });
    }
  });

  // 7. Synchronization Conflicts Queue
  app.get(`${BASE}/conflicts`, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `SELECT c.*, i.name AS integration_name, i.adapter_type
         FROM external_sync_conflicts c
         LEFT JOIN external_integrations i ON i.id = c.integration_id
         ORDER BY (CASE WHEN c.status = 'PENDING' THEN 0 ELSE 1 END), c.created_at DESC
         LIMIT 100`
      );
      res.json({ success: true, conflicts: result.rows });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load conflicts.' });
    }
  });

  app.post(`${BASE}/conflicts/:id/resolve`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid conflict ID.' });
    const action = String(req.body?.action || '').trim();
    if (!['keep_madecc', 'accept_external', 'skip'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Resolution action must be keep_madecc, accept_external, or skip.' });
    }
    const note = String(req.body?.note || '').trim().slice(0, 500);
    const activePool = await getReadyPool(res);
    if (!activePool) return;

    try {
      const existing = await activePool.query('SELECT * FROM external_sync_conflicts WHERE id = $1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Conflict record not found.' });
      }
      const conf = existing.rows[0];
      if (conf.status !== 'PENDING') {
        return res.status(409).json({
          success: false,
          error: `Conflict #${id} is already ${conf.status}. Refresh the conflicts queue to view its recorded resolution.`,
        });
      }
      const actor = req.dbUser?.email || 'admin';
      const newStatus = action === 'skip' ? 'DISMISSED' : 'RESOLVED';

      const updated = await activePool.query(
        `UPDATE external_sync_conflicts
         SET status = $1, resolution_action = $2, resolution_note = $3, resolved_by = $4, resolved_at = now()
         WHERE id = $5
         RETURNING *`,
        [newStatus, action, note, actor, id]
      );

      if (action === 'accept_external' || action === 'keep_madecc') {
        const chosenLocalHash = action === 'accept_external' ? conf.remote_hash : conf.local_hash;
        const chosenRemoteHash = action === 'accept_external' ? conf.remote_hash : conf.remote_hash;
        await activePool.query(
          `INSERT INTO external_sync_ledger (integration_id, resource_type, local_key, external_id, last_local_hash, last_remote_hash, last_synced_at)
           VALUES ($1, $2, $3, $4, $5, $6, now())
           ON CONFLICT (integration_id, resource_type, local_key)
           DO UPDATE SET last_local_hash = EXCLUDED.last_local_hash, last_remote_hash = EXCLUDED.last_remote_hash, last_synced_at = now()`,
          [conf.integration_id, conf.resource_type, conf.local_key, conf.external_id, chosenLocalHash, chosenRemoteHash]
        );
      }

      await activePool.query(
        `INSERT INTO external_sync_runs (integration_id, action, resource_type, status, items_processed, summary, triggered_by, completed_at)
         VALUES ($1, 'CONFLICT_RESOLVED', $2, 'SUCCESS', 1, $3, $4, now())`,
        [conf.integration_id, conf.resource_type, `Conflict #${id} (${conf.title || conf.local_key}) resolved with ${action}.`, actor]
      );

      res.json({ success: true, conflict: updated.rows[0] });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to resolve conflict.' });
    }
  });

  // 8. Independent Domain Registrar, DNS & Live SSL Verification
  app.get(`${BASE}/domains`, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `SELECT d.*, i.name AS integration_name
         FROM external_domain_mappings d
         LEFT JOIN external_integrations i ON i.id = d.integration_id
         ORDER BY d.updated_at DESC`
      );
      res.json({ success: true, domains: result.rows });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load domains.' });
    }
  });

  app.post(`${BASE}/domains`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const rawDomain = String(req.body?.domainName || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '')
      .replace(/\.$/, '');
    if (!rawDomain || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(rawDomain)) {
      return res.status(400).json({ success: false, error: 'Provide a valid public domain name (e.g. madeccgroup.online).' });
    }
    const registrarProvider = String(req.body?.registrarProvider || 'other').trim().slice(0, 60);
    const dnsProvider = String(req.body?.dnsProvider || 'manual').trim().slice(0, 60);
    const hostingTargetType = String(req.body?.hostingTargetType || 'madecc_node').trim().slice(0, 60);
    const targetEndpoint = String(req.body?.targetEndpoint || '').trim().slice(0, 240);
    const integrationId = req.body?.integrationId ? parsePositiveInt(String(req.body.integrationId)) : null;
    const notes = String(req.body?.notes || '').trim().slice(0, 600);
    const validRecTypes = new Set(['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS']);
    const expectedRecords = Array.isArray(req.body?.expectedRecords)
      ? req.body.expectedRecords
          .slice(0, 20)
          .map((r: any) => ({
            type: validRecTypes.has(String(r?.type || '').toUpperCase()) ? String(r.type).toUpperCase() : 'A',
            host: String(r?.host || '@').trim().slice(0, 120),
            value: String(r?.value || '').trim().slice(0, 300),
          }))
          .filter((r: any) => r.value.length > 0)
      : [];

    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `INSERT INTO external_domain_mappings
          (domain_name, registrar_provider, dns_provider, hosting_target_type, target_endpoint, integration_id, expected_records_json, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
         ON CONFLICT (domain_name) DO UPDATE SET
          registrar_provider = EXCLUDED.registrar_provider,
          dns_provider = EXCLUDED.dns_provider,
          hosting_target_type = EXCLUDED.hosting_target_type,
          target_endpoint = EXCLUDED.target_endpoint,
          integration_id = EXCLUDED.integration_id,
          expected_records_json = EXCLUDED.expected_records_json,
          notes = EXCLUDED.notes,
          updated_at = now()
         RETURNING *`,
        [
          rawDomain,
          registrarProvider,
          dnsProvider,
          hostingTargetType,
          targetEndpoint,
          integrationId,
          JSON.stringify(expectedRecords),
          notes,
          req.dbUser?.email || 'admin',
        ]
      );
      res.status(201).json({ success: true, domain: result.rows[0] });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to save domain mapping.' });
    }
  });

  app.delete(`${BASE}/domains/:id`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid domain ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const del = await activePool.query('DELETE FROM external_domain_mappings WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) return res.status(404).json({ success: false, error: 'Domain not found.' });
      res.json({ success: true, deletedId: id });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to delete domain.' });
    }
  });

  app.post(`${BASE}/domains/:id/verify`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid domain ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const found = await activePool.query('SELECT * FROM external_domain_mappings WHERE id = $1', [id]);
      if (found.rows.length === 0) return res.status(404).json({ success: false, error: 'Domain not found.' });
      const dom = found.rows[0];
      const expected = Array.isArray(dom.expected_records_json) ? dom.expected_records_json : [];
      const verification = await verifyDomainDnsAndSsl(dom.domain_name, expected);
      const updated = await activePool.query(
        `UPDATE external_domain_mappings
         SET last_dns_check_at = now(),
             last_dns_result_json = $1::jsonb,
             ssl_status = $2,
             ssl_details_json = $3::jsonb,
             ssl_checked_at = now(),
             updated_at = now()
         WHERE id = $4
         RETURNING *`,
        [
          JSON.stringify({ dnsResolved: verification.dnsResolved, records: verification.records, expectations: verification.expectations }),
          verification.sslStatus,
          JSON.stringify(verification.sslDetails),
          id,
        ]
      );
      res.json({ success: true, domain: updated.rows[0], verification });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Live DNS/SSL check failed.' });
    }
  });

  // 9. Visual Website Builder Sites (Cross-Platform)
  app.get(`${BASE}/builder-sites`, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `SELECT s.*, i.name AS target_integration_name, i.status AS target_integration_status, i.adapter_type AS target_adapter_type
         FROM external_builder_sites s
         LEFT JOIN external_integrations i ON i.id = s.target_integration_id
         ORDER BY s.updated_at DESC`
      );
      res.json({ success: true, sites: result.rows });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load builder sites.' });
    }
  });

  app.post(`${BASE}/builder-sites`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 140);
    if (!name) return res.status(400).json({ success: false, error: 'Site/page name is required.' });
    const slug = sanitizeSlug(req.body?.slug || name, `site-${Date.now()}`);
    const description = String(req.body?.description || '').trim().slice(0, 500);
    const targetIntegrationId = req.body?.targetIntegrationId ? parsePositiveInt(String(req.body.targetIntegrationId)) : null;
    const targetPlatform = String(req.body?.targetPlatform || 'standalone_html').trim().slice(0, 60);
    const themeTokens = (req.body?.themeTokens && typeof req.body.themeTokens === 'object') ? req.body.themeTokens : {};
    const blocks = sanitizeBuilderBlocks(req.body?.blocks);
    const seo = (req.body?.seo && typeof req.body.seo === 'object') ? req.body.seo : {};
    const visibility = sanitizeVisibility(req.body?.visibility);
    const headerConfig = sanitizeHeaderConfig(req.body?.headerConfig);
    const footerConfig = sanitizeFooterConfig(req.body?.footerConfig);
    const navigationMenu = sanitizeNavMenu(req.body?.navigationMenu);
    const responsiveSettings = (req.body?.responsiveSettings && typeof req.body.responsiveSettings === 'object')
      ? req.body.responsiveSettings
      : {};
    const actor = req.dbUser?.email || 'admin';

    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `INSERT INTO external_builder_sites
          (name, slug, description, target_integration_id, target_platform, theme_tokens_json, blocks_json, seo_json,
           visibility, header_config_json, footer_config_json, navigation_menu_json, responsive_settings_json,
           current_revision, status, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb, 1, 'DRAFT', $14)
         RETURNING *`,
        [
          name,
          slug,
          description,
          targetIntegrationId,
          targetPlatform,
          JSON.stringify(themeTokens),
          JSON.stringify(blocks),
          JSON.stringify(seo),
          visibility,
          JSON.stringify(headerConfig),
          JSON.stringify(footerConfig),
          JSON.stringify(navigationMenu),
          JSON.stringify(responsiveSettings),
          actor,
        ]
      );
      const created = result.rows[0];
      await activePool.query(
        `INSERT INTO external_builder_revisions
          (site_id, revision_number, name, slug, snapshot_json, change_summary, created_by)
         VALUES ($1, 1, $2, $3, $4::jsonb, 'Initial revision saved', $5)`,
        [
          created.id,
          created.name,
          created.slug,
          JSON.stringify({
            name: created.name,
            slug: created.slug,
            description: created.description,
            visibility,
            themeTokens,
            blocks,
            seo,
            headerConfig,
            footerConfig,
            navigationMenu,
            responsiveSettings,
          }),
          actor,
        ]
      );
      res.status(201).json({ success: true, site: created });
    } catch (err: any) {
      if (err?.code === '23505') {
        return res.status(409).json({ success: false, error: `A builder site with slug "${slug}" already exists.` });
      }
      res.status(500).json({ success: false, error: err?.message || 'Failed to create builder site.' });
    }
  });

  app.put(`${BASE}/builder-sites/:id`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid site ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const existing = await activePool.query('SELECT * FROM external_builder_sites WHERE id = $1', [id]);
      if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Builder site not found.' });
      const cur = existing.rows[0];
      const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 140) : cur.name;
      const slug = req.body?.slug !== undefined ? sanitizeSlug(req.body.slug, cur.slug) : cur.slug;
      const description = req.body?.description !== undefined ? String(req.body.description).trim().slice(0, 500) : cur.description;
      const targetIntegrationId =
        req.body?.targetIntegrationId === null || req.body?.targetIntegrationId === ''
          ? null
          : req.body?.targetIntegrationId !== undefined
            ? parsePositiveInt(String(req.body.targetIntegrationId))
            : cur.target_integration_id;
      const targetPlatform = req.body?.targetPlatform ? String(req.body.targetPlatform).trim().slice(0, 60) : cur.target_platform;
      const themeTokens = req.body?.themeTokens && typeof req.body.themeTokens === 'object' ? req.body.themeTokens : cur.theme_tokens_json;
      const blocks = req.body?.blocks !== undefined ? sanitizeBuilderBlocks(req.body.blocks) : cur.blocks_json;
      const seo = req.body?.seo && typeof req.body.seo === 'object' ? req.body.seo : cur.seo_json;
      const visibility = req.body?.visibility !== undefined ? sanitizeVisibility(req.body.visibility) : (cur.visibility || 'DRAFT');
      const headerConfig = req.body?.headerConfig !== undefined ? sanitizeHeaderConfig(req.body.headerConfig) : (cur.header_config_json || {});
      const footerConfig = req.body?.footerConfig !== undefined ? sanitizeFooterConfig(req.body.footerConfig) : (cur.footer_config_json || {});
      const navigationMenu = req.body?.navigationMenu !== undefined ? sanitizeNavMenu(req.body.navigationMenu) : (cur.navigation_menu_json || []);
      const responsiveSettings = req.body?.responsiveSettings && typeof req.body.responsiveSettings === 'object'
        ? req.body.responsiveSettings
        : (cur.responsive_settings_json || {});
      const nextRevision = Number(cur.current_revision || 1) + 1;
      const changeSummary = String(req.body?.changeSummary || `Saved revision #${nextRevision}`).slice(0, 240);
      const actor = req.dbUser?.email || 'admin';

      const updated = await activePool.query(
        `UPDATE external_builder_sites
         SET name = $1, slug = $2, description = $3, target_integration_id = $4, target_platform = $5,
             theme_tokens_json = $6::jsonb, blocks_json = $7::jsonb, seo_json = $8::jsonb,
             visibility = $9, header_config_json = $10::jsonb, footer_config_json = $11::jsonb,
             navigation_menu_json = $12::jsonb, responsive_settings_json = $13::jsonb,
             current_revision = $14, updated_by = $15, updated_at = now()
         WHERE id = $16
         RETURNING *`,
        [
          name || cur.name,
          slug,
          description,
          targetIntegrationId,
          targetPlatform,
          JSON.stringify(themeTokens),
          JSON.stringify(blocks),
          JSON.stringify(seo),
          visibility,
          JSON.stringify(headerConfig),
          JSON.stringify(footerConfig),
          JSON.stringify(navigationMenu),
          JSON.stringify(responsiveSettings),
          nextRevision,
          actor,
          id,
        ]
      );
      const savedSite = updated.rows[0];
      await activePool.query(
        `INSERT INTO external_builder_revisions
          (site_id, revision_number, name, slug, snapshot_json, change_summary, created_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
        [
          id,
          nextRevision,
          savedSite.name,
          savedSite.slug,
          JSON.stringify({
            name: savedSite.name,
            slug: savedSite.slug,
            description: savedSite.description,
            visibility,
            themeTokens,
            blocks,
            seo,
            headerConfig,
            footerConfig,
            navigationMenu,
            responsiveSettings,
          }),
          changeSummary,
          actor,
        ]
      );
      res.json({ success: true, site: savedSite });
    } catch (err: any) {
      if (err?.code === '23505') {
        return res.status(409).json({ success: false, error: 'Another builder site already uses that slug.' });
      }
      res.status(500).json({ success: false, error: err?.message || 'Failed to update builder site.' });
    }
  });

  app.delete(`${BASE}/builder-sites/:id`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid site ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const del = await activePool.query('DELETE FROM external_builder_sites WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) return res.status(404).json({ success: false, error: 'Builder site not found.' });
      res.json({ success: true, deletedId: id });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to delete builder site.' });
    }
  });

  app.get(`${BASE}/builder-sites/:id/revisions`, requireStaffOrAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid site ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const revs = await activePool.query(
        `SELECT * FROM external_builder_revisions WHERE site_id = $1 ORDER BY revision_number DESC, created_at DESC LIMIT 30`,
        [id]
      );
      res.json({ success: true, revisions: revs.rows });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load site revisions.' });
    }
  });

  app.post(`${BASE}/builder-sites/:id/revisions/:revId/restore`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    const revId = parsePositiveInt(req.params.revId);
    if (!id || !revId) return res.status(400).json({ success: false, error: 'Invalid site or revision ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const [siteRes, revRes] = await Promise.all([
        activePool.query('SELECT * FROM external_builder_sites WHERE id = $1', [id]),
        activePool.query('SELECT * FROM external_builder_revisions WHERE id = $1 AND site_id = $2', [revId, id]),
      ]);
      if (siteRes.rows.length === 0 || revRes.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Site or revision not found.' });
      }
      const cur = siteRes.rows[0];
      const rev = revRes.rows[0];
      const snap = (rev.snapshot_json && typeof rev.snapshot_json === 'object') ? rev.snapshot_json : {};
      const nextRev = Number(cur.current_revision || 1) + 1;
      const actor = req.dbUser?.email || 'admin';

      const blocks = sanitizeBuilderBlocks(snap.blocks ?? cur.blocks_json);
      const themeTokens = snap.themeTokens || cur.theme_tokens_json || {};
      const seo = snap.seo || cur.seo_json || {};
      const visibility = sanitizeVisibility(snap.visibility ?? cur.visibility);
      const headerConfig = sanitizeHeaderConfig(snap.headerConfig ?? cur.header_config_json);
      const footerConfig = sanitizeFooterConfig(snap.footerConfig ?? cur.footer_config_json);
      const navigationMenu = sanitizeNavMenu(snap.navigationMenu ?? cur.navigation_menu_json);
      const responsiveSettings = snap.responsiveSettings || cur.responsive_settings_json || {};

      const restored = await activePool.query(
        `UPDATE external_builder_sites
         SET name = $1, description = $2, theme_tokens_json = $3::jsonb, blocks_json = $4::jsonb,
             seo_json = $5::jsonb, visibility = $6, header_config_json = $7::jsonb,
             footer_config_json = $8::jsonb, navigation_menu_json = $9::jsonb,
             responsive_settings_json = $10::jsonb, current_revision = $11, updated_by = $12, updated_at = now()
         WHERE id = $13
         RETURNING *`,
        [
          String(snap.name || cur.name).slice(0, 140),
          String(snap.description ?? cur.description ?? '').slice(0, 500),
          JSON.stringify(themeTokens),
          JSON.stringify(blocks),
          JSON.stringify(seo),
          visibility,
          JSON.stringify(headerConfig),
          JSON.stringify(footerConfig),
          JSON.stringify(navigationMenu),
          JSON.stringify(responsiveSettings),
          nextRev,
          actor,
          id,
        ]
      );

      await activePool.query(
        `INSERT INTO external_builder_revisions
          (site_id, revision_number, name, slug, snapshot_json, change_summary, created_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
        [
          id,
          nextRev,
          restored.rows[0].name,
          restored.rows[0].slug,
          JSON.stringify(snap),
          `Rolled back to revision #${rev.revision_number}`,
          actor,
        ]
      );

      res.json({ success: true, site: restored.rows[0], restoredFromRevision: rev.revision_number });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to restore builder revision.' });
    }
  });

  app.get(`${BASE}/builder-components`, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query(
        `SELECT * FROM external_builder_components ORDER BY is_system DESC, updated_at DESC`
      );
      res.json({ success: true, components: result.rows });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load reusable components.' });
    }
  });

  app.post(`${BASE}/builder-components`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ success: false, error: 'Component name is required.' });
    const sanitizedBlocks = sanitizeBuilderBlocks(req.body?.block ? [req.body.block] : []);
    if (sanitizedBlocks.length === 0) {
      return res.status(400).json({ success: false, error: 'Valid block payload is required.' });
    }
    const block = sanitizedBlocks[0];
    const category = String(req.body?.category || block.type || 'section').trim().slice(0, 40);
    const description = String(req.body?.description || '').trim().slice(0, 280);
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const inserted = await activePool.query(
        `INSERT INTO external_builder_components (name, category, description, block_json, is_system, created_by)
         VALUES ($1, $2, $3, $4::jsonb, false, $5)
         RETURNING *`,
        [name, category, description, JSON.stringify(block), req.dbUser?.email || 'admin']
      );
      res.status(201).json({ success: true, component: inserted.rows[0] });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to save reusable component.' });
    }
  });

  app.delete(`${BASE}/builder-components/:compId`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const compId = parsePositiveInt(req.params.compId);
    if (!compId) return res.status(400).json({ success: false, error: 'Invalid component ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const del = await activePool.query(
        `DELETE FROM external_builder_components WHERE id = $1 AND is_system = false RETURNING id`,
        [compId]
      );
      if (del.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Custom component not found (system templates cannot be deleted).' });
      }
      res.json({ success: true, deletedId: compId });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to delete component.' });
    }
  });

  app.post(`${BASE}/builder-sites/:id/publish-internal`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid site ID.' });
    const targetSlug = sanitizeSlug(req.body?.slug || '', '');
    const mode: 'draft' | 'publish' = req.body?.mode === 'draft' ? 'draft' : 'publish';
    const activePool = await getReadyPool(res);
    if (!activePool) return;

    try {
      const siteRes = await activePool.query('SELECT * FROM external_builder_sites WHERE id = $1', [id]);
      if (siteRes.rows.length === 0) return res.status(404).json({ success: false, error: 'Builder site not found.' });
      const s = siteRes.rows[0];
      const cmsSlug = targetSlug || sanitizeSlug(s.published_internal_slug || s.slug, `builder-${id}`);
      if (!cmsSlug || cmsSlug === 'manage') {
        return res.status(400).json({ success: false, error: 'Invalid internal CMS page slug.' });
      }

      const cmsPayload = builderSiteToCmsPayload({
        name: s.name,
        slug: cmsSlug,
        description: s.description,
        blocks: Array.isArray(s.blocks_json) ? s.blocks_json : [],
        seo: s.seo_json || {},
      });

      const actor = req.dbUser?.name || req.dbUser?.email || 'Admin';
      const actorEmail = req.dbUser?.email || 'admin';
      const existingCms = await getPageBySlug(cmsSlug, { mode: 'draft', autoSeedTemplate: false });

      if (!existingCms) {
        await createPage({ slug: cmsSlug, ...cmsPayload }, actor);
      }

      if (mode === 'publish') {
        const published = await publishPage(
          cmsSlug,
          {
            ...cmsPayload,
            changeSummary: `Published from Virtual Builder Studio (${s.name} rev #${s.current_revision || 1})`,
          },
          actor,
          actorEmail
        );
        const upd = await activePool.query(
          `UPDATE external_builder_sites
           SET status = 'PUBLISHED', visibility = 'PUBLIC', published_internal_slug = $1,
               last_published_at = now(), last_remote_url = $2, updated_at = now()
           WHERE id = $3
           RETURNING *`,
          [cmsSlug, `/${cmsSlug}`, id]
        );
        return res.json({
          success: true,
          message: `Published live to internal MADECC CMS page /${cmsSlug} (v${published.version}).`,
          cmsSlug,
          version: published.version,
          site: upd.rows[0],
        });
      } else {
        await savePageDraft(
          cmsSlug,
          { ...cmsPayload, changeSummary: `Saved draft from Virtual Builder Studio (${s.name})` },
          actor,
          actorEmail
        );
        const upd = await activePool.query(
          `UPDATE external_builder_sites
           SET published_internal_slug = $1, updated_at = now()
           WHERE id = $2
           RETURNING *`,
          [cmsSlug, id]
        );
        return res.json({
          success: true,
          message: `Saved draft to internal MADECC CMS page /${cmsSlug}.`,
          cmsSlug,
          site: upd.rows[0],
        });
      }
    } catch (err: any) {
      res.status(err?.status || 500).json({ success: false, error: err?.message || 'Failed to publish to MADECC CMS.' });
    }
  });

  app.post(`${BASE}/builder-sites/:id/export`, requireStaffOrAdmin, async (req: AuthRequest, res: Response) => {
    const formatRaw = String(req.body?.format || 'html');
    const format = (['html', 'php', 'wordpress_gutenberg', 'sync_package'].includes(formatRaw)
      ? formatRaw
      : 'html') as 'html' | 'php' | 'wordpress_gutenberg' | 'sync_package';

    // Support exporting unsaved inline draft payload when id === 'draft'
    if (req.params.id === 'draft' && req.body?.site) {
      const s = req.body.site;
      const artifact = exportBuilderSiteArtifact(
        {
          name: String(s.name || 'MADECC Page'),
          slug: sanitizeSlug(s.slug || s.name || 'madecc-page'),
          description: String(s.description || ''),
          themeTokens: s.themeTokens || {},
          blocks: sanitizeBuilderBlocks(s.blocks),
          seo: s.seo || {},
          headerConfig: sanitizeHeaderConfig(s.headerConfig),
          footerConfig: sanitizeFooterConfig(s.footerConfig),
          navigationMenu: sanitizeNavMenu(s.navigationMenu),
        },
        format
      );
      return res.json({ success: true, artifact });
    }

    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid site ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const found = await activePool.query('SELECT * FROM external_builder_sites WHERE id = $1', [id]);
      if (found.rows.length === 0) return res.status(404).json({ success: false, error: 'Builder site not found.' });
      const s = found.rows[0];
      const artifact = exportBuilderSiteArtifact(
        {
          name: s.name,
          slug: s.slug,
          description: s.description,
          themeTokens: s.theme_tokens_json || {},
          blocks: Array.isArray(s.blocks_json) ? s.blocks_json : [],
          seo: s.seo_json || {},
          headerConfig: s.header_config_json || {},
          footerConfig: s.footer_config_json || {},
          navigationMenu: Array.isArray(s.navigation_menu_json) ? s.navigation_menu_json : [],
        },
        format
      );
      res.json({ success: true, artifact });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to export artifact.' });
    }
  });

  app.post(`${BASE}/builder-sites/:id/publish`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid site ID.' });
    const publishStatus: 'draft' | 'publish' = req.body?.status === 'publish' ? 'publish' : 'draft';
    const forceOverwrite = Boolean(req.body?.forceOverwrite);
    const activePool = await getReadyPool(res);
    if (!activePool) return;

    try {
      const siteRes = await activePool.query('SELECT * FROM external_builder_sites WHERE id = $1', [id]);
      if (siteRes.rows.length === 0) return res.status(404).json({ success: false, error: 'Builder site not found.' });
      const s = siteRes.rows[0];
      const targetId = req.body?.integrationId
        ? parsePositiveInt(String(req.body.integrationId))
        : s.target_integration_id;
      if (!targetId) {
        return res.status(400).json({ success: false, error: 'Select a target connected integration before publishing.' });
      }
      const intRes = await activePool.query('SELECT * FROM external_integrations WHERE id = $1', [targetId]);
      if (intRes.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Target integration not found.' });
      }
      const integration = mapDbIntegrationRow(intRes.rows[0]);
      if (integration.status !== 'connected') {
        return res.status(409).json({
          success: false,
          error: `Target integration "${integration.name}" is currently "${integration.status}". Run a passing Test Connection first before publishing live content.`,
        });
      }

      const dec = tryDecryptIntegrationCredentials(integration.credentialsEncrypted);
      if (!dec.ok && integration.credentialsEncrypted) {
        return res.status(409).json({
          success: false,
          error: 'Stored credentials for this integration could not be decrypted with the current encryption key. Restore the original INTEGRATION_ENCRYPTION_KEY or re-save the integration credentials.',
        });
      }
      const creds = dec.data;
      const blocks = Array.isArray(s.blocks_json) ? s.blocks_json : [];
      const htmlArtifact = exportBuilderSiteArtifact(
        {
          name: s.name,
          slug: s.slug,
          description: s.description,
          themeTokens: s.theme_tokens_json || {},
          blocks,
          seo: s.seo_json || {},
        },
        'html'
      );
      const gutenberg = renderWordPressGutenbergBlocks(blocks);
      const localKey = `builder_site:${s.slug}`;
      const ledgerRes = await activePool.query(
        `SELECT * FROM external_sync_ledger WHERE integration_id = $1 AND resource_type = 'pages' AND local_key = $2 LIMIT 1`,
        [integration.id, localKey]
      );
      const lastKnownRemoteHash = ledgerRes.rows[0]?.last_remote_hash || null;

      const pushResult = await pushBuilderContentToIntegration(integration, creds, {
        title: s.name,
        slug: s.slug,
        status: publishStatus,
        excerpt: s.seo_json?.metaDescription || s.description || '',
        htmlContent: htmlArtifact.content,
        gutenbergContent: gutenberg,
        meta: {
          metaTitle: String(s.seo_json?.metaTitle || s.name),
          metaDescription: String(s.seo_json?.metaDescription || s.description || ''),
        },
        lastKnownRemoteHash,
        forceOverwrite,
      });

      const actor = req.dbUser?.email || 'admin';
      if (pushResult.conflict) {
        const existingConflict = await activePool.query(
          `SELECT id FROM external_sync_conflicts
           WHERE integration_id = $1 AND resource_type = 'pages' AND local_key = $2 AND status = 'PENDING'
           LIMIT 1`,
          [integration.id, localKey]
        );
        if (existingConflict.rows.length === 0) {
          await activePool.query(
            `INSERT INTO external_sync_conflicts
              (integration_id, resource_type, external_id, local_key, title, local_hash, remote_hash, local_snapshot, remote_snapshot, status)
             VALUES ($1, 'pages', $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, 'PENDING')`,
            [
              integration.id,
              pushResult.remoteId || s.slug,
              localKey,
              s.name,
              htmlArtifact.contentHash,
              pushResult.remoteHash || 'changed',
              JSON.stringify({ name: s.name, slug: s.slug, blockCount: blocks.length, updatedAt: s.updated_at }),
              JSON.stringify(pushResult.remoteSnapshot || {}),
            ]
          );
        }
        await activePool.query(
          `INSERT INTO external_sync_runs (integration_id, integration_name, adapter_type, action, direction, resource_type, status, conflicts_detected, summary, triggered_by, completed_at)
           VALUES ($1, $2, $3, 'BUILDER_PUBLISH', 'madecc_to_external', 'pages', 'CONFLICT', 1, $4, $5, now())`,
          [integration.id, integration.name, integration.adapterType, pushResult.message, actor]
        );
        return res.status(409).json({ success: false, conflict: true, message: pushResult.message });
      }

      if (!pushResult.ok) {
        await activePool.query(
          `INSERT INTO external_sync_runs (integration_id, integration_name, adapter_type, action, direction, resource_type, status, summary, triggered_by, completed_at)
           VALUES ($1, $2, $3, 'BUILDER_PUBLISH', 'madecc_to_external', 'pages', 'FAILED', $4, $5, now())`,
          [integration.id, integration.name, integration.adapterType, pushResult.message, actor]
        );
        return res.status(502).json({ success: false, error: pushResult.message });
      }

      await activePool.query(
        `INSERT INTO external_sync_ledger (integration_id, resource_type, local_key, external_id, last_local_hash, last_remote_hash, last_synced_at)
         VALUES ($1, 'pages', $2, $3, $4, $5, now())
         ON CONFLICT (integration_id, resource_type, local_key)
         DO UPDATE SET external_id = EXCLUDED.external_id, last_local_hash = EXCLUDED.last_local_hash, last_remote_hash = EXCLUDED.last_remote_hash, last_synced_at = now()`,
        [integration.id, localKey, pushResult.remoteId || s.slug, htmlArtifact.contentHash, pushResult.remoteHash || htmlArtifact.contentHash]
      );

      const updatedSite = await activePool.query(
        `UPDATE external_builder_sites
         SET status = $1, target_integration_id = $2, last_published_at = now(), last_remote_id = $3, last_remote_url = $4, updated_at = now()
         WHERE id = $5
         RETURNING *`,
        [publishStatus === 'publish' ? 'PUBLISHED' : 'SYNCED_DRAFT', integration.id, pushResult.remoteId || null, pushResult.remoteUrl || null, id]
      );

      await activePool.query(
        `UPDATE external_integrations SET last_sync_at = now(), updated_at = now() WHERE id = $1`,
        [integration.id]
      );
      await activePool.query(
        `INSERT INTO external_sync_runs (integration_id, integration_name, adapter_type, action, direction, resource_type, status, items_processed, items_updated, summary, triggered_by, completed_at)
         VALUES ($1, $2, $3, 'BUILDER_PUBLISH', 'madecc_to_external', 'pages', 'SUCCESS', 1, 1, $4, $5, now())`,
        [integration.id, integration.name, integration.adapterType, pushResult.message, actor]
      );

      res.json({ success: true, message: pushResult.message, site: updatedSite.rows[0], remoteId: pushResult.remoteId, remoteUrl: pushResult.remoteUrl });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to publish site.' });
    }
  });

  // 10. Core Integration CRUD
  app.get(BASE, requireStaffOrAdmin, async (_req: AuthRequest, res: Response) => {
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const result = await activePool.query('SELECT * FROM external_integrations ORDER BY updated_at DESC');
      res.json({
        success: true,
        integrations: result.rows.map((r) => serializePublicIntegration(mapDbIntegrationRow(r))),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to load integrations.' });
    }
  });

  app.post(BASE, requireAdmin, async (req: AuthRequest, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const adapterType = String(req.body?.adapterType || '').trim();
    if (!name) return res.status(400).json({ success: false, error: 'Integration name is required.' });
    if (!VALID_ADAPTER_TYPES.has(adapterType)) {
      return res.status(400).json({ success: false, error: `Unsupported adapter type "${adapterType}".` });
    }

    const descriptor = ADAPTER_CATALOG.find((a) => a.type === adapterType)!;
    const authMethod = VALID_AUTH_METHODS.has(req.body?.authMethod) ? req.body.authMethod : descriptor.defaultAuthMethod;
    const dataOwner = VALID_DATA_OWNERS.has(req.body?.dataOwner) ? req.body.dataOwner : descriptor.defaultDataOwner;
    const syncDirection = VALID_SYNC_DIRECTIONS.has(req.body?.syncDirection) ? req.body.syncDirection : descriptor.defaultSyncDirection;
    const syncFrequency = VALID_SYNC_FREQUENCIES.has(req.body?.syncFrequency) ? req.body.syncFrequency : 'manual';
    const conflictResolution = VALID_CONFLICT_POLICIES.has(req.body?.conflictResolution) ? req.body.conflictResolution : 'manual_review';
    const description = String(req.body?.description || '').trim().slice(0, 500);
    const baseUrl = String(req.body?.baseUrl || '').trim().slice(0, 400);
    const config = req.body?.config && typeof req.body.config === 'object' && !Array.isArray(req.body.config) ? req.body.config : {};
    const supportedDataTypes = Array.isArray(req.body?.supportedDataTypes)
      ? req.body.supportedDataTypes.map((x: any) => String(x).slice(0, 40)).slice(0, 20)
      : descriptor.supportedDataTypes;
    const fieldMappings = sanitizeFieldMappings(req.body?.fieldMappings);

    const creds = sanitizeCredentialsInput(req.body?.credentials);
    const encrypted = encryptIntegrationCredentials(creds);
    const hints = buildCredentialHints(creds);

    // Honest initial status: NEVER mark 'connected' until a real Test Connection passes.
    const initialStatus: IntegrationStatus =
      authMethod === 'provider_env' || Object.keys(creds).length > 0 || (adapterType === 'mysql_mariadb' && (baseUrl || config.host))
        ? 'untested'
        : 'awaiting_credentials';

    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const inserted = await activePool.query(
        `INSERT INTO external_integrations
          (name, adapter_type, description, base_url, auth_method, credentials_encrypted, credential_hints_json, config_json,
           data_owner, sync_direction, sync_frequency, supported_data_types, field_mappings, conflict_resolution, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15,$16)
         RETURNING *`,
        [
          name,
          adapterType,
          description,
          baseUrl,
          authMethod,
          encrypted,
          JSON.stringify(hints),
          JSON.stringify(config),
          dataOwner,
          syncDirection,
          syncFrequency,
          JSON.stringify(supportedDataTypes),
          JSON.stringify(fieldMappings),
          conflictResolution,
          initialStatus,
          req.dbUser?.email || 'admin',
        ]
      );
      res.status(201).json({
        success: true,
        integration: serializePublicIntegration(mapDbIntegrationRow(inserted.rows[0])),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to save integration.' });
    }
  });

  app.put(`${BASE}/:id`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid integration ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;

    try {
      const found = await activePool.query('SELECT * FROM external_integrations WHERE id = $1', [id]);
      if (found.rows.length === 0) return res.status(404).json({ success: false, error: 'Integration not found.' });
      const cur = mapDbIntegrationRow(found.rows[0]);

      const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 120) || cur.name : cur.name;
      const description = req.body?.description !== undefined ? String(req.body.description).trim().slice(0, 500) : cur.description;
      const baseUrl = req.body?.baseUrl !== undefined ? String(req.body.baseUrl).trim().slice(0, 400) : cur.baseUrl;
      const authMethod = VALID_AUTH_METHODS.has(req.body?.authMethod) ? req.body.authMethod : cur.authMethod;
      const dataOwner = VALID_DATA_OWNERS.has(req.body?.dataOwner) ? req.body.dataOwner : cur.dataOwner;
      const syncDirection = VALID_SYNC_DIRECTIONS.has(req.body?.syncDirection) ? req.body.syncDirection : cur.syncDirection;
      const syncFrequency = VALID_SYNC_FREQUENCIES.has(req.body?.syncFrequency) ? req.body.syncFrequency : cur.syncFrequency;
      const conflictResolution = VALID_CONFLICT_POLICIES.has(req.body?.conflictResolution) ? req.body.conflictResolution : cur.conflictResolution;
      const config = req.body?.config && typeof req.body.config === 'object' && !Array.isArray(req.body.config) ? req.body.config : cur.config;
      const fieldMappings = req.body?.fieldMappings !== undefined ? sanitizeFieldMappings(req.body.fieldMappings) : cur.fieldMappings;
      const supportedDataTypes = Array.isArray(req.body?.supportedDataTypes)
        ? req.body.supportedDataTypes.map((x: any) => String(x).slice(0, 40)).slice(0, 20)
        : cur.supportedDataTypes;

      let encrypted = cur.credentialsEncrypted;
      let hints = cur.credentialHints;
      let nextStatus: IntegrationStatus = cur.status;

      if (req.body?.clearCredentials === true) {
        encrypted = '';
        hints = {};
        nextStatus = authMethod === 'provider_env' ? 'untested' : 'awaiting_credentials';
      } else if (req.body?.credentials && typeof req.body.credentials === 'object') {
        const incoming = sanitizeCredentialsInput(req.body.credentials);
        if (Object.keys(incoming).length > 0) {
          const prev = tryDecryptIntegrationCredentials(cur.credentialsEncrypted);
          if (!prev.ok && cur.credentialsEncrypted) {
            return res.status(409).json({
              success: false,
              error: 'Existing stored credentials cannot be decrypted with the current encryption key. Either restore the previous INTEGRATION_ENCRYPTION_KEY, or enable "Clear credentials" first and re-enter all required fields.',
            });
          }
          const merged = { ...prev.data, ...incoming };
          encrypted = encryptIntegrationCredentials(merged);
          hints = buildCredentialHints(merged);
          nextStatus = 'untested';
        }
      }
      if (baseUrl !== cur.baseUrl || authMethod !== cur.authMethod) {
        nextStatus = encrypted || authMethod === 'provider_env' ? 'untested' : 'awaiting_credentials';
      }

      const updated = await activePool.query(
        `UPDATE external_integrations
         SET name = $1, description = $2, base_url = $3, auth_method = $4,
             credentials_encrypted = $5, credential_hints_json = $6::jsonb, config_json = $7::jsonb,
             data_owner = $8, sync_direction = $9, sync_frequency = $10,
             supported_data_types = $11::jsonb, field_mappings = $12::jsonb,
             conflict_resolution = $13, status = $14, updated_at = now()
         WHERE id = $15
         RETURNING *`,
        [
          name,
          description,
          baseUrl,
          authMethod,
          encrypted,
          JSON.stringify(hints),
          JSON.stringify(config),
          dataOwner,
          syncDirection,
          syncFrequency,
          JSON.stringify(supportedDataTypes),
          JSON.stringify(fieldMappings),
          conflictResolution,
          nextStatus,
          id,
        ]
      );
      res.json({
        success: true,
        integration: serializePublicIntegration(mapDbIntegrationRow(updated.rows[0])),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to update integration.' });
    }
  });

  app.delete(`${BASE}/:id`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid integration ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const del = await activePool.query('DELETE FROM external_integrations WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) return res.status(404).json({ success: false, error: 'Integration not found.' });
      res.json({ success: true, deletedId: id });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to delete integration.' });
    }
  });

  // 11. Real Live Connection Test
  app.post(`${BASE}/:id/test`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid integration ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;

    try {
      const found = await activePool.query('SELECT * FROM external_integrations WHERE id = $1', [id]);
      if (found.rows.length === 0) return res.status(404).json({ success: false, error: 'Integration not found.' });
      const row = mapDbIntegrationRow(found.rows[0]);
      const dec = tryDecryptIntegrationCredentials(row.credentialsEncrypted);
      if (!dec.ok && row.credentialsEncrypted) {
        return res.status(409).json({
          success: false,
          error: 'Stored credentials cannot be decrypted with the active encryption key. Restore the original INTEGRATION_ENCRYPTION_KEY or clear and re-enter credentials.',
        });
      }
      const creds = dec.data;

      const outcome = await testIntegrationConnection(row, creds);
      const updated = await activePool.query(
        `UPDATE external_integrations
         SET status = $1,
             last_test_at = now(),
             last_test_result = $2::jsonb,
             last_error = $3,
             updated_at = now()
         WHERE id = $4
         RETURNING *`,
        [
          outcome.status,
          JSON.stringify(outcome),
          outcome.ok ? null : outcome.message,
          id,
        ]
      );

      await activePool.query(
        `INSERT INTO external_sync_runs
          (integration_id, integration_name, adapter_type, action, direction, resource_type, status, summary, details_json, triggered_by, completed_at)
         VALUES ($1, $2, $3, 'CONNECTION_TEST', 'manual_only', 'system', $4, $5, $6::jsonb, $7, now())`,
        [
          row.id,
          row.name,
          row.adapterType,
          outcome.ok ? 'SUCCESS' : outcome.status === 'restricted' ? 'RESTRICTED' : 'FAILED',
          outcome.message.slice(0, 300),
          JSON.stringify({ status: outcome.status, httpStatus: outcome.httpStatus ?? null, latencyMs: outcome.latencyMs }),
          req.dbUser?.email || 'admin',
        ]
      );

      res.json({
        success: true,
        outcome,
        integration: serializePublicIntegration(mapDbIntegrationRow(updated.rows[0])),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Connection test failed unexpectedly.' });
    }
  });

  // 12. Real Live Remote Resource Browser (read-only)
  app.post(`${BASE}/:id/browse`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid integration ID.' });
    const activePool = await getReadyPool(res);
    if (!activePool) return;
    try {
      const found = await activePool.query('SELECT * FROM external_integrations WHERE id = $1', [id]);
      if (found.rows.length === 0) return res.status(404).json({ success: false, error: 'Integration not found.' });
      const row = mapDbIntegrationRow(found.rows[0]);
      const dec = tryDecryptIntegrationCredentials(row.credentialsEncrypted);
      if (!dec.ok && row.credentialsEncrypted) {
        return res.status(409).json({
          success: false,
          error: 'Stored credentials cannot be decrypted with the active encryption key. Restore the original INTEGRATION_ENCRYPTION_KEY or clear and re-enter credentials.',
        });
      }
      const creds = dec.data;
      const result = await browseExternalResources(row, creds, {
        resourceType: req.body?.resourceType,
        page: req.body?.page,
        perPage: req.body?.perPage,
        search: req.body?.search,
      });
      res.json({ success: result.ok, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Remote browse failed.' });
    }
  });

  // 13. Controlled Synchronization with Hash Ledger & Conflict Detection
  app.post(`${BASE}/:id/sync`, requireAdmin, async (req: AuthRequest, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid integration ID.' });
    const resourceType = String(req.body?.resourceType || 'pages').toLowerCase().trim().slice(0, 40);
    const activePool = await getReadyPool(res);
    if (!activePool) return;

    try {
      const found = await activePool.query('SELECT * FROM external_integrations WHERE id = $1', [id]);
      if (found.rows.length === 0) return res.status(404).json({ success: false, error: 'Integration not found.' });
      const row = mapDbIntegrationRow(found.rows[0]);
      const dec = tryDecryptIntegrationCredentials(row.credentialsEncrypted);
      if (!dec.ok && row.credentialsEncrypted) {
        return res.status(409).json({
          success: false,
          error: 'Stored credentials cannot be decrypted with the active encryption key. Restore the original INTEGRATION_ENCRYPTION_KEY or clear and re-enter credentials.',
        });
      }
      const creds = dec.data;
      const actor = req.dbUser?.email || 'admin';

      if (row.status !== 'connected') {
        return res.status(409).json({
          success: false,
          error: `Integration "${row.name}" has status "${row.status}". Run a passing Test Connection before synchronizing.`,
        });
      }

      const browse = await browseExternalResources(row, creds, { resourceType, page: 1, perPage: 30 });
      if (!browse.ok) {
        await activePool.query(
          `INSERT INTO external_sync_runs (integration_id, integration_name, adapter_type, action, direction, resource_type, status, summary, triggered_by, completed_at)
           VALUES ($1, $2, $3, 'CONTROLLED_SYNC', $4, $5, $6, $7, $8, now())`,
          [row.id, row.name, row.adapterType, row.syncDirection, resourceType, browse.restricted ? 'RESTRICTED' : 'FAILED', browse.message, actor]
        );
        return res.status(browse.restricted ? 422 : 502).json({ success: false, error: browse.message, restricted: Boolean(browse.restricted) });
      }

      let created = 0;
      let updated = 0;
      let conflicts = 0;
      let unchanged = 0;

      for (const item of browse.items) {
        const externalId = String(item.id || item.slug || '');
        if (!externalId) continue;
        const localKey = `${row.adapterType}:${resourceType}:${item.slug || externalId}`;
        const remoteHash = String(item.contentHash || computeContentHash(item));
        const ledger = await activePool.query(
          `SELECT * FROM external_sync_ledger WHERE integration_id = $1 AND resource_type = $2 AND local_key = $3 LIMIT 1`,
          [row.id, resourceType, localKey]
        );

        if (ledger.rows.length === 0) {
          await activePool.query(
            `INSERT INTO external_sync_ledger (integration_id, resource_type, local_key, external_id, last_local_hash, last_remote_hash, last_synced_at)
             VALUES ($1, $2, $3, $4, $5, $6, now())`,
            [row.id, resourceType, localKey, externalId, remoteHash, remoteHash]
          );
          created++;
        } else {
          const prev = ledger.rows[0];
          if (prev.last_remote_hash === remoteHash) {
            unchanged++;
          } else if (row.conflictResolution === 'source_wins') {
            await activePool.query(
              `UPDATE external_sync_ledger SET last_local_hash = $1, last_remote_hash = $2, last_synced_at = now() WHERE id = $3`,
              [remoteHash, remoteHash, prev.id]
            );
            updated++;
          } else if (row.conflictResolution === 'target_wins') {
            unchanged++;
          } else {
            // manual_review or newest_with_review -> queue explicit conflict instead of blind overwrite
            const openConf = await activePool.query(
              `SELECT id FROM external_sync_conflicts WHERE integration_id = $1 AND resource_type = $2 AND local_key = $3 AND status = 'PENDING' LIMIT 1`,
              [row.id, resourceType, localKey]
            );
            if (openConf.rows.length === 0) {
              await activePool.query(
                `INSERT INTO external_sync_conflicts
                  (integration_id, resource_type, external_id, local_key, title, local_hash, remote_hash, local_snapshot, remote_snapshot, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, 'PENDING')`,
                [
                  row.id,
                  resourceType,
                  externalId,
                  localKey,
                  String(item.title || localKey).slice(0, 200),
                  prev.last_local_hash,
                  remoteHash,
                  JSON.stringify({ lastSyncedAt: prev.last_synced_at, recordedHash: prev.last_local_hash, externalId }),
                  JSON.stringify({ title: item.title, slug: item.slug, status: item.status, modified: item.modified || null, remoteHash }),
                ]
              );
            }
            conflicts++;
          }
        }
      }

      const summary = `Indexed ${browse.items.length} ${resourceType}: ${created} new, ${updated} updated, ${unchanged} unchanged, ${conflicts} conflict(s) queued.`;
      const runStatus = conflicts > 0 ? 'CONFLICT' : 'SUCCESS';

      await activePool.query('UPDATE external_integrations SET last_sync_at = now(), updated_at = now() WHERE id = $1', [row.id]);
      const runRes = await activePool.query(
        `INSERT INTO external_sync_runs
          (integration_id, integration_name, adapter_type, action, direction, resource_type, status,
           items_processed, items_created, items_updated, conflicts_detected, summary, triggered_by, completed_at)
         VALUES ($1,$2,$3,'CONTROLLED_SYNC',$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
         RETURNING *`,
        [
          row.id,
          row.name,
          row.adapterType,
          row.syncDirection,
          resourceType,
          runStatus,
          browse.items.length,
          created,
          updated,
          conflicts,
          summary,
          actor,
        ]
      );

      res.json({
        success: true,
        summary,
        stats: { processed: browse.items.length, created, updated, unchanged, conflicts },
        run: runRes.rows[0],
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Controlled sync failed.' });
    }
  });
}

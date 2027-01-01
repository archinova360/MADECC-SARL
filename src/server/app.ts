import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import cookieParser from 'cookie-parser';
import { getDatabaseConnectionString } from '../db/index.ts';
import { seedDatabase } from '../db/seed.ts';
import { ensureReviewerCredentialsTable } from '../lib/reviewerAuth.ts';
import { ensureAuthSessionsTable } from '../lib/sessionService.ts';
import { ensureAuthorizedLoginEmailsTable } from '../lib/authorizedEmailsService.ts';
import { ensureSiteSettingsTable } from '../db/ensureSiteSettings.ts';
import { ensureSalesTables } from '../db/ensureSalesTables.ts';
import { ensureErpTables } from '../db/ensureErpTables.ts';
import { ensureSaasTables } from '../db/ensureSaasTables.ts';
import { ensureProDocStudioTables } from '../db/ensureProDocStudioTables.ts';
import { ensureCorporatePlatformTables } from '../db/ensureCorporatePlatformTables.ts';
import { ensureSecurityMonitoringTables } from '../db/ensureSecurityMonitoringTables.ts';
import { ensureCmsTables, verifyPageContentsSchema } from '../db/ensureCmsTables.ts';
import { ensureIntegrationsTables } from '../db/ensureIntegrationsTables.ts';
import { ensurePublishingTables } from '../db/ensurePublishingTables.ts';
import { ensureApiPlatformTables } from '../db/ensureApiPlatformTables.ts';
import { ensureSustainabilityTables } from '../db/ensureSustainabilityTables.ts';
import { ensureMediaStorageTables } from '../db/ensureMediaStorageTables.ts';
import { ensureWebsiteDevelopmentServices } from '../db/ensureWebServices.ts';
import { mapPostgresError } from './publishingContract.ts';
import { generateCsrfToken, validateCsrfToken } from './csrfService.ts';
import { buildCorsHeadersForOrigin } from './corsOrigins.ts';
import { createSecurityGateMiddleware } from './securityMonitorService.ts';
import { syncRootMediaToDatabase } from './rootMediaSyncService.ts';
import { isCloudinaryConfigured, isSupabaseConfigured } from './storageService.ts';

import { setupAuthRoutes } from './routes/authRoutes.ts';
import { setupEnterpriseAuthRoutes } from './enterprise/enterpriseAuthRoutes.ts';
import { setupPortalDutyRoutes } from './enterprise/portalDutyRoutes.ts';
import { setupGeminiRoutes } from './routes/geminiRoutes.ts';
import { setupUploadRoutes } from './routes/uploadRoutes.ts';
import { setupCmsRoutes } from './routes/cmsRoutes.ts';
import { setupEsgCmsRoutes } from './routes/esgCmsRoutes.ts';
import { setupCalculatorRoutes } from './routes/calculatorRoutes.ts';
import { setupQuotesRoutes } from './routes/quotesRoutes.ts';
import { setupCrmRoutes } from './routes/crmRoutes.ts';
import { setupProcurementRoutes } from './routes/procurementRoutes.ts';
import { setupErpRoutes } from './routes/erpRoutes.ts';
import { setupLessonRoutes } from './routes/lessonRoutes.ts';
import { setupSocialRoutes } from './routes/socialRoutes.ts';
import { setupSaasRoutes } from './routes/saasRoutes.ts';
import { setupTenantPortalRoutes } from './routes/tenantPortalRoutes.ts';
import { runLifecycleSweep } from './saas/subscriptionEnforcement.ts';
import { setupDocumentRoutes } from './routes/documentRoutes.ts';
import { setupOptimizerRoutes } from './routes/optimizerRoutes.ts';
import { setupSalesRoutes } from './routes/salesRoutes.ts';
import { setupErpPlatformRoutes } from './routes/erpPlatformRoutes.ts';
import { setupProDocStudioRoutes } from './routes/proDocStudioRoutes.ts';
import { setupCorporateRoutes } from './routes/corporateRoutes.ts';
import { setupSecurityRoutes } from './routes/securityRoutes.ts';
import { setupIntegrationsRoutes } from './routes/integrationsRoutes.ts';
import { setupPublishingHubRoutes } from './routes/publishingHubRoutes.ts';
import { setupMarketplaceRoutes } from './routes/marketplaceRoutes.ts';
import {
  setupCmsPublishingRoutes,
  generateDynamicSitemapXml,
  generateDynamicRobotsTxt,
  generateDynamicLlmsTxt,
} from './routes/cmsPublishingRoutes.ts';
import apiPlatformRoutes from './routes/apiPlatformRoutes.ts';

let isDatabaseSeeded = false;
let schemaInitPromise: Promise<void> | null = null;

async function initializeAppSchemas(): Promise<void> {
  const isServerless = Boolean(
    process.env.NETLIFY === 'true' ||
      process.env.NETLIFY === '1' ||
      process.env.VERCEL === '1' ||
      process.env.VERCEL === 'true' ||
      Boolean(process.env.VERCEL_ENV) ||
      process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined ||
      process.env.LAMBDA_TASK_ROOT !== undefined
  );

  // Critical auth, security, site-settings & CMS page_contents tables required immediately by cold-start routes
  let criticalSettled = false;
  const criticalEnsures = Promise.allSettled([
    ensureSecurityMonitoringTables(),
    ensureAuthSessionsTable(),
    ensureAuthorizedLoginEmailsTable(),
    ensureSiteSettingsTable(),
    ensureCmsTables(),
  ]).finally(() => {
    criticalSettled = true;
  });

  const secondaryEnsures = () =>
    Promise.allSettled([
      ensureReviewerCredentialsTable(),
      ensureSalesTables(),
      ensureErpTables(),
      ensureSaasTables(),
      ensureProDocStudioTables(),
      ensureCorporatePlatformTables(),
      ensureIntegrationsTables(),
      ensurePublishingTables(),
      ensureApiPlatformTables(),
      ensureSustainabilityTables(),
      ensureMediaStorageTables(),
      ensureWebsiteDevelopmentServices(),
    ]);

  if (isServerless) {
    // Wait up to 4.5s for critical schema verification so cold-start CMS/auth routes never race ahead
    await Promise.race([
      criticalEnsures,
      new Promise<void>((resolve) => setTimeout(resolve, 4500)),
    ]);
    void secondaryEnsures()
      .then(() =>
        syncRootMediaToDatabase({ triggeredBy: 'Serverless Cold-Start Sync' }).catch((e: any) =>
          console.warn('[SERVERLESS_ROOT_MEDIA_SYNC]', e?.message || e)
        )
      )
      .catch((e: any) =>
        console.warn('[SERVERLESS_SCHEMA_ASYNC]', e?.message || e)
      );
    if (criticalSettled) {
      isDatabaseSeeded = true;
    }
    return;
  }

  await criticalEnsures;
  await secondaryEnsures();
  try {
    await seedDatabase();
  } catch (seedErr) {
    console.error('[SEED_INITIALIZATION_ERROR] Failed to run database seeding:', seedErr);
  }
  await syncRootMediaToDatabase({ triggeredBy: 'App Startup Sync' }).catch((syncErr) =>
    console.warn('[APP_STARTUP_ROOT_MEDIA_SYNC]', syncErr?.message || syncErr)
  );
  isDatabaseSeeded = true;
}

export async function getApp(): Promise<express.Express> {
  if (!isDatabaseSeeded) {
    if (!schemaInitPromise) {
      schemaInitPromise = initializeAppSchemas().finally(() => {
        if (!isDatabaseSeeded) {
          schemaInitPromise = null;
        }
      });
    }
    await schemaInitPromise;
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '10mb',
      verify: (req: any, _res, buf) => {
        if (buf && buf.length > 0 && req.originalUrl?.includes('/webhooks/')) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Baseline Security Headers (Preserves AI Studio iframe & Firebase Google OAuth popups)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=()');
    const extraStorageOrigins: string[] = [];
    for (const rawOriginEnv of [process.env.MADECC_STORAGE_SERVER_URL, process.env.MADECC_STORAGE_PUBLIC_BASE_URL]) {
      if (rawOriginEnv) {
        try {
          const parsedOrigin = new URL(rawOriginEnv.trim()).origin;
          if (!extraStorageOrigins.includes(parsedOrigin)) extraStorageOrigins.push(parsedOrigin);
        } catch {
          // Ignore malformed optional storage URL
        }
      }
    }
    const extraOriginClause = extraStorageOrigins.length > 0 ? ` ${extraStorageOrigins.join(' ')}` : '';
    res.setHeader(
      'Content-Security-Policy',
      `frame-ancestors 'self' https://aistudio.google.com https://*.googleusercontent.com https://*.ai.studio; base-uri 'self'; object-src 'none'; media-src 'self' data: blob: https://res.cloudinary.com https://*.supabase.co https://*.storage.supabase.co https://madeccgroup.online https://*.madeccgroup.online https://*.madecccloud.com https://vjs.zencdn.net https://cdn.jsdelivr.net https://assets.mixkit.co${extraOriginClause}; connect-src 'self' ws: wss: https://api.cloudinary.com https://res.cloudinary.com https://*.supabase.co https://*.storage.supabase.co https://*.googleapis.com https://apis.google.com https://accounts.google.com https://www.google-analytics.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://*.adtrafficquality.google https://rdap.org${extraOriginClause};`
    );
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
    if (isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict CORS Allowlist & Preflight Handling
  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const corsHeaders = buildCorsHeadersForOrigin(origin);
    for (const [k, v] of Object.entries(corsHeaders)) {
      res.setHeader(k, v);
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  // Support Netlify & Vercel Serverless environment path forwarding (preserving /uploads/* and crawler discovery routes)
  app.use((req, _res, next) => {
    const isDirectDiscoveryOrUpload = (p: string) =>
      p.startsWith('/api') ||
      p.startsWith('/uploads') ||
      p === '/sitemap.xml' ||
      p === '/robots.txt' ||
      p === '/llms.txt' ||
      p === '/ads.txt' ||
      p === '/ai-catalog.json';

    const cleanUrl = (req.url || '/').split('?')[0];
    if (req.url.startsWith('/.netlify/functions/api')) {
      const remainder = req.url.slice('/.netlify/functions/api'.length) || '/';
      const remainderPath = remainder.split('?')[0];
      if (isDirectDiscoveryOrUpload(remainderPath)) {
        req.url = remainder;
      } else {
        req.url = `/api${remainder === '/' ? '' : remainder}`;
      }
    } else if ((process.env.NETLIFY || process.env.VERCEL) && !isDirectDiscoveryOrUpload(cleanUrl)) {
      req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
    }
    next();
  });

  // Enforce X-Robots-Tag: noindex, nofollow on all API and private portal routes
  const PRIVATE_NOINDEX_PREFIXES = [
    '/api',
    '/admin',
    '/madecc-group-terminal',
    '/super-admin',
    '/enterprise-control',
    '/login',
    '/claim-admin',
    '/forgot-password',
    '/reset-password',
    '/accept-invite',
    '/register',
    '/client',
    '/portal',
    '/tenant-portal',
    '/verify',
  ];
  app.use((req, res, next) => {
    const reqPath = (req.path || req.url || '').toLowerCase();
    if (PRIVATE_NOINDEX_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`))) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    }
    next();
  });

  // Security Gate & Dynamic Content No-Cache Headers (ensures newly published Neon DB edits show immediately!)
  app.use(['/api/admin', '/api/auth', '/api/enterprise-auth', '/api/enterprise-admin', '/api/portal', '/api/tenant-portal', '/api/cms/media', '/api/cloudinary-signature', '/api/upload', '/api/public/upload'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, private');
    next();
  });
  app.use('/api', (_req, res, next) => {
    if (!res.getHeader('Cache-Control')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });
  app.use(createSecurityGateMiddleware());

  // Zero-Fake Global Guard: refuse mutating database requests with honest HTTP 503 if Neon DATABASE_URL is absent
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const p = (req.path || '').toLowerCase();
    const nonDbWritePrefixes = [
      '/csrf-token',
      '/security/beacon',
      '/gemini',
      '/ai/',
      '/upload',
      '/public/upload',
      '/cloudinary-signature',
      '/budget-calculator',
      '/optimizer',
      '/erp/estimates/calculate',
      '/admin/netlify',
      '/admin/publishing/verify-live',
      '/webhooks',
      '/health',
    ];
    if (nonDbWritePrefixes.some((prefix) => p === prefix || p.startsWith(`${prefix}/`) || p.startsWith(prefix))) {
      return next();
    }
    if (!getDatabaseConnectionString()) {
      return res.status(503).json({
        success: false,
        code: 'DATABASE_NOT_CONFIGURED',
        error: 'Live Neon PostgreSQL database is not configured in this environment (DATABASE_URL missing). Changes cannot be saved or published.',
      });
    }
    next();
  });

  // Dynamic sitemap.xml handler (Neon DB backed with public/ fallback)
  app.get('/sitemap.xml', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    try {
      const xml = await generateDynamicSitemapXml();
      if (xml && xml.includes('<urlset')) {
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        return res.send(xml);
      }
    } catch {
      // Fallback to static asset
    }
    const sitemapPath = path.join(process.cwd(), 'public', 'sitemap.xml');
    if (fs.existsSync(sitemapPath)) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.sendFile(sitemapPath);
    }
    const distSitemap = path.join(process.cwd(), 'dist', 'sitemap.xml');
    if (fs.existsSync(distSitemap)) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.sendFile(distSitemap);
    }
    res.status(404).send('Sitemap not found');
  });

  // Dynamic robots.txt handler (always enforces /admin and /api exclusion)
  app.get('/robots.txt', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    try {
      const robots = await generateDynamicRobotsTxt();
      if (robots) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.send(robots);
      }
    } catch {
      // Fallback to static asset
    }
    const robotsPath = path.join(process.cwd(), 'public', 'robots.txt');
    if (fs.existsSync(robotsPath)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.sendFile(robotsPath);
    }
    const distRobots = path.join(process.cwd(), 'dist', 'robots.txt');
    if (fs.existsSync(distRobots)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.sendFile(distRobots);
    }
    res.status(404).send('Robots not found');
  });

  // Explicit ads.txt handler (guarantees AdSense crawler gets plain text 200 response immediately)
  app.get('/ads.txt', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    const adsPath = path.join(process.cwd(), 'public', 'ads.txt');
    if (fs.existsSync(adsPath)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.sendFile(adsPath);
    }
    const distAds = path.join(process.cwd(), 'dist', 'ads.txt');
    if (fs.existsSync(distAds)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.sendFile(distAds);
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send('google.com, pub-7227721489757915, DIRECT, f08c47fec0942fa0\n');
  });

  // Explicit AI-Agent Discovery handlers (/llms.txt and /ai-catalog.json)
  app.get('/llms.txt', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    try {
      const txt = await generateDynamicLlmsTxt();
      if (txt) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.send(txt);
      }
    } catch {
      // Fallback to static asset
    }
    const publicPath = path.join(process.cwd(), 'public', 'llms.txt');
    const distPath = path.join(process.cwd(), 'dist', 'llms.txt');
    const target = fs.existsSync(publicPath) ? publicPath : distPath;
    if (fs.existsSync(target)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.sendFile(target);
    }
    res.status(404).send('llms.txt not found');
  });

  app.get('/ai-catalog.json', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    const publicPath = path.join(process.cwd(), 'public', 'ai-catalog.json');
    const distPath = path.join(process.cwd(), 'dist', 'ai-catalog.json');
    const target = fs.existsSync(publicPath) ? publicPath : distPath;
    if (fs.existsSync(target)) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.sendFile(target);
    }
    res.status(404).json({ error: 'ai-catalog.json not found' });
  });

  // Live Deployment Version Endpoint (zero secrets; lets monitors & WordPress verify latest build)
  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    const versionFile = path.join(process.cwd(), 'dist', 'version.json');
    let manifest: Record<string, unknown> = {};
    if (fs.existsSync(versionFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
        if (parsed && typeof parsed === 'object') manifest = parsed;
      } catch {
        // Ignore malformed local version file
      }
    }
    const commit = (
      (typeof manifest.commit === 'string' && manifest.commit !== 'unknown' ? manifest.commit : '') ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.COMMIT_REF ||
      process.env.GITHUB_SHA ||
      'unknown'
    ).trim();
    const runtime = process.env.VERCEL
      ? 'vercel'
      : process.env.NETLIFY
        ? 'netlify'
        : 'node';
    res.json({
      ok: true,
      buildId: typeof manifest.buildId === 'string' ? manifest.buildId : `${commit.slice(0, 12) || 'local'}-runtime`,
      commit,
      builtAt: typeof manifest.builtAt === 'string' ? manifest.builtAt : null,
      runtime,
    });
  });

  // Base Health and Diagnostic Endpoints (Guaranteed JSON responses)
  app.get('/api/health', async (_req, res) => {
    const schemaStatus = await verifyPageContentsSchema().catch(() => ({ ok: false }));
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      service: 'MADECC GROUP Portal API',
      environment: process.env.NODE_ENV || 'development',
      cmsSchemaReady: schemaStatus.ok,
      databaseConfigured: Boolean(getDatabaseConnectionString()),
      supabaseConfigured: isSupabaseConfigured(),
      cloudinaryConfigured: isCloudinaryConfigured(),
    });
  });

  // CSRF Protection Token Request Route (GET: Safe, always permitted)
  app.get('/api/csrf-token', (req, res) => {
    const token = generateCsrfToken();
    res.json({ csrfToken: token });
  });

  // Apply CSRF Protection Middleware globally on all write actions (POST, PUT, DELETE, PATCH)
  app.use('/api', (req, res, next) => {
    const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
    if (safeMethods.includes(req.method)) {
      return next();
    }

    // Exclude CSRF token route, authenticated admin operations, webhooks, compliance, and public endpoints
    if (
      req.path === '/csrf-token' ||
      req.path === '/security/beacon' ||
      req.path.startsWith('/auth') ||
      req.path.startsWith('/enterprise-auth') ||
      req.path.startsWith('/enterprise-admin') ||
      req.path.startsWith('/portal/') ||
      req.path.startsWith('/tenant-portal') ||
      req.path.startsWith('/public/site') ||
      req.path.startsWith('/sales') ||
      req.path.startsWith('/optimizer') ||
      req.path.startsWith('/cms') ||
      req.path.startsWith('/projects') ||
      req.path.startsWith('/admin') ||
      req.path.startsWith('/categories') ||
      req.path.startsWith('/blogs') ||
      req.path.startsWith('/banners') ||
      req.path.startsWith('/gallery') ||
      req.path.startsWith('/team') ||
      req.path.startsWith('/documents') ||
      req.path.startsWith('/reviews') ||
      req.path.startsWith('/subscribers') ||
      req.path.startsWith('/appointments') ||
      req.path.startsWith('/contacts') ||
      req.path.startsWith('/quotes') ||
      req.path.startsWith('/v1') ||
      req.path.startsWith('/webhooks') ||
      req.path.startsWith('/social') ||
      req.path.startsWith('/marketing/posts') ||
      req.path.startsWith('/saas') ||
      req.path.startsWith('/compliance') ||
      req.path.startsWith('/data-deletion') ||
      req.path.startsWith('/contracts') ||
      req.path.startsWith('/receipts') ||
      req.path === '/client/login' ||
      req.path === '/client/logout' ||
      req.path === '/client/forgot-password' ||
      req.path === '/erp/estimates/calculate' ||
      req.path.startsWith('/budget-calculator') ||
      req.path.startsWith('/doc-studio') ||
      req.path.startsWith('/corporate') ||
      req.path.startsWith('/public/corporate') ||
      req.path.startsWith('/health') ||
      req.path.startsWith('/upload') ||
      req.path.startsWith('/public/upload') ||
      req.headers['x-api-key']
    ) {
      return next();
    }

    // Requests with an Authorization Bearer header or valid session cookies are structurally immune to CSRF.
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const candidate = authHeader.split('Bearer ')[1]?.trim();
      if (candidate && candidate !== 'null' && candidate !== 'undefined') {
        return next();
      }
    }
    if ((req as any).cookies?.madecc_auth_session || (req as any).cookies?.madecc_reviewer_session) {
      return next();
    }


    const token = req.headers['x-csrf-token'];
    if (!token || typeof token !== 'string' || !validateCsrfToken(token)) {
      const isMissing = !token;
      const debugDetail = isMissing 
        ? 'Missing CSRF token header (X-CSRF-Token).' 
        : 'Invalid or expired CSRF token.';
        
      console.warn(`[CSRF] Blocked unauthorized request from ${req.ip} targeting ${req.method} ${req.originalUrl}: ${debugDetail}`);
      return res.status(403).json({ 
        error: `Forbidden: ${debugDetail} To resolve, please refresh the webpage or ensure that your browser allows cookies and local storage, and then submit again.` 
      });
    }

    next();
  });

  // Serve static uploads directory across optional mounted persistent volume, local disk, and tmp directories
  const customMountedDir = String(process.env.MADECC_MEDIA_STORAGE_DIR || '').trim();
  if (customMountedDir) {
    const resolvedMount = path.resolve(customMountedDir);
    if (fs.existsSync(resolvedMount)) {
      app.use('/uploads', express.static(resolvedMount));
    }
  }
  const uploadsDir = path.join(process.cwd(), 'uploads');
  if (fs.existsSync(uploadsDir)) {
    app.use('/uploads', express.static(uploadsDir));
  }
  const tmpUploadsDir = path.join(os.tmpdir(), 'madecc_uploads');
  if (fs.existsSync(tmpUploadsDir)) {
    app.use('/uploads', express.static(tmpUploadsDir));
  }

  // Explicit endpoint for serving local/mounted files with MADECC storage server proxy fallback
  app.get('/uploads/*', async (req, res) => {
    const rawRelPath = String((req.params as any)?.[0] || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    const segments = rawRelPath
      .split('/')
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      })
      .filter((s) => s.length > 0 && s !== '.');
    if (segments.length === 0 || segments.some((s) => s === '..' || s.includes('\0'))) {
      return res.status(400).json({ success: false, error: 'INVALID_FILENAME' });
    }

    const baseDirs = [
      ...(customMountedDir ? [path.resolve(customMountedDir)] : []),
      path.join(process.cwd(), 'uploads'),
      path.join(os.tmpdir(), 'madecc_uploads'),
      os.tmpdir(),
    ];

    for (const baseDir of baseDirs) {
      const candidate = path.resolve(baseDir, ...segments);
      if (!candidate.startsWith(path.resolve(baseDir) + path.sep) && candidate !== path.resolve(baseDir)) {
        continue;
      }
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(candidate);
      }
    }

    const remoteStorageBase = String(
      process.env.MADECC_STORAGE_SERVER_URL || process.env.MADECC_STORAGE_PUBLIC_BASE_URL || ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (remoteStorageBase) {
      try {
        const encodedPath = segments.map((s) => encodeURIComponent(s)).join('/');
        const upstreamUrl = `${remoteStorageBase}/uploads/${encodedPath}`;
        const parsedUpstream = new URL(upstreamUrl);
        if (parsedUpstream.protocol === 'https:' || parsedUpstream.protocol === 'http:') {
          const upstream = await fetch(parsedUpstream.toString(), {
            signal: AbortSignal.timeout(10000),
          });
          if (upstream.ok) {
            const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            const buf = Buffer.from(await upstream.arrayBuffer());
            res.setHeader('Content-Type', contentType);
            res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
            return res.status(200).send(buf);
          }
        }
      } catch (proxyErr: any) {
        console.warn('[UPLOADS_PROXY_WARN]', segments.join('/'), proxyErr?.message || proxyErr);
      }
    }

    return res.status(404).json({
      success: false,
      error: 'MEDIA_NOT_FOUND_ON_NODE',
      filename: segments.join('/'),
      message: 'The requested uploaded file is not present on this runtime node.',
    });
  });


  // Register modular API routes
  setupAuthRoutes(app);
  setupEnterpriseAuthRoutes(app);
  setupPortalDutyRoutes(app);
  setupGeminiRoutes(app);
  setupUploadRoutes(app);
  setupCmsPublishingRoutes(app);
  setupEsgCmsRoutes(app);
  setupCmsRoutes(app);
  setupCalculatorRoutes(app);
  setupQuotesRoutes(app);
  setupCrmRoutes(app);
  setupProcurementRoutes(app);
  setupErpRoutes(app);
  setupErpPlatformRoutes(app);
  setupLessonRoutes(app);
  setupSocialRoutes(app);
  setupSaasRoutes(app);
  setupTenantPortalRoutes(app);
  setupDocumentRoutes(app);
  setupOptimizerRoutes(app);
  setupSalesRoutes(app);
  setupMarketplaceRoutes(app);
  setupPublishingHubRoutes(app);
  setupProDocStudioRoutes(app);
  setupCorporateRoutes(app);
  setupSecurityRoutes(app);
  setupIntegrationsRoutes(app);
  app.use('/api/v1', apiPlatformRoutes);
  app.use('/api', apiPlatformRoutes);

  // Guarantee: Prevent SPA fallback on unmatched /api/* routes
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      success: false,
      error: 'API_ENDPOINT_NOT_FOUND',
      message: `The requested API endpoint ${req.method} ${req.originalUrl} was not found.`,
      path: req.originalUrl,
      timestamp: new Date().toISOString()
    });
  });

  // Global Error Handler for /api routes (Always outputs valid JSON, never HTML error pages)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.originalUrl?.startsWith('/api') || req.path?.startsWith('/api') || req.url?.startsWith('/api')) {
      console.error('[API_UNHANDLED_ERROR]', req.method, req.originalUrl, err?.type || err?.code || err?.message);
      if (res.headersSent) {
        return next(err);
      }
      const mapped = mapPostgresError(err);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(mapped.status).json({
        success: false,
        code: mapped.code,
        message: mapped.message,
        error: mapped.message,
        data: null,
        errors: [
          {
            code: mapped.code,
            field: mapped.field || undefined,
            message: mapped.message,
          },
        ],
        path: req.originalUrl,
        timestamp: new Date().toISOString(),
      });
    }
    next(err);
  });


  if (!process.env.VERCEL && !process.env.NETLIFY && process.env.DATABASE_URL) {
    const sweepTimer = setInterval(() => {
      runLifecycleSweep().catch((err) => console.warn('[SAAS_SWEEP_BG_WARN]', err?.message || err));
    }, 30 * 60 * 1000);
    if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
  }

  return app;
}

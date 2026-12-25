import type express from 'express';
import { getOrInitPool, db } from '../../db/index.ts';
import {
  blogPosts,
  projects,
  services,
  heroBanners,
  galleryItems,
  legalDocuments,
  salesProducts,
  publicationHistory,
} from '../../db/schema.ts';
import { eq, desc } from 'drizzle-orm';
import { requireStaffOrAdmin, requirePrimaryAdmin, type AuthRequest } from '../../middleware/auth.ts';
import {
  ensurePublishingTables,
  listPublishingOperations,
  recordPublishingOperation,
} from '../../db/ensurePublishingTables.ts';
import {
  getNetlifyConfigStatus,
  triggerNetlifyBuild,
  deployStaticBundleToNetlify,
  syncNetlifyDeployStatus,
  listLiveNetlifyDeploys,
  listStoredDeployments,
  rollbackNetlifyDeploy,
  verifyLiveWebsitePath,
} from '../netlifyDeployService.ts';
import {
  hasActiveDatabase,
  parsePositiveRouteId,
  sendPublishError,
  sendPublishSuccess,
  withSchemaSelfHeal,
} from '../publishingContract.ts';
import { ensureCmsTables } from '../../db/ensureCmsTables.ts';
import { ensureWebsiteDevelopmentServices } from '../../db/ensureWebServices.ts';
import { ensureSalesTables } from '../../db/ensureSalesTables.ts';
import {
  getAllManagedPages,
  publishPage,
  transitionPageWorkflow,
} from '../services/pageContentService.ts';
import { logAudit } from '../../lib/audit.ts';

async function withPublishingHubSelfHeal<T>(operation: () => T): Promise<Awaited<T>> {
  return withSchemaSelfHeal(operation, async (force) => {
    await Promise.all([
      ensurePublishingTables(force),
      ensureCmsTables(force),
      ensureWebsiteDevelopmentServices(force),
      ensureSalesTables(force),
    ]);
  });
}

/**
 * Dependency map describing how each publishing module updates the live website.
 */
const PUBLISHING_DEPENDENCY_MAP = [
  {
    module: 'CMS Pages & Heroes',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL (page_contents)',
    endpoints: ['PUT /api/cms/pages/:slug/draft', 'POST /api/cms/pages/:slug/publish', 'POST /api/cms/pages/:slug/workflow'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Immediate via Cache-Control: no-cache on GET /api/cms/pages/:slug',
  },
  {
    module: 'Blog & News Posts',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL (blog_posts)',
    endpoints: ['POST /api/blogs', 'PUT /api/blogs/:id', 'DELETE /api/blogs/:id'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Immediate via no-cache API headers (drafts filtered from public)',
  },
  {
    module: 'Projects & Portfolio',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL (projects, project_progress)',
    endpoints: ['POST /api/projects', 'PUT /api/projects/:id', 'DELETE /api/projects/:id'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Immediate via no-cache API headers',
  },
  {
    module: 'Services Directory',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL (services)',
    endpoints: ['POST /api/services', 'PUT /api/services/:id', 'DELETE /api/services/:id'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Immediate via no-cache API headers',
  },
  {
    module: 'Hero Banners, Gallery & Media',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL + Cloudinary / Supabase Storage',
    endpoints: ['POST /api/banners', 'POST /api/gallery', 'POST /api/cms/media'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Immediate via CDN asset URL + no-cache metadata API',
  },
  {
    module: 'Legal, SEO, Sitemap & Site Settings',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL (legal_documents, site_settings, site_routes_config)',
    endpoints: ['POST /api/cms/legal/:slug/publish', 'PUT /api/site-settings', 'POST /api/cms/sitemap/refresh'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Dynamic XML/TXT regenerated on demand; JSON settings no-cache',
  },
  {
    module: 'Digital Bookshop Marketplace',
    category: 'A. Database-Driven Content',
    storage: 'Neon PostgreSQL (sales_products, marketplace_*) + Supabase Storage',
    endpoints: ['POST /api/admin/sales/products', 'PUT /api/admin/sales/products/:id', 'POST /api/admin/marketplace/*'],
    requiresNetlifyRebuild: false,
    cacheBehavior: 'Immediate (only status=PUBLISHED shown publicly; private files signed)',
  },
  {
    module: 'Visual Site Builder Export',
    category: 'C. Static Bundle / External Push',
    storage: 'Neon PostgreSQL (external_builder_sites) → Netlify File-Digest Deploy or External CMS',
    endpoints: ['POST /api/admin/integrations/builder-sites/:id/publish', 'POST /api/admin/netlify/deploy-static'],
    requiresNetlifyRebuild: true,
    cacheBehavior: 'Creates real Netlify deploy preview or pushes to verified external bridge',
  },
  {
    module: 'Frontend React & Express Code',
    category: 'D. Application Source Deployment',
    storage: 'Git Repository → Netlify Build (npx vite build + Functions v2)',
    endpoints: ['POST /api/admin/netlify/deploy', 'POST /api/admin/netlify/rollback'],
    requiresNetlifyRebuild: true,
    cacheBehavior: 'Requires pushing source changes to connected Git repo or triggering Netlify rebuild',
  },
];

export function setupPublishingHubRoutes(app: express.Express) {
  // 1. Unified Publishing Hub Overview (real live DB metrics + Netlify config readiness)
  app.get('/api/admin/publishing/overview', requireStaffOrAdmin, async (_req: AuthRequest, res) => {
    try {
      const netlifyConfig = getNetlifyConfigStatus();
      const dbConnected = hasActiveDatabase();

      const counts = {
        pagesPublished: 0,
        pagesDraft: 0,
        pagesScheduled: 0,
        blogsPublished: 0,
        blogsDraft: 0,
        projectsPublished: 0,
        projectsDraft: 0,
        servicesPublished: 0,
        servicesDraft: 0,
        bannersActive: 0,
        galleryTotal: 0,
        legalPublished: 0,
        productsPublished: 0,
        productsDraft: 0,
        productsScheduled: 0,
      };

      const { legacyHistory, queryWarnings, operations, storedDeploys } = await withPublishingHubSelfHeal(async () => {
        let hist: any[] = [];
        const warnings: string[] = [];
        if (dbConnected) {
          const track = async <T>(label: string, p: Promise<T>, fallback: T): Promise<T> => {
            try {
              return await p;
            } catch (e: any) {
              warnings.push(`${label}: ${e?.code || e?.message || 'query failed'}`);
              return fallback;
            }
          };

          const [
            pagesRows,
            blogRows,
            projRows,
            srvRows,
            bannerRows,
            galRows,
            legalRows,
            prodRows,
            histRows,
          ] = await Promise.all([
            getAllManagedPages(),
            track('blog_posts', db.select({ status: blogPosts.status }).from(blogPosts), []),
            track('projects', db.select({ publishStatus: projects.publishStatus }).from(projects), []),
            track('services', db.select({ status: services.status }).from(services), []),
            track('hero_banners', db.select({ active: heroBanners.active }).from(heroBanners), []),
            track('gallery_items', db.select({ id: galleryItems.id }).from(galleryItems), []),
            track('legal_documents', db.select({ status: legalDocuments.status }).from(legalDocuments), []),
            track('sales_products', db.select({ status: salesProducts.status }).from(salesProducts), []),
            track('publication_history', db.select().from(publicationHistory).orderBy(desc(publicationHistory.createdAt)).limit(25), []),
          ]);

          counts.pagesPublished = pagesRows.filter((r: any) => r.status === 'PUBLISHED').length;
          counts.pagesDraft = pagesRows.filter((r: any) => ['DRAFT', 'PENDING_REVIEW', 'APPROVED'].includes(r.status)).length;
          counts.pagesScheduled = pagesRows.filter((r: any) => r.status === 'SCHEDULED').length;
          counts.blogsPublished = blogRows.filter((r: any) => !r.status || r.status === 'PUBLISHED').length;
          counts.blogsDraft = blogRows.filter((r: any) => r.status && r.status !== 'PUBLISHED').length;
          counts.projectsPublished = projRows.filter((r: any) => !r.publishStatus || r.publishStatus === 'PUBLISHED').length;
          counts.projectsDraft = projRows.filter((r: any) => r.publishStatus && r.publishStatus !== 'PUBLISHED').length;
          counts.servicesPublished = srvRows.filter((r: any) => r.status === 'PUBLISHED').length;
          counts.servicesDraft = srvRows.filter((r: any) => r.status !== 'PUBLISHED').length;
          counts.bannersActive = bannerRows.filter((r: any) => r.active !== false).length;
          counts.galleryTotal = galRows.length;
          counts.legalPublished = legalRows.filter((r: any) => r.status === 'PUBLISHED').length;
          counts.productsPublished = prodRows.filter((r: any) => r.status === 'PUBLISHED').length;
          counts.productsDraft = prodRows.filter((r: any) => ['DRAFT', 'IN_REVIEW'].includes(r.status)).length;
          counts.productsScheduled = prodRows.filter((r: any) => r.status === 'SCHEDULED').length;
          hist = histRows;
        }

        const [ops, deploys] = await Promise.all([
          listPublishingOperations({ limit: 50 }),
          listStoredDeployments(15),
        ]);
        return { legacyHistory: hist, queryWarnings: warnings, operations: ops, storedDeploys: deploys };
      });

      const queueSummary = {
        pending: operations.filter((o) => ['PENDING_PUBLICATION', 'DEPLOYMENT_PENDING', 'PUBLISHING'].includes(o.status)).length,
        scheduled: counts.pagesScheduled + counts.productsScheduled,
        failed: operations.filter((o) => o.status === 'DEPLOYMENT_FAILED' || Boolean(o.errorMessage)).length,
        publishedToDb: operations.filter((o) => o.status === 'PUBLISHED_TO_DATABASE').length,
      };

      return sendPublishSuccess(res, {
        dbConnected,
        netlifyConfig,
        counts,
        queueSummary,
        warnings: queryWarnings,
        dependencyMap: PUBLISHING_DEPENDENCY_MAP,
        recentOperations: operations.slice(0, 20),
        legacyPublicationHistory: legacyHistory,
        recentDeployments: storedDeploys,
      });
    } catch (err: any) {
      return sendPublishError(res, err, err?.status, err?.code);
    }
  });

  // 2. Unified Content Publication Operations & Queue
  app.get('/api/admin/publishing/operations', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const moduleType = typeof req.query.moduleType === 'string' ? req.query.moduleType : 'ALL';
      const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const limit = Number(req.query.limit) || 80;

      const operations = await withPublishingHubSelfHeal(() =>
        listPublishingOperations({ moduleType, status, search, limit })
      );
      return sendPublishSuccess(res, { operations, total: operations.length });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 3. Cross-module queue: drafts, scheduled & unpublished entities ready to publish/unpublish
  app.get('/api/admin/publishing/queue', requireStaffOrAdmin, async (_req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishSuccess(res, {
          dbConnected: false,
          items: [],
          failedOperations: await listPublishingOperations({ status: 'DEPLOYMENT_FAILED', limit: 30 }),
        });
      }

      const [pagesRows, blogRows, projRows, srvRows, prodRows, failedOps] = await withPublishingHubSelfHeal(() =>
        Promise.all([
          getAllManagedPages(),
          db.select().from(blogPosts).catch(() => []),
          db.select().from(projects).catch(() => []),
          db.select().from(services).catch(() => []),
          db.select().from(salesProducts).catch(() => []),
          listPublishingOperations({ status: 'DEPLOYMENT_FAILED', limit: 30 }),
        ])
      );

      const items: any[] = [];
      for (const p of pagesRows) {
        if (p.status !== 'PUBLISHED') {
          items.push({
            moduleType: 'page',
            id: String(p.id),
            slug: p.slug,
            title: p.title,
            status: p.status,
            scheduledFor: p.scheduledPublishAt || null,
            updatedAt: p.updatedAt || null,
            lastError: p.lastPublishError || null,
          });
        }
      }
      for (const b of blogRows) {
        if (b.status && b.status !== 'PUBLISHED') {
          items.push({
            moduleType: 'blog',
            id: String(b.id),
            slug: String(b.id),
            title: b.title,
            status: b.status,
            scheduledFor: null,
            updatedAt: b.publishedAt || null,
          });
        }
      }
      for (const pr of projRows) {
        if (pr.publishStatus && pr.publishStatus !== 'PUBLISHED') {
          items.push({
            moduleType: 'project',
            id: String(pr.id),
            slug: String(pr.id),
            title: pr.title,
            status: pr.publishStatus,
            scheduledFor: null,
            updatedAt: pr.createdAt || null,
          });
        }
      }
      for (const s of srvRows) {
        if (s.status && s.status !== 'PUBLISHED') {
          items.push({
            moduleType: 'service',
            id: String(s.id),
            slug: s.slug || String(s.id),
            title: s.name,
            status: s.status,
            scheduledFor: null,
            updatedAt: s.updatedAt || null,
          });
        }
      }
      for (const prod of prodRows) {
        if (prod.status !== 'PUBLISHED') {
          items.push({
            moduleType: 'product',
            id: String(prod.id),
            slug: prod.slug,
            title: prod.title,
            status: prod.status,
            scheduledFor: (prod as any).scheduledPublishAt || null,
            updatedAt: prod.updatedAt || null,
          });
        }
      }

      return sendPublishSuccess(res, {
        dbConnected: true,
        items,
        failedOperations: failedOps,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 4. Unified cross-module Quick Action (publish / unpublish / archive)
  app.post('/api/admin/publishing/quick-action', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(
          res,
          'DATABASE_URL is not configured in this environment. Connect Neon PostgreSQL to publish content.',
          503,
          'DATABASE_NOT_CONFIGURED'
        );
      }

      const { moduleType, id, slug, action } = req.body || {};
      const cleanAction = String(action || '').toUpperCase();
      if (!['PUBLISH', 'UNPUBLISH', 'ARCHIVE'].includes(cleanAction)) {
        return sendPublishError(res, 'Action must be PUBLISH, UNPUBLISH, or ARCHIVE.', 400, 'INVALID_ACTION');
      }

      const targetStatus =
        cleanAction === 'PUBLISH' ? 'PUBLISHED' : cleanAction === 'UNPUBLISH' ? 'DRAFT' : 'ARCHIVED';
      const actor = req.dbUser?.email || 'Admin';
      const now = new Date();
      let entityTitle = String(slug || id || 'Record');

      const outcome = await withPublishingHubSelfHeal(async () => {
        let resolvedTitle = String(slug || id || 'Record');

        if (moduleType === 'page') {
          const pageSlug = String(slug || '').trim();
          if (!pageSlug) return { errorStatus: 400, errorMsg: 'Page slug is required.' };
          if (cleanAction === 'PUBLISH') {
            const result = await publishPage(pageSlug, {}, actor, req.dbUser?.email);
            resolvedTitle = result.page.title;
          } else {
            const wfAction = cleanAction === 'ARCHIVE' ? 'archive' : 'unpublish';
            const result = await transitionPageWorkflow(pageSlug, wfAction, {}, actor, req.dbUser?.email);
            resolvedTitle = result.page.title;
          }
        } else if (moduleType === 'blog') {
          const numId = parsePositiveRouteId(id);
          if (!numId) return { errorStatus: 400, errorMsg: 'Valid blog ID is required.' };
          const updated = await db
            .update(blogPosts)
            .set({ status: targetStatus })
            .where(eq(blogPosts.id, numId))
            .returning();
          if (updated.length === 0) return { errorStatus: 404, errorMsg: 'Blog post not found.' };
          resolvedTitle = updated[0].title;
        } else if (moduleType === 'project') {
          const numId = parsePositiveRouteId(id);
          if (!numId) return { errorStatus: 400, errorMsg: 'Valid project ID is required.' };
          const updated = await db
            .update(projects)
            .set({ publishStatus: targetStatus })
            .where(eq(projects.id, numId))
            .returning();
          if (updated.length === 0) return { errorStatus: 404, errorMsg: 'Project not found.' };
          resolvedTitle = updated[0].title;
        } else if (moduleType === 'service') {
          const numId = parsePositiveRouteId(id);
          if (!numId) return { errorStatus: 400, errorMsg: 'Valid service ID is required.' };
          const updated = await db
            .update(services)
            .set({ status: targetStatus, updatedAt: now })
            .where(eq(services.id, numId))
            .returning();
          if (updated.length === 0) return { errorStatus: 404, errorMsg: 'Service not found.' };
          resolvedTitle = updated[0].name;
        } else if (moduleType === 'product') {
          const numId = parsePositiveRouteId(id);
          if (!numId) return { errorStatus: 400, errorMsg: 'Valid product ID is required.' };
          const activePool = getOrInitPool()!;
          const updated = await activePool.query(
            `UPDATE sales_products
             SET status = $1,
                 published_at = CASE WHEN $1 = 'PUBLISHED' THEN COALESCE(published_at, now()) ELSE published_at END,
                 published_by = CASE WHEN $1 = 'PUBLISHED' THEN $2 ELSE published_by END,
                 updated_at = now()
             WHERE id = $3
             RETURNING id, title, slug, status`,
            [targetStatus, actor, numId]
          );
          if (updated.rows.length === 0) return { errorStatus: 404, errorMsg: 'Product not found.' };
          resolvedTitle = updated.rows[0].title;
        } else {
          return { errorStatus: 400, errorMsg: `Unsupported moduleType "${moduleType}".` };
        }

        const opStatus =
          cleanAction === 'PUBLISH'
            ? 'PUBLISHED_TO_DATABASE'
            : cleanAction === 'ARCHIVE'
              ? 'ARCHIVED'
              : 'DRAFT';

        const op = await recordPublishingOperation({
          moduleType,
          entityId: id ? String(id) : null,
          entitySlug: slug ? String(slug) : null,
          entityTitle: resolvedTitle,
          action: cleanAction,
          status: opStatus,
          requiresDeploy: false,
          performedBy: actor,
        }).catch(() => null);

        return { errorStatus: null, resolvedTitle, opStatus, op };
      });

      if (outcome.errorStatus) {
        return sendPublishError(res, outcome.errorMsg, outcome.errorStatus);
      }

      entityTitle = outcome.resolvedTitle;

      await logAudit(req.dbUser?.uid || 'admin', actor, `PUBLISHING_${cleanAction}`, `${moduleType}: ${entityTitle}`).catch(() => {});

      return sendPublishSuccess(res, {
        status: outcome.opStatus,
        message:
          cleanAction === 'PUBLISH'
            ? `"${entityTitle}" published to Neon PostgreSQL database.`
            : `"${entityTitle}" status changed to ${targetStatus}.`,
        operation: outcome.op,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 5. Retry a failed publishing operation
  app.post('/api/admin/publishing/operations/:id/retry', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const opId = parsePositiveRouteId(req.params.id);
      if (!opId) return sendPublishError(res, 'Invalid operation ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) {
        return sendPublishError(res, 'Database unavailable — cannot retry stored operation.', 503);
      }
      const found = await withPublishingHubSelfHeal(() =>
        activePool.query('SELECT * FROM publishing_operations WHERE id = $1 LIMIT 1', [opId])
      );
      if (found.rows.length === 0) {
        return sendPublishError(res, 'Publishing operation not found.', 404);
      }
      const row = found.rows[0];

      if (row.module_type === 'netlify_deploy') {
        const result = await triggerNetlifyBuild({
          title: `Retry: ${row.entity_title}`,
          triggeredBy: req.dbUser?.email || 'Admin',
          idempotencyKey: `retry-op-${opId}-${Date.now()}`,
        });
        await withPublishingHubSelfHeal(() =>
          activePool.query(
            `UPDATE publishing_operations SET retry_count = retry_count + 1, updated_at = now(), status = $1, error_message = $2 WHERE id = $3`,
            [result.ok ? 'DEPLOYMENT_PENDING' : 'DEPLOYMENT_FAILED', result.ok ? null : result.message, opId]
          )
        );
        if (!result.ok) {
          return sendPublishError(res, result.message, result.status, result.code);
        }
        return sendPublishSuccess(res, { message: result.message, deployment: result.deployment }, 202);
      }

      await withPublishingHubSelfHeal(() =>
        activePool.query(
          `UPDATE publishing_operations SET retry_count = retry_count + 1, status = 'PENDING_PUBLICATION', error_message = NULL, updated_at = now() WHERE id = $1`,
          [opId]
        )
      );
      return sendPublishSuccess(res, {
        message: 'Operation marked for retry. Use quick-action Publish to re-run database publication.',
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 6. Netlify Config & Deployment History (Staff/Admin read; tokens NEVER exposed!)
  app.get('/api/admin/netlify/status', requireStaffOrAdmin, async (_req: AuthRequest, res) => {
    try {
      const config = getNetlifyConfigStatus();
      const storedDeployments = await withPublishingHubSelfHeal(() => listStoredDeployments(25));
      const live = config.canUseApi ? await listLiveNetlifyDeploys(15) : { configured: false, ok: false, deploys: [] };
      return sendPublishSuccess(res, {
        config,
        storedDeployments,
        liveDeploys: live.deploys,
        liveApiOk: live.ok,
        liveApiError: live.error || null,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 7. Trigger Genuine Netlify Build (Primary Admin only!)
  app.post('/api/admin/netlify/deploy', requirePrimaryAdmin, async (req: AuthRequest, res) => {
    try {
      const { title, clearCache, idempotencyKey, preferBuildHook } = req.body || {};
      const result = await triggerNetlifyBuild({
        title: typeof title === 'string' ? title : undefined,
        clearCache: Boolean(clearCache),
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
        preferBuildHook: Boolean(preferBuildHook),
        triggeredBy: req.dbUser?.email || 'Primary Admin',
      });

      await logAudit(
        req.dbUser?.uid || 'admin',
        req.dbUser?.email || 'Primary Admin',
        'NETLIFY_DEPLOY_TRIGGER',
        `${result.code}: ${result.message}`
      ).catch(() => {});

      if (!result.ok) {
        return res.status(result.status).json({
          success: false,
          code: result.code,
          error: result.message,
          message: result.message,
          configured: result.config.configured,
          config: result.config,
          deployment: result.deployment || null,
          timestamp: new Date().toISOString(),
        });
      }

      return sendPublishSuccess(
        res,
        {
          code: result.code,
          message: result.message,
          deduplicated: Boolean(result.deduplicated),
          deployment: result.deployment,
          config: result.config,
        },
        result.status
      );
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 8. Visual Builder Static Bundle Deploy to Netlify (Primary Admin only!)
  app.post('/api/admin/netlify/deploy-static', requirePrimaryAdmin, async (req: AuthRequest, res) => {
    try {
      const { files, title, draft, idempotencyKey } = req.body || {};
      if (!files || typeof files !== 'object' || Array.isArray(files)) {
        return sendPublishError(res, 'files map ({ "/index.html": "..." }) is required.', 400, 'INVALID_FILES_MAP');
      }
      const result = await deployStaticBundleToNetlify({
        files,
        title: typeof title === 'string' && title.trim() ? title.trim() : 'MADECC Visual Builder Export',
        draft: draft !== false,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
        triggeredBy: req.dbUser?.email || 'Primary Admin',
      });

      if (!result.ok) {
        return sendPublishError(res, result.message, result.status, result.code);
      }
      return sendPublishSuccess(res, {
        code: result.code,
        message: result.message,
        deployment: result.deployment,
      }, result.status);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 9. Poll Live Netlify Deploy Status
  app.get('/api/admin/netlify/deploys/:deployId', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const deployId = String(req.params.deployId || '').trim();
      if (!/^[a-zA-Z0-9_-]{6,64}$/.test(deployId)) {
        return sendPublishError(res, 'Invalid Netlify deploy ID format.', 400);
      }
      const result = await syncNetlifyDeployStatus(deployId);
      if (!result.ok) {
        return sendPublishError(res, result.message, result.status, result.code);
      }
      return sendPublishSuccess(res, {
        code: result.code,
        message: result.message,
        deploy: result.deploy,
        deployment: result.deployment || null,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 10. Genuine Netlify Production Rollback (Primary Admin only!)
  app.post('/api/admin/netlify/rollback', requirePrimaryAdmin, async (req: AuthRequest, res) => {
    try {
      const deployId = String(req.body?.deployId || '').trim();
      if (!/^[a-zA-Z0-9_-]{6,64}$/.test(deployId)) {
        return sendPublishError(res, 'Valid target deployId is required for rollback.', 400);
      }
      const result = await rollbackNetlifyDeploy(deployId, req.dbUser?.email || 'Primary Admin');
      if (!result.ok) {
        return sendPublishError(res, result.message, result.status, result.code);
      }
      return sendPublishSuccess(res, {
        code: result.code,
        message: result.message,
        deployment: result.deployment,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // 11. Live Website HTTP Verification (SSRF-restricted to configured live site origin)
  app.post('/api/admin/publishing/verify-live', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const rawPaths: unknown = req.body?.paths;
      const paths =
        Array.isArray(rawPaths) && rawPaths.length > 0
          ? rawPaths.slice(0, 8).map((p) => String(p || '/'))
          : ['/', '/api/health', '/api/sales/products', '/api/cms/pages/home', '/sitemap.xml'];

      const results = await Promise.all(paths.map((p) => verifyLiveWebsitePath(p)));
      const allHealthy = results.every((r) => r.ok);
      return sendPublishSuccess(res, {
        allHealthy,
        liveOrigin: getNetlifyConfigStatus().liveUrl,
        results,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });
}

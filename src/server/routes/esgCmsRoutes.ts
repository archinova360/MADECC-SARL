import express from 'express';
import { db, getOrInitPool } from '../../db/index.ts';
import {
  sustainabilityContent,
  sustainabilityInitiatives,
  socialImpactProjects,
  impactMetrics,
  sustainabilityRevisions,
  cmsActivityLogs,
} from '../../db/schema.ts';
import { eq, desc, asc, ne } from 'drizzle-orm';
import { requireStaffOrAdmin, type AuthRequest } from '../../middleware/auth.ts';
import { ensureSustainabilityTables } from '../../db/ensureSustainabilityTables.ts';
import { ensureCmsTables } from '../../db/ensureCmsTables.ts';
import { ensurePublishingTables, recordPublishingOperation } from '../../db/ensurePublishingTables.ts';
import { syncPageSeoPatch } from '../services/pageContentService.ts';
import {
  hasActiveDatabase,
  normalizeJsonField,
  parseOptionalTimestamp,
  parsePositiveRouteId,
  parseSafeInt,
  sendPublishError,
  sendPublishSuccess,
  withSchemaSelfHeal,
} from '../publishingContract.ts';

function withEsgSchemaSelfHeal<T>(operation: () => T): Promise<Awaited<T>> {
  return withSchemaSelfHeal(operation, async (force) => {
    await Promise.all([
      ensureSustainabilityTables(force),
      ensureCmsTables(force),
      ensurePublishingTables(force),
    ]);
  });
}

export interface EsgDocumentItem {
  title: string;
  fileUrl: string;
  docType: string;
  version?: string;
}

export interface EsgSectionVisibility {
  hero: boolean;
  metrics: boolean;
  vision: boolean;
  policies: boolean;
  documents: boolean;
  initiatives: boolean;
  socialProjects: boolean;
  cta: boolean;
}

export interface EsgSeoConfig {
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  canonicalUrl: string;
  ogImage: string;
  robots: string;
}

export interface EsgNormalizedPayload {
  title: string;
  eyebrow: string;
  heroSubtitle: string;
  heroImage: string | null;
  introduction: string;
  environmentalPolicy: string;
  safetyPolicy: string;
  localEconomicCommitment: string;
  documents: EsgDocumentItem[];
  ctaTitle: string;
  ctaSubtitle: string;
  ctaButtonLabel: string;
  ctaButtonTarget: string;
  sectionVisibility: EsgSectionVisibility;
  seoConfig: EsgSeoConfig;
}

const DEFAULT_VISIBILITY: EsgSectionVisibility = {
  hero: true,
  metrics: true,
  vision: true,
  policies: true,
  documents: true,
  initiatives: true,
  socialProjects: true,
  cta: true,
};

const DEFAULT_SEO: EsgSeoConfig = {
  metaTitle: 'Sustainability & Social Impact | MADECC GROUP',
  metaDescription:
    'Low-carbon construction, local economic empowerment, and ISO-aligned QHSE practices by MADECC GROUP across Cameroon and Central Africa.',
  keywords: 'sustainable construction Cameroon, ESG, QHSE safety, green building, local content, MADECC GROUP',
  canonicalUrl: '/sustainability',
  ogImage: '',
  robots: 'index, follow',
};

const VALID_ITEM_STATUSES = new Set([
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'UNPUBLISHED',
  'ARCHIVED',
]);

const VALID_CTA_TARGETS = new Set([
  'request-a-quote',
  'schedule-consultation',
  'contact',
  'projects',
  'services',
  'about',
  'tenders',
  'suppliers',
]);

function cleanText(val: unknown, fallback = '', maxLen = 8000): string {
  if (val === undefined || val === null) return fallback;
  return String(val).trim().slice(0, maxLen);
}

function sanitizeSafeUrl(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  if (trimmed === '#') return '#';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 2000);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 2000);
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeDocuments(raw: unknown): EsgDocumentItem[] {
  const arr = normalizeJsonField<any[]>(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const title = cleanText(item.title, '', 300);
      const fileUrl = sanitizeSafeUrl(item.fileUrl) || '#';
      const docType = cleanText(item.docType, 'PDF', 20).toUpperCase();
      const version = cleanText(item.version, '', 40);
      return {
        title,
        fileUrl,
        docType: docType || 'PDF',
        ...(version ? { version } : {}),
      };
    })
    .filter((d) => d.title.length > 0)
    .slice(0, 40);
}

function normalizeVisibility(raw: unknown, base?: Partial<EsgSectionVisibility>): EsgSectionVisibility {
  const obj = normalizeJsonField<Record<string, any>>(raw, {});
  const merged = { ...DEFAULT_VISIBILITY, ...(base || {}) };
  return {
    hero: typeof obj.hero === 'boolean' ? obj.hero : merged.hero,
    metrics: typeof obj.metrics === 'boolean' ? obj.metrics : merged.metrics,
    vision: typeof obj.vision === 'boolean' ? obj.vision : merged.vision,
    policies: typeof obj.policies === 'boolean' ? obj.policies : merged.policies,
    documents: typeof obj.documents === 'boolean' ? obj.documents : merged.documents,
    initiatives: typeof obj.initiatives === 'boolean' ? obj.initiatives : merged.initiatives,
    socialProjects: typeof obj.socialProjects === 'boolean' ? obj.socialProjects : merged.socialProjects,
    cta: typeof obj.cta === 'boolean' ? obj.cta : merged.cta,
  };
}

function normalizeSeo(raw: unknown, base?: Partial<EsgSeoConfig>): EsgSeoConfig {
  const obj = normalizeJsonField<Record<string, any>>(raw, {});
  const merged = { ...DEFAULT_SEO, ...(base || {}) };
  const robotsCandidate = cleanText(obj.robots, merged.robots, 60);
  const allowedRobots = new Set(['index, follow', 'noindex, follow', 'index, nofollow', 'noindex, nofollow']);
  return {
    metaTitle: cleanText(obj.metaTitle, merged.metaTitle, 180),
    metaDescription: cleanText(obj.metaDescription, merged.metaDescription, 400),
    keywords: cleanText(obj.keywords, merged.keywords, 500),
    canonicalUrl: sanitizeSafeUrl(obj.canonicalUrl) || merged.canonicalUrl || '/sustainability',
    ogImage: sanitizeSafeUrl(obj.ogImage) || (obj.ogImage === '' ? '' : merged.ogImage),
    robots: allowedRobots.has(robotsCandidate) ? robotsCandidate : 'index, follow',
  };
}

function rowToPayload(row: any): EsgNormalizedPayload {
  return {
    title: cleanText(row?.title, 'Sustainability & Social Impact', 240),
    eyebrow: cleanText(row?.eyebrow, 'ESG & Environmental Responsibility', 140),
    heroSubtitle: cleanText(row?.heroSubtitle ?? row?.hero_subtitle, 'Building responsibly. Creating lasting value.', 600),
    heroImage: sanitizeSafeUrl(row?.heroImage ?? row?.hero_image),
    introduction: cleanText(row?.introduction, '', 12000),
    environmentalPolicy: cleanText(row?.environmentalPolicy ?? row?.environmental_policy, '', 8000),
    safetyPolicy: cleanText(row?.safetyPolicy ?? row?.safety_policy, '', 8000),
    localEconomicCommitment: cleanText(row?.localEconomicCommitment ?? row?.local_economic_commitment, '', 8000),
    documents: normalizeDocuments(row?.documents),
    ctaTitle: cleanText(row?.ctaTitle ?? row?.cta_title, 'Partner with MADECC on Sustainable Construction', 240),
    ctaSubtitle: cleanText(
      row?.ctaSubtitle ?? row?.cta_subtitle,
      'Ready to plan your next residential, commercial, or civil project with eco-friendly engineering and guaranteed quality?',
      600
    ),
    ctaButtonLabel: cleanText(row?.ctaButtonLabel ?? row?.cta_button_label, 'Request a Quote', 80),
    ctaButtonTarget: VALID_CTA_TARGETS.has(String(row?.ctaButtonTarget ?? row?.cta_button_target ?? ''))
      ? String(row?.ctaButtonTarget ?? row?.cta_button_target)
      : 'request-a-quote',
    sectionVisibility: normalizeVisibility(row?.sectionVisibility ?? row?.section_visibility),
    seoConfig: normalizeSeo(row?.seoConfig ?? row?.seo_config),
  };
}

function normalizeIncomingPayload(input: any, fallbackRow: any): EsgNormalizedPayload {
  const base = rowToPayload(fallbackRow);
  if (!input || typeof input !== 'object') return base;
  const targetCandidate = cleanText(input.ctaButtonTarget, base.ctaButtonTarget, 60);
  return {
    title: input.title !== undefined ? cleanText(input.title, base.title, 240) : base.title,
    eyebrow: input.eyebrow !== undefined ? cleanText(input.eyebrow, base.eyebrow, 140) : base.eyebrow,
    heroSubtitle: input.heroSubtitle !== undefined ? cleanText(input.heroSubtitle, base.heroSubtitle, 600) : base.heroSubtitle,
    heroImage: input.heroImage !== undefined ? (input.heroImage === '' ? null : sanitizeSafeUrl(input.heroImage)) : base.heroImage,
    introduction: input.introduction !== undefined ? cleanText(input.introduction, '', 12000) : base.introduction,
    environmentalPolicy: input.environmentalPolicy !== undefined ? cleanText(input.environmentalPolicy, '', 8000) : base.environmentalPolicy,
    safetyPolicy: input.safetyPolicy !== undefined ? cleanText(input.safetyPolicy, '', 8000) : base.safetyPolicy,
    localEconomicCommitment:
      input.localEconomicCommitment !== undefined ? cleanText(input.localEconomicCommitment, '', 8000) : base.localEconomicCommitment,
    documents: input.documents !== undefined ? normalizeDocuments(input.documents) : base.documents,
    ctaTitle: input.ctaTitle !== undefined ? cleanText(input.ctaTitle, base.ctaTitle, 240) : base.ctaTitle,
    ctaSubtitle: input.ctaSubtitle !== undefined ? cleanText(input.ctaSubtitle, base.ctaSubtitle, 600) : base.ctaSubtitle,
    ctaButtonLabel: input.ctaButtonLabel !== undefined ? cleanText(input.ctaButtonLabel, base.ctaButtonLabel, 80) : base.ctaButtonLabel,
    ctaButtonTarget: VALID_CTA_TARGETS.has(targetCandidate) ? targetCandidate : base.ctaButtonTarget,
    sectionVisibility:
      input.sectionVisibility !== undefined
        ? normalizeVisibility(input.sectionVisibility, base.sectionVisibility)
        : base.sectionVisibility,
    seoConfig: input.seoConfig !== undefined ? normalizeSeo(input.seoConfig, base.seoConfig) : base.seoConfig,
  };
}

function formatPublicContent(row: any, overridePayload?: EsgNormalizedPayload | null) {
  const base = overridePayload || rowToPayload(row);
  return {
    id: row?.id ?? 1,
    ...base,
    status: row?.status || 'PUBLISHED',
    version: Number(row?.version || 1),
    publishedAt: row?.publishedAt ?? row?.published_at ?? row?.updatedAt ?? row?.updated_at ?? null,
    updatedAt: row?.updatedAt ?? row?.updated_at ?? null,
    updatedBy: row?.updatedBy ?? row?.updated_by ?? null,
  };
}

function normalizeItemStatus(raw: unknown, fallback = 'PUBLISHED'): string {
  const upper = String(raw || fallback).trim().toUpperCase();
  return VALID_ITEM_STATUSES.has(upper) ? upper : fallback;
}

function actorOf(req: AuthRequest): string {
  return req.dbUser?.email || req.dbUser?.name || 'Admin';
}

async function ensureSustainabilityDefaults(): Promise<void> {
  const existingContent = await db.select({ id: sustainabilityContent.id }).from(sustainabilityContent).limit(1);
  if (existingContent.length === 0) {
    await db.insert(sustainabilityContent).values({
      title: 'Sustainability & Social Impact Policy',
      eyebrow: 'ESG & Environmental Responsibility',
      heroSubtitle: 'Building Green. Empowering Local Communities. Safeguarding Health & Safety.',
      introduction:
        'MADECC Construction & Engineering is committed to sustainable building practices, zero-incident safety protocols, and long-term socio-economic value creation across Central Africa.',
      environmentalPolicy:
        'We enforce strict waste recycling, low-carbon cement optimization, digital BIM material takeoff accuracy, and solar integration across site operations.',
      safetyPolicy:
        'Our HSE mandate enforces daily toolbox talks, 100% PPE compliance, and zero tolerance for unsafe working conditions.',
      localEconomicCommitment:
        'Over 85% of our site workforce and material suppliers are sourced directly from regional Cameroonian businesses.',
      documents: [],
      status: 'PUBLISHED',
      version: 1,
      publishedAt: new Date(),
    });
  }

  const existingInits = await db.select({ id: sustainabilityInitiatives.id }).from(sustainabilityInitiatives).limit(1);
  if (existingInits.length === 0) {
    await db.insert(sustainabilityInitiatives).values([
      {
        title: 'Eco-Concrete & Low Carbon Aggregate Formulations',
        category: 'Sustainable Construction',
        description:
          'Implementation of pozzolanic industrial byproduct blends to cut embedded CO2 emissions by up to 30% in structural concrete elements.',
        impactSummary: '30% Reduction in Carbon Intensity',
        status: 'PUBLISHED',
        displayOrder: 1,
      },
      {
        title: 'Solar Photovoltaic Site Operations & Power Grid Backup',
        category: 'Resource Efficiency',
        description:
          'Integrating portable solar PV hybrid generators across remote construction sites in Cameroon to eliminate diesel generator idle time.',
        impactSummary: '65% Fuel Reduction at Remote Sites',
        status: 'PUBLISHED',
        displayOrder: 2,
      },
    ]);
  }

  const existingSocial = await db.select({ id: socialImpactProjects.id }).from(socialImpactProjects).limit(1);
  if (existingSocial.length === 0) {
    await db.insert(socialImpactProjects).values([
      {
        title: 'Douala Youth Masonry & Steel Fixing Skills Academy',
        category: 'Technical Training',
        location: 'Douala, Littoral Region',
        dateCompleted: 'Ongoing 2025-2026',
        description:
          'Free certified vocational apprenticeship program for young men and women in structural concrete, rebar bending, and site safety management.',
        impactMetricsText: '150 Youth Trained; 80% Employed on MADECC Projects',
        status: 'PUBLISHED',
        displayOrder: 1,
      },
    ]);
  }

  const existingMetrics = await db.select({ id: impactMetrics.id }).from(impactMetrics).limit(1);
  if (existingMetrics.length === 0) {
    await db.insert(impactMetrics).values([
      { label: 'Local Workforce Engagement', value: '85%', category: 'Social Impact', icon: 'Users', displayOrder: 1, status: 'PUBLISHED' },
      { label: 'HSE Zero Major Incidents', value: '1,200+ Days', category: 'Health & Safety', icon: 'ShieldCheck', displayOrder: 2, status: 'PUBLISHED' },
      { label: 'Local Suppliers Supported', value: '120+', category: 'Economy', icon: 'Building2', displayOrder: 3, status: 'PUBLISHED' },
    ]);
  }
}

/**
 * Non-fatal sync of published ESG SEO metadata into `page_contents` (slug = 'sustainability')
 * so global sitemap / CMS Page Builder / SEOHandler stay aligned.
 */
async function syncPageContentsSeo(seo: EsgSeoConfig, title: string, actor: string): Promise<void> {
  try {
    await syncPageSeoPatch(
      'sustainability',
      {
        title: seo.metaTitle || title,
        metaTitle: seo.metaTitle || title,
        description: seo.metaDescription,
        metaDescription: seo.metaDescription,
        keywords: seo.keywords,
        canonicalUrl: seo.canonicalUrl || '/sustainability',
        ogImage: seo.ogImage || undefined,
        robots: seo.robots || 'index, follow',
      },
      actor
    );
  } catch (err: any) {
    console.warn('[ESG_SEO_SYNC_WARN]', err?.message || err);
  }
}

/**
 * Concurrency-safe check that promotes any due scheduled ESG draft (`scheduled_publish_at <= NOW()`).
 * Uses `FOR UPDATE SKIP LOCKED` so concurrent public requests never double-publish.
 */
async function promoteDueScheduledSustainability(): Promise<boolean> {
  const activePool = getOrInitPool();
  if (!activePool) return false;

  const client = await activePool.connect();
  try {
    await client.query('BEGIN');
    const due = await client.query(
      `SELECT * FROM sustainability_content
       WHERE scheduled_publish_at IS NOT NULL
         AND scheduled_publish_at <= NOW()
       ORDER BY id ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`
    );
    if (due.rows.length === 0) {
      await client.query('ROLLBACK');
      return false;
    }

    const row = due.rows[0];
    const currentVersion = Number(row.version || 1);
    const revCountRes = await client.query('SELECT COUNT(*)::int AS c FROM sustainability_revisions');
    if (Number(revCountRes.rows[0]?.c || 0) === 0) {
      await client.query(
        `INSERT INTO sustainability_revisions (version, snapshot_json, action, change_summary, created_by)
         VALUES ($1, $2::jsonb, 'BASELINE', $3, $4)`,
        [
          currentVersion,
          JSON.stringify(rowToPayload(row)),
          'Automatic baseline snapshot preserved before scheduled publication',
          row.published_by || row.updated_by || 'System',
        ]
      );
    }

    const promoted = row.draft_payload
      ? normalizeIncomingPayload(row.draft_payload, row)
      : rowToPayload(row);
    const nextVersion = currentVersion + 1;
    const actor = row.updated_by || 'Scheduled Publisher';

    await client.query(
      `UPDATE sustainability_content
       SET title = $1,
           eyebrow = $2,
           hero_subtitle = $3,
           hero_image = $4,
           introduction = $5,
           environmental_policy = $6,
           safety_policy = $7,
           local_economic_commitment = $8,
           documents = $9::json,
           cta_title = $10,
           cta_subtitle = $11,
           cta_button_label = $12,
           cta_button_target = $13,
           section_visibility = $14::jsonb,
           seo_config = $15::jsonb,
           draft_payload = NULL,
           scheduled_publish_at = NULL,
           status = 'PUBLISHED',
           version = $16,
           published_at = NOW(),
           published_by = $17,
           updated_at = NOW()
       WHERE id = $18`,
      [
        promoted.title,
        promoted.eyebrow,
        promoted.heroSubtitle,
        promoted.heroImage,
        promoted.introduction,
        promoted.environmentalPolicy,
        promoted.safetyPolicy,
        promoted.localEconomicCommitment,
        JSON.stringify(promoted.documents),
        promoted.ctaTitle,
        promoted.ctaSubtitle,
        promoted.ctaButtonLabel,
        promoted.ctaButtonTarget,
        JSON.stringify(promoted.sectionVisibility),
        JSON.stringify(promoted.seoConfig),
        nextVersion,
        actor,
        row.id,
      ]
    );

    await client.query(
      `INSERT INTO sustainability_revisions (version, snapshot_json, action, change_summary, created_by)
       VALUES ($1, $2::jsonb, 'SCHEDULED_PUBLISH', $3, $4)`,
      [nextVersion, JSON.stringify(promoted), 'Scheduled publication automatically promoted live', actor]
    );

    await client.query('COMMIT');

    await syncPageContentsSeo(promoted.seoConfig, promoted.title, actor);
    await db
      .insert(cmsActivityLogs)
      .values({
        module: 'SUSTAINABILITY',
        action: 'SCHEDULED_PUBLISH',
        recordId: String(row.id),
        recordTitle: `ESG v${nextVersion} (Scheduled)`,
        performedBy: actor,
        details: 'Automatically published scheduled Sustainability & ESG draft',
      })
      .catch(() => {});
    await recordPublishingOperation({
      moduleType: 'SUSTAINABILITY_ESG',
      entityId: String(row.id),
      entitySlug: 'sustainability',
      entityTitle: promoted.title,
      action: 'SCHEDULED_PUBLISH',
      status: 'PUBLISHED_TO_DATABASE',
      fromStatus: 'SCHEDULED',
      performedBy: actor,
    }).catch(() => {});

    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.warn('[ESG_SCHEDULE_PROMOTE_WARN]', (err as any)?.message || err);
    return false;
  } finally {
    client.release();
  }
}

async function safeLogActivity(action: string, recordId: string, recordTitle: string, performedBy: string, details: string) {
  try {
    await db.insert(cmsActivityLogs).values({
      module: 'SUSTAINABILITY',
      action,
      recordId,
      recordTitle: recordTitle.slice(0, 200),
      performedBy,
      details: details.slice(0, 500),
    });
  } catch (err: any) {
    console.warn('[ESG_ACTIVITY_LOG_WARN]', err?.message || err);
  }
}

export function setupEsgCmsRoutes(app: express.Express) {
  // 1. ADMIN FULL WORKSPACE FETCH
  app.get('/api/admin/sustainability', requireStaffOrAdmin, async (_req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Neon PostgreSQL database is not connected in this environment.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const workspaceData = await withEsgSchemaSelfHeal(async () => {
        await ensureSustainabilityDefaults();
        await promoteDueScheduledSustainability();

        const [contentRecords, inits, socials, mets, revisions, logs] = await Promise.all([
          db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1),
          db
            .select()
            .from(sustainabilityInitiatives)
            .orderBy(asc(sustainabilityInitiatives.displayOrder), asc(sustainabilityInitiatives.id)),
          db
            .select()
            .from(socialImpactProjects)
            .orderBy(asc(socialImpactProjects.displayOrder), asc(socialImpactProjects.id)),
          db
            .select()
            .from(impactMetrics)
            .orderBy(asc(impactMetrics.displayOrder), asc(impactMetrics.id)),
          db
            .select()
            .from(sustainabilityRevisions)
            .orderBy(desc(sustainabilityRevisions.version), desc(sustainabilityRevisions.createdAt))
            .limit(50),
          db
            .select()
            .from(cmsActivityLogs)
            .where(eq(cmsActivityLogs.module, 'SUSTAINABILITY'))
            .orderBy(desc(cmsActivityLogs.timestamp))
            .limit(60),
        ]);

        return { contentRecords, inits, socials, mets, revisions, logs };
      });

      const { contentRecords, inits, socials, mets, revisions, logs } = workspaceData;
      const row = contentRecords[0];
      const publishedContent = formatPublicContent(row);
      const hasUnpublishedDraft = Boolean(row?.draftPayload && typeof row.draftPayload === 'object');
      const draftPayload = hasUnpublishedDraft ? normalizeIncomingPayload(row.draftPayload, row) : null;

      return sendPublishSuccess(res, {
        content: publishedContent,
        publishedContent,
        draftPayload,
        hasUnpublishedDraft,
        scheduledPublishAt: row?.scheduledPublishAt ? new Date(row.scheduledPublishAt).toISOString() : null,
        status: row?.status || 'PUBLISHED',
        version: Number(row?.version || 1),
        publishedAt: row?.publishedAt ? new Date(row.publishedAt).toISOString() : null,
        publishedBy: row?.publishedBy || null,
        initiatives: inits,
        socialProjects: socials,
        metrics: mets,
        revisions,
        auditLogs: logs,
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 2. SAVE DRAFT (STRICT SEPARATION — NEVER OVERWRITES LIVE PUBLISHED COLUMNS)
  app.put('/api/admin/sustainability/draft', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }

      const actor = actorOf(req);
      const result = await withEsgSchemaSelfHeal(async () => {
        await ensureSustainabilityDefaults();
        const existing = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1);
        const row = existing[0];
        const incoming = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : req.body;
        const cleanDraft = normalizeIncomingPayload(incoming, row);

        if (!cleanDraft.title) {
          return { validationError: 'Hero title cannot be empty.' as const };
        }

        const [updated] = await db
          .update(sustainabilityContent)
          .set({
            draftPayload: cleanDraft,
            updatedBy: actor,
            updatedAt: new Date(),
          })
          .where(eq(sustainabilityContent.id, row.id))
          .returning();

        return { row, cleanDraft, updated };
      });

      if ('validationError' in result) {
        return sendPublishError(res, result.validationError, 400, 'VALIDATION_ERROR');
      }

      const { row, cleanDraft, updated } = result;
      await safeLogActivity(
        'SAVE_DRAFT',
        String(row.id),
        `Draft saved (live stays v${row.version})`,
        actor,
        cleanText(req.body?.changeSummary, 'Saved unpublished ESG draft changes (live content untouched)', 300)
      );

      await recordPublishingOperation({
        moduleType: 'SUSTAINABILITY_ESG',
        entityId: String(row.id),
        entitySlug: 'sustainability',
        entityTitle: cleanDraft.title,
        action: 'SAVE_DRAFT',
        status: 'DRAFT',
        fromStatus: row.status || 'PUBLISHED',
        performedBy: actor,
      }).catch(() => {});

      return sendPublishSuccess(res, {
        message: 'Draft saved safely. Live published page was not modified.',
        hasUnpublishedDraft: true,
        draftPayload: cleanDraft,
        publishedContent: formatPublicContent(updated),
        version: Number(updated.version || 1),
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 3. DISCARD DRAFT (RESTORES EDITOR TO LIVE PUBLISHED CONTENT)
  app.delete('/api/admin/sustainability/draft', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const actor = actorOf(req);
      const result = await withEsgSchemaSelfHeal(async () => {
        const existing = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1);
        if (existing.length === 0) {
          return { notFound: true as const };
        }
        const [updated] = await db
          .update(sustainabilityContent)
          .set({
            draftPayload: null,
            scheduledPublishAt: null,
            updatedBy: actor,
            updatedAt: new Date(),
          })
          .where(eq(sustainabilityContent.id, existing[0].id))
          .returning();
        return { updated };
      });

      if ('notFound' in result) {
        return sendPublishError(res, 'Sustainability content record not found.', 404, 'NOT_FOUND');
      }

      const { updated } = result;
      await safeLogActivity('DISCARD_DRAFT', String(updated.id), 'Discarded pending ESG draft', actor, 'Cleared unpublished draft & schedule');

      return sendPublishSuccess(res, {
        message: 'Pending draft discarded. Editor reset to live published version.',
        hasUnpublishedDraft: false,
        publishedContent: formatPublicContent(updated),
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 4. PUBLISH TRANSACTIONALLY (SAVES BASELINE + NEW IMMUTABLE REVISION SNAPSHOT)
  const handlePublish = async (req: AuthRequest, res: express.Response) => {
    const activePool = getOrInitPool();
    if (!activePool) {
      return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
    }

    const actor = actorOf(req);
    const changeSummary = cleanText(req.body?.changeSummary, 'Published Sustainability & ESG update', 300);
    const suppliedPayload =
      req.body?.payload && typeof req.body.payload === 'object'
        ? req.body.payload
        : req.body?.title !== undefined || req.body?.introduction !== undefined || req.body?.documents !== undefined
          ? req.body
          : null;

    try {
      const txResult = await withEsgSchemaSelfHeal(async () => {
        await ensureSustainabilityDefaults();
        const client = await activePool.connect();
        try {
          await client.query('BEGIN');
          const existingRes = await client.query('SELECT * FROM sustainability_content ORDER BY id ASC LIMIT 1 FOR UPDATE');
          if (existingRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return { errorStatus: 404, errorCode: 'NOT_FOUND', errorMessage: 'Sustainability record not found.' };
          }

          const row = existingRes.rows[0];
          const currentVersion = Number(row.version || 1);

          // Preserve pre-existing live content as BASELINE revision before the first publish
          const revCountRes = await client.query('SELECT COUNT(*)::int AS c FROM sustainability_revisions');
          if (Number(revCountRes.rows[0]?.c || 0) === 0) {
            await client.query(
              `INSERT INTO sustainability_revisions (version, snapshot_json, action, change_summary, created_by)
               VALUES ($1, $2::jsonb, 'BASELINE', $3, $4)`,
              [
                currentVersion,
                JSON.stringify(rowToPayload(row)),
                'Automatic baseline snapshot preserved prior to first CMS publish',
                row.published_by || row.updated_by || 'System',
              ]
            );
          }

          const sourcePayload = suppliedPayload || row.draft_payload || row;
          const toPublish = normalizeIncomingPayload(sourcePayload, row);
          if (!toPublish.title) {
            await client.query('ROLLBACK');
            return { errorStatus: 400, errorCode: 'VALIDATION_ERROR', errorMessage: 'Hero title is required before publishing.' };
          }

          const nextVersion = currentVersion + 1;

          const updatedRes = await client.query(
            `UPDATE sustainability_content
             SET title = $1,
                 eyebrow = $2,
                 hero_subtitle = $3,
                 hero_image = $4,
                 introduction = $5,
                 environmental_policy = $6,
                 safety_policy = $7,
                 local_economic_commitment = $8,
                 documents = $9::json,
                 cta_title = $10,
                 cta_subtitle = $11,
                 cta_button_label = $12,
                 cta_button_target = $13,
                 section_visibility = $14::jsonb,
                 seo_config = $15::jsonb,
                 draft_payload = NULL,
                 scheduled_publish_at = NULL,
                 status = 'PUBLISHED',
                 version = $16,
                 published_at = NOW(),
                 published_by = $17,
                 updated_by = $17,
                 updated_at = NOW()
             WHERE id = $18
             RETURNING *`,
            [
              toPublish.title,
              toPublish.eyebrow,
              toPublish.heroSubtitle,
              toPublish.heroImage,
              toPublish.introduction,
              toPublish.environmentalPolicy,
              toPublish.safetyPolicy,
              toPublish.localEconomicCommitment,
              JSON.stringify(toPublish.documents),
              toPublish.ctaTitle,
              toPublish.ctaSubtitle,
              toPublish.ctaButtonLabel,
              toPublish.ctaButtonTarget,
              JSON.stringify(toPublish.sectionVisibility),
              JSON.stringify(toPublish.seoConfig),
              nextVersion,
              actor,
              row.id,
            ]
          );

          const revInsert = await client.query(
            `INSERT INTO sustainability_revisions (version, snapshot_json, action, change_summary, created_by)
             VALUES ($1, $2::jsonb, 'PUBLISH', $3, $4)
             RETURNING *`,
            [nextVersion, JSON.stringify(toPublish), changeSummary, actor]
          );

          await client.query('COMMIT');
          return {
            ok: true as const,
            row,
            updatedRow: updatedRes.rows[0],
            revision: revInsert.rows[0],
            toPublish,
            nextVersion,
          };
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      });

      if ('errorStatus' in txResult) {
        return sendPublishError(res, txResult.errorMessage, txResult.errorStatus, txResult.errorCode);
      }

      const { row, updatedRow, revision, toPublish, nextVersion } = txResult;
      await syncPageContentsSeo(toPublish.seoConfig, toPublish.title, actor);
      await safeLogActivity('PUBLISH', String(row.id), `Published ESG v${nextVersion}`, actor, changeSummary);
      await recordPublishingOperation({
        moduleType: 'SUSTAINABILITY_ESG',
        entityId: String(row.id),
        entitySlug: 'sustainability',
        entityTitle: toPublish.title,
        action: 'PUBLISH',
        status: 'PUBLISHED_TO_DATABASE',
        fromStatus: row.status || 'DRAFT',
        payloadSnapshot: { version: nextVersion, changeSummary },
        performedBy: actor,
      }).catch(() => {});

      const formatted = formatPublicContent(updatedRow, toPublish);
      return sendPublishSuccess(res, {
        message: `Published Sustainability & ESG content (v${nextVersion}) live.`,
        content: formatted,
        publishedContent: formatted,
        hasUnpublishedDraft: false,
        version: nextVersion,
        revision,
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  };

  app.post('/api/admin/sustainability/publish', requireStaffOrAdmin, handlePublish);

  // Backward-compatible endpoint preserved (`mode: 'draft'` saves draft; default publishes with revision backup)
  app.post('/api/admin/sustainability/overview', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    if (req.body?.mode === 'draft') {
      try {
        if (!hasActiveDatabase()) {
          return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
        }
        const actor = actorOf(req);
        const { row, cleanDraft, updated } = await withEsgSchemaSelfHeal(async () => {
          await ensureSustainabilityDefaults();
          const existing = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1);
          const currentRow = existing[0];
          const draft = normalizeIncomingPayload(req.body, currentRow);
          const [upd] = await db
            .update(sustainabilityContent)
            .set({ draftPayload: draft, updatedBy: actor, updatedAt: new Date() })
            .where(eq(sustainabilityContent.id, currentRow.id))
            .returning();
          return { row: currentRow, cleanDraft: draft, updated: upd };
        });
        await safeLogActivity('SAVE_DRAFT', String(row.id), 'Overview draft saved', actor, 'Saved ESG overview draft');
        return sendPublishSuccess(res, {
          message: 'Draft saved safely.',
          content: formatPublicContent(updated),
          draftPayload: cleanDraft,
          hasUnpublishedDraft: true,
        });
      } catch (err) {
        return sendPublishError(res, err);
      }
    }
    return handlePublish(req, res);
  });

  // 5. UNPUBLISH LIVE ESG PAGE
  app.post('/api/admin/sustainability/unpublish', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const actor = actorOf(req);
      const result = await withEsgSchemaSelfHeal(async () => {
        const existing = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1);
        if (existing.length === 0) {
          return { notFound: true as const };
        }
        const row = existing[0];
        const [updated] = await db
          .update(sustainabilityContent)
          .set({
            status: 'UNPUBLISHED',
            scheduledPublishAt: null,
            updatedBy: actor,
            updatedAt: new Date(),
          })
          .where(eq(sustainabilityContent.id, row.id))
          .returning();
        return { row, updated };
      });

      if ('notFound' in result) {
        return sendPublishError(res, 'Sustainability record not found.', 404, 'NOT_FOUND');
      }

      const { row, updated } = result;
      await safeLogActivity('UNPUBLISH', String(row.id), 'Unpublished Sustainability page', actor, 'Set public ESG status to UNPUBLISHED');
      await recordPublishingOperation({
        moduleType: 'SUSTAINABILITY_ESG',
        entityId: String(row.id),
        entitySlug: 'sustainability',
        entityTitle: row.title,
        action: 'UNPUBLISH',
        status: 'DRAFT',
        fromStatus: row.status,
        performedBy: actor,
      }).catch(() => {});

      return sendPublishSuccess(res, {
        message: 'Sustainability page unpublished from public view. All records remain preserved.',
        status: updated.status,
        content: formatPublicContent(updated),
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 6. SCHEDULE PUBLICATION
  app.post('/api/admin/sustainability/schedule', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const actor = actorOf(req);
      const rawDate = req.body?.scheduledPublishAt;
      if (rawDate === null || rawDate === '') {
        const row = await withEsgSchemaSelfHeal(async () => {
          await ensureSustainabilityDefaults();
          const existing = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1);
          const current = existing[0];
          await db
            .update(sustainabilityContent)
            .set({ scheduledPublishAt: null, updatedBy: actor, updatedAt: new Date() })
            .where(eq(sustainabilityContent.id, current.id));
          return current;
        });
        await safeLogActivity('CANCEL_SCHEDULE', String(row.id), 'Cancelled ESG scheduled publish', actor, 'Cleared scheduled publish timestamp');
        return sendPublishSuccess(res, {
          message: 'Scheduled publication cancelled.',
          scheduledPublishAt: null,
        });
      }

      const scheduledDate = parseOptionalTimestamp(rawDate);
      if (!scheduledDate) {
        return sendPublishError(res, 'Invalid scheduled date. Supply a valid ISO-8601 timestamp.', 400, 'INVALID_TIMESTAMP');
      }
      if (scheduledDate.getTime() <= Date.now() + 15_000) {
        return sendPublishError(res, 'Scheduled publish time must be in the future.', 400, 'INVALID_TIMESTAMP');
      }

      const { row, draftToSchedule } = await withEsgSchemaSelfHeal(async () => {
        await ensureSustainabilityDefaults();
        const existing = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id)).limit(1);
        const current = existing[0];

        const draft =
          req.body?.payload && typeof req.body.payload === 'object'
            ? normalizeIncomingPayload(req.body.payload, current)
            : current.draftPayload
              ? normalizeIncomingPayload(current.draftPayload, current)
              : rowToPayload(current);

        await db
          .update(sustainabilityContent)
          .set({
            draftPayload: draft,
            scheduledPublishAt: scheduledDate,
            updatedBy: actor,
            updatedAt: new Date(),
          })
          .where(eq(sustainabilityContent.id, current.id));

        return { row: current, draftToSchedule: draft };
      });

      await safeLogActivity(
        'SCHEDULE',
        String(row.id),
        `Scheduled ESG publish for ${scheduledDate.toISOString()}`,
        actor,
        'Saved draft and queued scheduled publication without altering live page'
      );
      await recordPublishingOperation({
        moduleType: 'SUSTAINABILITY_ESG',
        entityId: String(row.id),
        entitySlug: 'sustainability',
        entityTitle: draftToSchedule.title,
        action: 'SCHEDULE',
        status: 'SCHEDULED',
        fromStatus: row.status,
        scheduledFor: scheduledDate,
        performedBy: actor,
      }).catch(() => {});

      return sendPublishSuccess(res, {
        message: `ESG update scheduled for ${scheduledDate.toLocaleString()}. Live page remains untouched until then.`,
        scheduledPublishAt: scheduledDate.toISOString(),
        hasUnpublishedDraft: true,
        draftPayload: draftToSchedule,
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 7. LIST VERSION HISTORY REVISIONS
  app.get('/api/admin/sustainability/revisions', requireStaffOrAdmin, async (_req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const revisions = await withEsgSchemaSelfHeal(() =>
        db
          .select()
          .from(sustainabilityRevisions)
          .orderBy(desc(sustainabilityRevisions.version), desc(sustainabilityRevisions.createdAt))
          .limit(50)
      );
      return sendPublishSuccess(res, { revisions });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 8. RESTORE / ROLLBACK A REVISION (INTO DRAFT BY DEFAULT, OR PUBLISH IMMEDIATELY)
  app.post('/api/admin/sustainability/revisions/:id/restore', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    const revId = parsePositiveRouteId(req.params.id);
    if (!revId) {
      return sendPublishError(res, 'Invalid revision ID.', 400, 'INVALID_ID');
    }
    const activePool = getOrInitPool();
    if (!activePool) {
      return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
    }
    const actor = actorOf(req);
    const publishImmediately = Boolean(req.body?.publishImmediately);
    try {
      const txResult = await withEsgSchemaSelfHeal(async () => {
        const revRows = await db.select().from(sustainabilityRevisions).where(eq(sustainabilityRevisions.id, revId)).limit(1);
        if (revRows.length === 0) {
          return { errorStatus: 404, errorCode: 'NOT_FOUND', errorMessage: 'Revision snapshot not found.' };
        }
        const targetRev = revRows[0];

        const client = await activePool.connect();
        try {
          await client.query('BEGIN');
          const existingRes = await client.query('SELECT * FROM sustainability_content ORDER BY id ASC LIMIT 1 FOR UPDATE');
          if (existingRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return { errorStatus: 404, errorCode: 'NOT_FOUND', errorMessage: 'Sustainability record not found.' };
          }
          const row = existingRes.rows[0];
          const restored = normalizeIncomingPayload(targetRev.snapshotJson, row);

          if (!publishImmediately) {
            await client.query(
              `UPDATE sustainability_content
               SET draft_payload = $1::jsonb, updated_by = $2, updated_at = NOW()
               WHERE id = $3`,
              [JSON.stringify(restored), actor, row.id]
            );
            await client.query('COMMIT');
            return { mode: 'draft' as const, targetRev, restored };
          }

          const nextVersion = Number(row.version || 1) + 1;
          await client.query(
            `UPDATE sustainability_content
             SET title = $1,
                 eyebrow = $2,
                 hero_subtitle = $3,
                 hero_image = $4,
                 introduction = $5,
                 environmental_policy = $6,
                 safety_policy = $7,
                 local_economic_commitment = $8,
                 documents = $9::json,
                 cta_title = $10,
                 cta_subtitle = $11,
                 cta_button_label = $12,
                 cta_button_target = $13,
                 section_visibility = $14::jsonb,
                 seo_config = $15::jsonb,
                 draft_payload = NULL,
                 scheduled_publish_at = NULL,
                 status = 'PUBLISHED',
                 version = $16,
                 published_at = NOW(),
                 published_by = $17,
                 updated_by = $17,
                 updated_at = NOW()
             WHERE id = $18`,
            [
              restored.title,
              restored.eyebrow,
              restored.heroSubtitle,
              restored.heroImage,
              restored.introduction,
              restored.environmentalPolicy,
              restored.safetyPolicy,
              restored.localEconomicCommitment,
              JSON.stringify(restored.documents),
              restored.ctaTitle,
              restored.ctaSubtitle,
              restored.ctaButtonLabel,
              restored.ctaButtonTarget,
              JSON.stringify(restored.sectionVisibility),
              JSON.stringify(restored.seoConfig),
              nextVersion,
              actor,
              row.id,
            ]
          );

          await client.query(
            `INSERT INTO sustainability_revisions (version, snapshot_json, action, change_summary, created_by)
             VALUES ($1, $2::jsonb, 'ROLLBACK', $3, $4)`,
            [nextVersion, JSON.stringify(restored), `Rolled back live content to snapshot v${targetRev.version}`, actor]
          );
          await client.query('COMMIT');
          return { mode: 'publish' as const, row, targetRev, restored, nextVersion };
        } catch (txErr) {
          await client.query('ROLLBACK').catch(() => {});
          throw txErr;
        } finally {
          client.release();
        }
      });

      if ('errorStatus' in txResult) {
        return sendPublishError(res, txResult.errorMessage, txResult.errorStatus, txResult.errorCode);
      }

      if (txResult.mode === 'draft') {
        await safeLogActivity(
          'RESTORE_DRAFT',
          String(revId),
          `Loaded v${txResult.targetRev.version} into draft`,
          actor,
          `Restored snapshot #${revId} (v${txResult.targetRev.version}) into draft for review`
        );
        return sendPublishSuccess(res, {
          message: `Loaded v${txResult.targetRev.version} into draft. Preview and click Publish to go live.`,
          hasUnpublishedDraft: true,
          draftPayload: txResult.restored,
        });
      }

      const { row, targetRev, restored, nextVersion } = txResult;
      await syncPageContentsSeo(restored.seoConfig, restored.title, actor);
      await safeLogActivity('ROLLBACK', String(revId), `Rolled back to v${targetRev.version} → v${nextVersion}`, actor, `Published rollback from revision #${revId}`);
      await recordPublishingOperation({
        moduleType: 'SUSTAINABILITY_ESG',
        entityId: String(row.id),
        entitySlug: 'sustainability',
        entityTitle: restored.title,
        action: 'ROLLBACK',
        status: 'PUBLISHED_TO_DATABASE',
        performedBy: actor,
      }).catch(() => {});

      return sendPublishSuccess(res, {
        message: `Rolled back live page to v${targetRev.version} (recorded as v${nextVersion}).`,
        version: nextVersion,
        hasUnpublishedDraft: false,
      });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 9. INITIATIVES CRUD
  app.post('/api/admin/sustainability/initiatives', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const data = req.body || {};
      const title = cleanText(data.title, '', 240);
      if (!title) {
        return sendPublishError(res, 'Initiative title is required.', 400, 'VALIDATION_ERROR');
      }
      const actor = actorOf(req);
      const status = normalizeItemStatus(data.status, 'PUBLISHED');
      const displayOrder = Math.max(1, parseSafeInt(data.displayOrder, 1) ?? 1);
      const payload = {
        title,
        category: cleanText(data.category, 'Sustainable Construction', 120),
        description: cleanText(data.description, '', 4000),
        impactSummary: cleanText(data.impactSummary, '', 500) || null,
        image: data.image === '' ? null : sanitizeSafeUrl(data.image),
        documents: normalizeDocuments(data.documents),
        displayOrder,
        status,
        featured: Boolean(data.featured),
        updatedBy: actor,
        updatedAt: new Date(),
      };

      const editId = data.id ? parsePositiveRouteId(data.id) : null;
      if (data.id && !editId) {
        return sendPublishError(res, 'Invalid initiative ID.', 400, 'INVALID_ID');
      }

      const record = await withEsgSchemaSelfHeal(async () => {
        if (editId) {
          const updated = await db
            .update(sustainabilityInitiatives)
            .set(payload)
            .where(eq(sustainabilityInitiatives.id, editId))
            .returning();
          return updated[0] || null;
        }
        const inserted = await db
          .insert(sustainabilityInitiatives)
          .values({ ...payload, createdBy: actor })
          .returning();
        return inserted[0];
      });

      if (editId && !record) {
        return sendPublishError(res, 'Initiative not found.', 404, 'NOT_FOUND');
      }
      if (editId) {
        await safeLogActivity('EDIT_INITIATIVE', String(editId), title, actor, `Updated green initiative (${status})`);
      } else {
        await safeLogActivity('CREATE_INITIATIVE', String(record.id), title, actor, `Created green initiative (${status})`);
      }

      return sendPublishSuccess(res, { initiative: record });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  app.delete('/api/admin/sustainability/initiatives/:id', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid initiative ID.', 400, 'INVALID_ID');
      if (!hasActiveDatabase()) return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      const deleted = await withEsgSchemaSelfHeal(() =>
        db
          .delete(sustainabilityInitiatives)
          .where(eq(sustainabilityInitiatives.id, id))
          .returning({ id: sustainabilityInitiatives.id, title: sustainabilityInitiatives.title })
      );
      if (deleted.length === 0) return sendPublishError(res, 'Initiative not found.', 404, 'NOT_FOUND');
      await safeLogActivity('DELETE_INITIATIVE', String(id), deleted[0].title, actorOf(req), 'Deleted green initiative');
      return sendPublishSuccess(res, { deletedId: id });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 10. SOCIAL IMPACT PROJECTS CRUD
  app.post('/api/admin/sustainability/social-projects', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const data = req.body || {};
      const title = cleanText(data.title, '', 240);
      if (!title) {
        return sendPublishError(res, 'Social project title is required.', 400, 'VALIDATION_ERROR');
      }
      const actor = actorOf(req);
      const status = normalizeItemStatus(data.status, 'PUBLISHED');
      const displayOrder = Math.max(1, parseSafeInt(data.displayOrder, 1) ?? 1);
      const rawGallery = normalizeJsonField<any[]>(data.gallery, []);
      const gallery = Array.isArray(rawGallery)
        ? rawGallery.map((u) => sanitizeSafeUrl(u)).filter((u): u is string => Boolean(u && u !== '#')).slice(0, 20)
        : [];
      const payload = {
        title,
        category: cleanText(data.category, 'Community Participation', 120),
        location: cleanText(data.location, 'Douala, Cameroon', 160),
        dateCompleted: cleanText(data.dateCompleted, '', 80) || null,
        description: cleanText(data.description, '', 4000),
        impactMetricsText: cleanText(data.impactMetricsText, '', 500) || null,
        image: data.image === '' ? null : sanitizeSafeUrl(data.image),
        gallery,
        documents: normalizeDocuments(data.documents),
        displayOrder,
        status,
        featured: Boolean(data.featured),
        updatedBy: actor,
        updatedAt: new Date(),
      };

      const editId = data.id ? parsePositiveRouteId(data.id) : null;
      if (data.id && !editId) {
        return sendPublishError(res, 'Invalid social project ID.', 400, 'INVALID_ID');
      }
      const record = await withEsgSchemaSelfHeal(async () => {
        if (editId) {
          const updated = await db
            .update(socialImpactProjects)
            .set(payload)
            .where(eq(socialImpactProjects.id, editId))
            .returning();
          return updated[0] || null;
        }
        const inserted = await db
          .insert(socialImpactProjects)
          .values({ ...payload, createdBy: actor })
          .returning();
        return inserted[0];
      });

      if (editId && !record) return sendPublishError(res, 'Social project not found.', 404, 'NOT_FOUND');
      if (editId) {
        await safeLogActivity('EDIT_SOCIAL_PROJECT', String(editId), title, actor, `Updated social project (${status})`);
      } else {
        await safeLogActivity('CREATE_SOCIAL_PROJECT', String(record.id), title, actor, `Created social project (${status})`);
      }

      return sendPublishSuccess(res, { project: record });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  app.delete('/api/admin/sustainability/social-projects/:id', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid project ID.', 400, 'INVALID_ID');
      if (!hasActiveDatabase()) return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      const deleted = await withEsgSchemaSelfHeal(() =>
        db
          .delete(socialImpactProjects)
          .where(eq(socialImpactProjects.id, id))
          .returning({ id: socialImpactProjects.id, title: socialImpactProjects.title })
      );
      if (deleted.length === 0) return sendPublishError(res, 'Social project not found.', 404, 'NOT_FOUND');
      await safeLogActivity('DELETE_SOCIAL_PROJECT', String(id), deleted[0].title, actorOf(req), 'Deleted social impact project');
      return sendPublishSuccess(res, { deletedId: id });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 11. IMPACT METRICS CRUD
  app.post('/api/admin/sustainability/metrics', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const data = req.body || {};
      const label = cleanText(data.label, '', 160);
      const value = cleanText(data.value, '', 60);
      if (!label || !value) {
        return sendPublishError(res, 'Both metric label and achieved value are required.', 400, 'VALIDATION_ERROR');
      }
      const actor = actorOf(req);
      const status = normalizeItemStatus(data.status, 'PUBLISHED');
      const displayOrder = Math.max(1, parseSafeInt(data.displayOrder, 1) ?? 1);
      const allowedIcons = new Set(['Users', 'ShieldCheck', 'Building2', 'Award', 'Leaf', 'TrendingUp', 'Heart', 'Globe2', 'HardHat', 'Sparkles']);
      const iconCandidate = cleanText(data.icon, 'Users', 40);
      const payload = {
        label,
        value,
        category: cleanText(data.category, 'Social Impact', 100),
        icon: allowedIcons.has(iconCandidate) ? iconCandidate : 'Users',
        displayOrder,
        status,
        updatedBy: actor,
        updatedAt: new Date(),
      };

      const editId = data.id ? parsePositiveRouteId(data.id) : null;
      if (data.id && !editId) {
        return sendPublishError(res, 'Invalid metric ID.', 400, 'INVALID_ID');
      }
      const record = await withEsgSchemaSelfHeal(async () => {
        if (editId) {
          const updated = await db
            .update(impactMetrics)
            .set(payload)
            .where(eq(impactMetrics.id, editId))
            .returning();
          return updated[0] || null;
        }
        const inserted = await db.insert(impactMetrics).values(payload).returning();
        return inserted[0];
      });

      if (editId && !record) return sendPublishError(res, 'Metric not found.', 404, 'NOT_FOUND');
      if (editId) {
        await safeLogActivity('EDIT_METRIC', String(editId), `${label}: ${value}`, actor, `Updated KPI metric (${status})`);
      } else {
        await safeLogActivity('CREATE_METRIC', String(record.id), `${label}: ${value}`, actor, `Created KPI metric (${status})`);
      }

      return sendPublishSuccess(res, { metric: record });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  app.delete('/api/admin/sustainability/metrics/:id', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid metric ID.', 400, 'INVALID_ID');
      if (!hasActiveDatabase()) return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      const deleted = await withEsgSchemaSelfHeal(() =>
        db
          .delete(impactMetrics)
          .where(eq(impactMetrics.id, id))
          .returning({ id: impactMetrics.id, label: impactMetrics.label })
      );
      if (deleted.length === 0) return sendPublishError(res, 'Metric not found.', 404, 'NOT_FOUND');
      await safeLogActivity('DELETE_METRIC', String(id), deleted[0].label, actorOf(req), 'Deleted impact metric');
      return sendPublishSuccess(res, { deletedId: id });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 12. TRANSACTIONAL DISPLAY-ORDER REORDERING
  app.post('/api/admin/sustainability/reorder', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    const type = String(req.body?.type || '').trim();
    const tableMap: Record<string, string> = {
      initiatives: 'sustainability_initiatives',
      socialProjects: 'social_impact_projects',
      metrics: 'impact_metrics',
    };
    const tableName = tableMap[type];
    if (!tableName) {
      return sendPublishError(res, 'Invalid reorder type. Expected initiatives, socialProjects, or metrics.', 400, 'VALIDATION_ERROR');
    }
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.map((v: any) => parsePositiveRouteId(v)).filter((v: number | null): v is number => v !== null)
      : [];
    if (orderedIds.length === 0 || orderedIds.length > 200) {
      return sendPublishError(res, 'orderedIds must contain 1–200 valid numeric IDs.', 400, 'VALIDATION_ERROR');
    }
    const activePool = getOrInitPool();
    if (!activePool) {
      return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
    }

    try {
      await withEsgSchemaSelfHeal(async () => {
        const client = await activePool.connect();
        try {
          await client.query('BEGIN');
          for (let i = 0; i < orderedIds.length; i++) {
            await client.query(
              `UPDATE ${tableName} SET display_order = $1, updated_at = NOW() WHERE id = $2`,
              [i + 1, orderedIds[i]]
            );
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      });
      await safeLogActivity('REORDER', type, `Reordered ${type} (${orderedIds.length})`, actorOf(req), `Updated display order for ${type}`);
      return sendPublishSuccess(res, { message: 'Order updated.', type, count: orderedIds.length });
    } catch (error: any) {
      return sendPublishError(res, error);
    }
  });

  // 13. PUBLIC SUSTAINABILITY ENDPOINT (STRICTLY PUBLISHED ONLY; ?mode=draft REQUIRES STAFF/ADMIN AUTH)
  app.get('/api/public/sustainability', async (req: AuthRequest, res, next) => {
    const wantDraft = String(req.query?.mode || '').toLowerCase() === 'draft';

    const serveResponse = async (isAuthorizedDraft: boolean) => {
      try {
        if (!hasActiveDatabase()) {
          return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
        }
        const data = await withEsgSchemaSelfHeal(async () => {
          await ensureSustainabilityDefaults();
          await promoteDueScheduledSustainability();

          const contentRecords = await db
            .select()
            .from(sustainabilityContent)
            .orderBy(asc(sustainabilityContent.id))
            .limit(1);
          const row = contentRecords[0];

          if (isAuthorizedDraft) {
            const [inits, socials, mets] = await Promise.all([
              db
                .select()
                .from(sustainabilityInitiatives)
                .where(ne(sustainabilityInitiatives.status, 'ARCHIVED'))
                .orderBy(asc(sustainabilityInitiatives.displayOrder), asc(sustainabilityInitiatives.id)),
              db
                .select()
                .from(socialImpactProjects)
                .where(ne(socialImpactProjects.status, 'ARCHIVED'))
                .orderBy(asc(socialImpactProjects.displayOrder), asc(socialImpactProjects.id)),
              db
                .select()
                .from(impactMetrics)
                .where(ne(impactMetrics.status, 'ARCHIVED'))
                .orderBy(asc(impactMetrics.displayOrder), asc(impactMetrics.id)),
            ]);
            return { row, inits, socials, mets };
          }

          if (row?.status === 'UNPUBLISHED') {
            return { row, inits: [] as any[], socials: [] as any[], mets: [] as any[] };
          }

          const [inits, socials, mets] = await Promise.all([
            db
              .select()
              .from(sustainabilityInitiatives)
              .where(eq(sustainabilityInitiatives.status, 'PUBLISHED'))
              .orderBy(asc(sustainabilityInitiatives.displayOrder), asc(sustainabilityInitiatives.id)),
            db
              .select()
              .from(socialImpactProjects)
              .where(eq(socialImpactProjects.status, 'PUBLISHED'))
              .orderBy(asc(socialImpactProjects.displayOrder), asc(socialImpactProjects.id)),
            db
              .select()
              .from(impactMetrics)
              .where(eq(impactMetrics.status, 'PUBLISHED'))
              .orderBy(asc(impactMetrics.displayOrder), asc(impactMetrics.id)),
          ]);
          return { row, inits, socials, mets };
        });

        const { row, inits, socials, mets } = data;
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');

        if (isAuthorizedDraft) {
          const mergedDraft =
            row?.draftPayload && typeof row.draftPayload === 'object'
              ? normalizeIncomingPayload(row.draftPayload, row)
              : rowToPayload(row);
          return res.status(200).json({
            success: true,
            previewMode: true,
            hasUnpublishedDraft: Boolean(row?.draftPayload),
            content: formatPublicContent(row, mergedDraft),
            initiatives: inits,
            socialProjects: socials,
            metrics: mets,
          });
        }

        // Strict public response: NEVER include draftPayload or non-PUBLISHED rows
        if (row?.status === 'UNPUBLISHED') {
          return res.status(200).json({
            success: true,
            unpublished: true,
            content: {
              id: row.id,
              title: row.title,
              status: 'UNPUBLISHED',
              version: Number(row.version || 1),
            },
            initiatives: [],
            socialProjects: [],
            metrics: [],
          });
        }

        return res.status(200).json({
          success: true,
          previewMode: false,
          unpublished: false,
          content: formatPublicContent(row),
          initiatives: inits,
          socialProjects: socials,
          metrics: mets,
        });
      } catch (error: any) {
        return sendPublishError(res, error);
      }
    };

    if (wantDraft) {
      return requireStaffOrAdmin(req, res, () => {
        void serveResponse(true).catch(next);
      });
    }
    return serveResponse(false);
  });
}

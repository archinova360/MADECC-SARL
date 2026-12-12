import { db, getOrInitPool } from '../../db/index.ts';
import {
  pageContents,
  pageContentRevisions,
  publicationHistory,
  cmsActivityLogs,
  legalDocuments,
  legalDocumentRevisions,
  maintenanceSchedules,
  visitorAnnouncements,
  contentReviews,
} from '../../db/schema.ts';
import { ensureCmsTables } from '../../db/ensureCmsTables.ts';
import { ALL_PUBLIC_PAGE_TEMPLATES } from '../cmsDefaultPages.ts';
import { sanitizeCmsPagePayload, sanitizeRichHtml } from '../cmsSanitizer.ts';
import {
  hasActiveDatabase,
  isRetryableSchemaOrConnError,
  normalizeJsonField,
  parseOptionalTimestamp,
} from '../publishingContract.ts';
import { recordPublishingOperation } from '../../db/ensurePublishingTables.ts';
import { and, desc, eq, gte, isNull, lte, or } from 'drizzle-orm';

export class PageContentServiceError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'PAGE_CONTENT_ERROR') {
    super(message);
    this.name = 'PageContentServiceError';
    this.status = status;
    this.code = code;
  }
}

export interface PagePayloadInput {
  title?: string;
  pageGroup?: string;
  heroConfig?: any;
  sections?: any[];
  seo?: any;
  changeSummary?: string;
}

export type PageWorkflowAction =
  | 'submit-review'
  | 'approve'
  | 'publish'
  | 'republish'
  | 'schedule'
  | 'unpublish'
  | 'archive'
  | 'restore';

export interface PageWorkflowOptions {
  scheduledPublishAt?: string;
  expiresAt?: string;
  approvalNotes?: string;
  changeSummary?: string;
  payload?: any;
}

let lastScheduleSweepAt = 0;
let lastCorePagesEnsuredAt = 0;

/**
 * Executes a Neon PostgreSQL operation on `page_contents` / CMS tables with automatic
 * schema verification and a single self-heal retry if a transient connection or
 * missing-table/column error (42P01 / 42703) occurs.
 */
export async function withPageSchemaRetry<T>(op: () => Promise<T>): Promise<T> {
  if (!hasActiveDatabase()) {
    throw new PageContentServiceError(
      'DATABASE_URL is not configured in this environment. Connect Neon PostgreSQL to manage CMS pages.',
      503,
      'DATABASE_NOT_CONFIGURED'
    );
  }

  await ensureCmsTables();

  try {
    return await op();
  } catch (err: any) {
    const check = isRetryableSchemaOrConnError(err);
    if (!check.retryable) {
      throw err;
    }
    if (check.isSchemaError) {
      await ensureCmsTables(true);
    }
    return await op();
  }
}

function resolvePayloadFromInput(input: PagePayloadInput, existingRow?: any): {
  heroConfig: Record<string, any>;
  sections: any[];
  seo: Record<string, any>;
} {
  const existingDraft = (existingRow?.draftData as any) || {};
  const fallbackHero = existingDraft.heroConfig ?? existingRow?.heroConfig ?? {};
  const fallbackSections = existingDraft.sections ?? existingRow?.sections ?? [];
  const fallbackSeo = existingDraft.seo ?? existingRow?.seo ?? {};

  const sanitized = normalizeJsonField(
    sanitizeCmsPagePayload({
      heroConfig: input.heroConfig !== undefined ? input.heroConfig : fallbackHero,
      sections: input.sections !== undefined ? input.sections : fallbackSections,
      seo: input.seo !== undefined ? input.seo : fallbackSeo,
    }),
    { heroConfig: {}, sections: [], seo: {} }
  );

  return {
    heroConfig:
      sanitized.heroConfig && typeof sanitized.heroConfig === 'object' && !Array.isArray(sanitized.heroConfig)
        ? sanitized.heroConfig
        : {},
    sections: Array.isArray(sanitized.sections) ? sanitized.sections : [],
    seo:
      sanitized.seo && typeof sanitized.seo === 'object' && !Array.isArray(sanitized.seo)
        ? sanitized.seo
        : {},
  };
}

/**
 * Ensures core public page groups exist in `page_contents` without overwriting existing user edits.
 */
export async function ensureCoreCmsPagesExist(force = false): Promise<void> {
  const nowMs = Date.now();
  if (!force && nowMs - lastCorePagesEnsuredAt < 30_000) return;

  await withPageSchemaRetry(async () => {
    await db.delete(pageContents).where(eq(pageContents.slug, 'manage')).catch(() => {});

    for (const cp of ALL_PUBLIC_PAGE_TEMPLATES) {
      const existing = await db
        .select({
          id: pageContents.id,
          sections: pageContents.sections,
          version: pageContents.version,
          pageGroup: pageContents.pageGroup,
        })
        .from(pageContents)
        .where(eq(pageContents.slug, cp.slug))
        .limit(1);

      const payload = sanitizeCmsPagePayload({
        heroConfig: cp.heroConfig,
        sections: cp.sections,
        seo: cp.seo,
      });

      if (existing.length === 0) {
        await db
          .insert(pageContents)
          .values({
            slug: cp.slug,
            title: cp.title,
            pageGroup: cp.group,
            status: 'PUBLISHED',
            reviewStatus: 'NOT_REVIEWED',
            heroConfig: payload.heroConfig || cp.heroConfig,
            sections: Array.isArray(payload.sections) ? payload.sections : cp.sections,
            seo: payload.seo || cp.seo,
            draftData: payload,
            publishedData: payload,
            version: 1,
            lastSavedBy: 'System Initializer',
            publishedAt: new Date(),
          })
          .onConflictDoNothing();
      } else {
        const row = existing[0];
        const hasEmptySections = !Array.isArray(row.sections) || row.sections.length === 0;
        if (hasEmptySections && (row.version ?? 1) === 1 && cp.sections.length > 0) {
          await db
            .update(pageContents)
            .set({
              pageGroup: row.pageGroup || cp.group,
              sections: Array.isArray(payload.sections) ? payload.sections : cp.sections,
              draftData: payload,
              publishedData: payload,
            })
            .where(eq(pageContents.id, row.id));
        } else if (!row.pageGroup) {
          await db
            .update(pageContents)
            .set({ pageGroup: cp.group })
            .where(and(eq(pageContents.slug, cp.slug), isNull(pageContents.pageGroup)));
        }
      }
    }
    lastCorePagesEnsuredAt = Date.now();
  });
}

/**
 * Concurrency-safe, serverless-safe due-schedule processor.
 * Uses PostgreSQL row-level locking (`FOR UPDATE SKIP LOCKED`) inside transactions
 * so concurrent cold-start requests cannot double-publish the same scheduled item.
 */
export async function processDueCmsSchedules(): Promise<void> {
  const nowMs = Date.now();
  if (nowMs - lastScheduleSweepAt < 15_000) return;
  lastScheduleSweepAt = nowMs;

  if (!hasActiveDatabase()) return;

  try {
    await ensureCmsTables();
    const activePool = getOrInitPool();
    if (!activePool) return;
    const now = new Date();

    // 1. Auto-publish due scheduled CMS pages atomically with FOR UPDATE SKIP LOCKED
    const duePageSlugs = await db
      .select({ id: pageContents.id, slug: pageContents.slug })
      .from(pageContents)
      .where(and(eq(pageContents.status, 'SCHEDULED'), lte(pageContents.scheduledPublishAt, now)));

    for (const candidate of duePageSlugs) {
      const client = await activePool.connect();
      try {
        await client.query('BEGIN');
        const lockRes = await client.query(
          `SELECT * FROM page_contents
           WHERE id = $1 AND status = 'SCHEDULED' AND scheduled_publish_at <= NOW()
           LIMIT 1 FOR UPDATE SKIP LOCKED`,
          [candidate.id]
        );
        if (lockRes.rows.length === 0) {
          await client.query('ROLLBACK');
          continue;
        }
        const row = lockRes.rows[0];
        const rawDraft = row.draft_data || {
          heroConfig: row.hero_config,
          sections: row.sections,
          seo: row.seo,
        };
        const sanitized = normalizeJsonField(sanitizeCmsPagePayload(rawDraft), {
          heroConfig: {},
          sections: [],
          seo: {},
        });
        const nextVersion = Number(row.version || 1) + 1;
        const actor = row.last_saved_by || 'System Scheduler';

        await client.query(
          `UPDATE page_contents
           SET hero_config = $1::json,
               sections = $2::json,
               seo = $3::json,
               published_data = $4::json,
               draft_data = $4::json,
               status = 'PUBLISHED',
               version = $5,
               published_at = $6,
               scheduled_publish_at = NULL,
               last_publish_error = NULL,
               updated_at = $6
           WHERE id = $7`,
          [
            JSON.stringify(sanitized.heroConfig ?? row.hero_config ?? {}),
            JSON.stringify(Array.isArray(sanitized.sections) ? sanitized.sections : row.sections ?? []),
            JSON.stringify(sanitized.seo ?? row.seo ?? {}),
            JSON.stringify(sanitized),
            nextVersion,
            now,
            row.id,
          ]
        );

        await client.query(
          `INSERT INTO page_content_revisions
           (page_slug, version, title, snapshot_data, change_summary, author, status, action_type, published_at, is_published, created_at)
           VALUES ($1, $2, $3, $4::json, $5, $6, 'PUBLISHED', 'AUTO_PUBLISH', $7, true, $7)`,
          [
            row.slug,
            nextVersion,
            `${row.title} - Scheduled v${nextVersion}`,
            JSON.stringify(sanitized),
            'Automatically published on schedule',
            actor,
            now,
          ]
        );

        await client.query(
          `INSERT INTO publication_history
           (target_type, target_slug, target_title, action, from_status, to_status, version, success, performed_by, details, created_at)
           VALUES ('page', $1, $2, 'AUTO_PUBLISH', 'SCHEDULED', 'PUBLISHED', $3, true, 'System Scheduler', $4, $5)`,
          [row.slug, row.title, nextVersion, `Scheduled publication executed for /${row.slug}`, now]
        );

        await client.query('COMMIT');
      } catch (err: any) {
        await client.query('ROLLBACK').catch(() => {});
        await db
          .update(pageContents)
          .set({ lastPublishError: err?.message || 'Scheduled publish error', updatedAt: now })
          .where(eq(pageContents.id, candidate.id))
          .catch(() => {});
        await db
          .insert(publicationHistory)
          .values({
            targetType: 'page',
            targetSlug: candidate.slug,
            targetTitle: candidate.slug,
            action: 'FAIL',
            fromStatus: 'SCHEDULED',
            toStatus: 'SCHEDULED',
            success: false,
            errorMessage: err?.message || 'Auto-publish failure',
            performedBy: 'System Scheduler',
          })
          .catch(() => {});
      } finally {
        client.release();
      }
    }

    // 2. Auto-publish scheduled Legal Documents
    const dueLegal = await db
      .select()
      .from(legalDocuments)
      .where(and(eq(legalDocuments.status, 'SCHEDULED'), lte(legalDocuments.scheduledPublishAt, now)));

    for (const doc of dueLegal) {
      const draft = (doc.draftData as any) || {
        title: doc.title,
        docType: doc.docType,
        summary: doc.summary,
        contentHtml: doc.contentHtml,
        effectiveDate: doc.effectiveDate,
        lastUpdatedDate: doc.lastUpdatedDate,
      };
      const cleanHtml = sanitizeRichHtml(draft.contentHtml || doc.contentHtml);
      const nextVersion = (doc.version || 1) + 1;
      const publishedPayload = { ...draft, contentHtml: cleanHtml };

      await db.transaction(async (tx) => {
        await tx
          .update(legalDocuments)
          .set({
            contentHtml: cleanHtml,
            publishedData: publishedPayload,
            draftData: publishedPayload,
            status: 'PUBLISHED',
            version: nextVersion,
            publishedAt: now,
            scheduledPublishAt: null,
            updatedAt: now,
          })
          .where(eq(legalDocuments.id, doc.id));

        await tx.insert(legalDocumentRevisions).values({
          legalSlug: doc.slug,
          version: nextVersion,
          title: doc.title,
          snapshotData: publishedPayload,
          changeSummary: 'Scheduled legal document publish',
          author: doc.updatedBy || 'System Scheduler',
          isPublished: true,
        });

        await tx.insert(publicationHistory).values({
          targetType: 'legal',
          targetSlug: doc.slug,
          targetTitle: doc.title,
          action: 'AUTO_PUBLISH',
          fromStatus: 'SCHEDULED',
          toStatus: 'PUBLISHED',
          version: nextVersion,
          success: true,
          performedBy: 'System Scheduler',
        });
      });
    }

    // 3. Maintenance windows: activate SCHEDULED when startAt <= now; complete ACTIVE when endAt <= now
    await db
      .update(maintenanceSchedules)
      .set({ status: 'ACTIVE', updatedAt: now })
      .where(and(eq(maintenanceSchedules.status, 'SCHEDULED'), lte(maintenanceSchedules.startAt, now)));

    await db
      .update(maintenanceSchedules)
      .set({ status: 'COMPLETED', updatedAt: now })
      .where(and(eq(maintenanceSchedules.status, 'ACTIVE'), lte(maintenanceSchedules.endAt, now)));

    // 4. Visitor announcements: auto-activate publishAt <= now and auto-deactivate expireAt <= now
    await db
      .update(visitorAnnouncements)
      .set({ active: true, updatedAt: now })
      .where(
        and(
          eq(visitorAnnouncements.active, false),
          lte(visitorAnnouncements.publishAt, now),
          or(isNull(visitorAnnouncements.expireAt), gte(visitorAnnouncements.expireAt, now))
        )
      );

    await db
      .update(visitorAnnouncements)
      .set({ active: false, updatedAt: now })
      .where(and(eq(visitorAnnouncements.active, true), lte(visitorAnnouncements.expireAt, now)));
  } catch (err: any) {
    console.warn('[CMS_SCHEDULER_SWEEP_WARN]', err?.message || err);
  }
}

export async function getAllManagedPages(filters?: {
  pageGroup?: string;
  status?: string;
  search?: string;
  publishedOnly?: boolean;
}) {
  await processDueCmsSchedules();
  await ensureCoreCmsPagesExist();

  const rows = await withPageSchemaRetry<any[]>(() =>
    db.select().from(pageContents).orderBy(pageContents.id, pageContents.slug)
  );

  return rows.filter((p) => {
    if (filters?.publishedOnly && p.status !== 'PUBLISHED') return false;
    if (filters?.pageGroup && p.pageGroup !== filters.pageGroup) return false;
    if (filters?.status && p.status !== filters.status) return false;
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      const hit =
        p.slug.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        (p.pageGroup || '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });
}

export async function getPagesByGroup(pageGroup: string) {
  return getAllManagedPages({ pageGroup });
}

export async function getPagesByStatus(status: string) {
  return getAllManagedPages({ status });
}

export async function getPageBySlug(
  slug: string,
  options?: { mode?: 'live' | 'draft'; autoSeedTemplate?: boolean }
) {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) return null;

  await processDueCmsSchedules();

  return withPageSchemaRetry(async () => {
    let rows = await db.select().from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);

    if (rows.length === 0 && options?.autoSeedTemplate !== false) {
      const template = ALL_PUBLIC_PAGE_TEMPLATES.find((t) => t.slug === cleanSlug);
      if (template) {
        const payload = sanitizeCmsPagePayload({
          heroConfig: template.heroConfig,
          sections: template.sections,
          seo: template.seo,
        });
        const inserted = await db
          .insert(pageContents)
          .values({
            slug: template.slug,
            title: template.title,
            pageGroup: template.group,
            status: 'PUBLISHED',
            reviewStatus: 'NOT_REVIEWED',
            heroConfig: payload.heroConfig || template.heroConfig,
            sections: Array.isArray(payload.sections) ? payload.sections : template.sections,
            seo: payload.seo || template.seo,
            draftData: payload,
            publishedData: payload,
            version: 1,
            lastSavedBy: 'MADECC System Auto-Initializer',
            publishedAt: new Date(),
            updatedAt: new Date(),
          })
          .onConflictDoNothing()
          .returning();

        rows =
          inserted.length > 0
            ? inserted
            : await db.select().from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);
      }
    }

    if (rows.length === 0) return null;

    const page = rows[0];
    const mode = options?.mode === 'draft' ? 'draft' : 'live';
    const isHiddenLive =
      mode === 'live' &&
      (page.status === 'UNPUBLISHED' ||
        page.status === 'ARCHIVED' ||
        (page.status !== 'PUBLISHED' && !page.publishedData));

    const fallbackPayload = {
      heroConfig: page.heroConfig || {},
      sections: Array.isArray(page.sections) ? page.sections : [],
      seo: page.seo || {},
    };

    const pageData =
      mode === 'draft'
        ? (page.draftData as any) || (page.publishedData as any) || fallbackPayload
        : (page.publishedData as any) || fallbackPayload;

    return {
      page,
      unpublished: isHiddenLive,
      heroConfig: pageData?.heroConfig || page.heroConfig || {},
      sections: Array.isArray(pageData?.sections)
        ? pageData.sections
        : Array.isArray(page.sections)
          ? page.sections
          : [],
      seo: pageData?.seo || page.seo || {},
    };
  });
}

export async function getDraftContent(slug: string) {
  return getPageBySlug(slug, { mode: 'draft', autoSeedTemplate: true });
}

export async function getPublishedContent(slug: string) {
  const result = await getPageBySlug(slug, { mode: 'live', autoSeedTemplate: true });
  if (!result || result.unpublished) return null;
  return result;
}

export async function getPageSeoMetadata(slug: string) {
  const res = await getPageBySlug(slug, { mode: 'live', autoSeedTemplate: true });
  if (!res) return null;
  return {
    slug: res.page.slug,
    title: res.page.title,
    status: res.page.status,
    seo: res.seo,
  };
}

export async function getPageRevisions(slug: string) {
  return withPageSchemaRetry(() =>
    db
      .select()
      .from(pageContentRevisions)
      .where(eq(pageContentRevisions.pageSlug, slug))
      .orderBy(desc(pageContentRevisions.createdAt))
  );
}

export async function getScheduledContent() {
  await processDueCmsSchedules();
  return withPageSchemaRetry(() =>
    db
      .select()
      .from(pageContents)
      .where(eq(pageContents.status, 'SCHEDULED'))
      .orderBy(pageContents.scheduledPublishAt)
  );
}

export async function getEditorialReviewRecords() {
  return withPageSchemaRetry(() =>
    db.select().from(contentReviews).orderBy(desc(contentReviews.updatedAt)).limit(100)
  );
}

export async function createPage(
  input: { slug: string; title: string; pageGroup?: string; heroConfig?: any; sections?: any[]; seo?: any },
  actor: string
) {
  const cleanSlug = String(input.slug || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const cleanTitle = String(input.title || '').trim();
  if (!cleanSlug || !cleanTitle || cleanSlug === 'manage') {
    throw new PageContentServiceError('Valid slug and title are required.', 400, 'INVALID_PAGE_INPUT');
  }

  return withPageSchemaRetry(async () => {
    const existing = await db.select({ id: pageContents.id }).from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);
    if (existing.length > 0) {
      throw new PageContentServiceError(`Page slug "${cleanSlug}" already exists.`, 409, 'DUPLICATE_SLUG');
    }

    const payload = resolvePayloadFromInput({
      heroConfig: input.heroConfig || { title: cleanTitle, subtitle: '' },
      sections: Array.isArray(input.sections) ? input.sections : [],
      seo: input.seo || { seoTitle: `${cleanTitle} | MADECC GROUP`, metaDescription: '', robotsIndex: true },
    });

    const created = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(pageContents)
        .values({
          slug: cleanSlug,
          title: cleanTitle,
          pageGroup: input.pageGroup || 'custom',
          status: 'DRAFT',
          reviewStatus: 'NOT_REVIEWED',
          heroConfig: payload.heroConfig,
          sections: payload.sections,
          seo: payload.seo,
          draftData: payload,
          version: 1,
          lastSavedBy: actor,
        })
        .returning();

      await tx.insert(publicationHistory).values({
        targetType: 'page',
        targetSlug: cleanSlug,
        targetTitle: cleanTitle,
        action: 'DRAFT_SAVE',
        fromStatus: 'NONE',
        toStatus: 'DRAFT',
        version: 1,
        success: true,
        performedBy: actor,
        details: `Created new page /${cleanSlug}`,
      });

      return inserted[0];
    });

    await recordPublishingOperation({
      moduleType: 'page',
      entityId: created.id,
      entitySlug: cleanSlug,
      entityTitle: cleanTitle,
      action: 'CREATE_DRAFT',
      status: 'DRAFT',
      fromStatus: 'NONE',
      performedBy: actor,
    }).catch(() => {});

    return created;
  });
}

export async function savePageDraft(slug: string, input: PagePayloadInput, actor: string, actorEmail?: string) {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) {
    throw new PageContentServiceError('Page slug is required.', 400, 'INVALID_SLUG');
  }

  return withPageSchemaRetry(async () => {
    const existingRows = await db.select().from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);
    const existing = existingRows[0];
    const draftPayload = resolvePayloadFromInput(input, existing);
    const now = new Date();
    const resolvedTitle = (input.title && String(input.title).trim()) || existing?.title || cleanSlug.toUpperCase();

    const pageRecord = await db.transaction(async (tx) => {
      let record: any;
      if (existing) {
        const updated = await tx
          .update(pageContents)
          .set({
            title: resolvedTitle,
            ...(input.pageGroup ? { pageGroup: input.pageGroup } : {}),
            draftData: draftPayload,
            // Preserve PUBLISHED live status while storing unpublished edits safely in draftData
            status: existing.status === 'PUBLISHED' ? 'PUBLISHED' : existing.status || 'DRAFT',
            lastSavedBy: actor,
            updatedAt: now,
          })
          .where(eq(pageContents.id, existing.id))
          .returning();
        record = updated[0];
      } else {
        const inserted = await tx
          .insert(pageContents)
          .values({
            slug: cleanSlug,
            title: resolvedTitle,
            pageGroup: input.pageGroup || 'public',
            status: 'DRAFT',
            reviewStatus: 'NOT_REVIEWED',
            heroConfig: draftPayload.heroConfig,
            sections: draftPayload.sections,
            seo: draftPayload.seo,
            draftData: draftPayload,
            version: 1,
            lastSavedBy: actor,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        record = inserted[0];
      }

      await tx.insert(cmsActivityLogs).values({
        module: 'PAGE_BUILDER',
        action: 'DRAFT_SAVE',
        recordId: String(record.id),
        recordTitle: `Page: ${record.title} (${cleanSlug})`,
        performedBy: actorEmail || actor,
        details: `Saved draft for page ${cleanSlug}`,
      });

      return record;
    });

    await recordPublishingOperation({
      moduleType: 'page',
      entityId: pageRecord.id,
      entitySlug: cleanSlug,
      entityTitle: pageRecord.title,
      action: 'SAVE_DRAFT',
      status: 'DRAFT',
      fromStatus: existing?.status || 'NONE',
      performedBy: actorEmail || actor,
    }).catch(() => {});

    return pageRecord;
  });
}

export async function publishPage(slug: string, input: PagePayloadInput, actor: string, actorEmail?: string) {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) {
    throw new PageContentServiceError('Page slug is required.', 400, 'INVALID_SLUG');
  }

  return withPageSchemaRetry(async () => {
    const existingRows = await db.select().from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);
    if (existingRows.length === 0) {
      throw new PageContentServiceError(`Page "${cleanSlug}" not found to publish`, 404, 'PAGE_NOT_FOUND');
    }

    const currentPage = existingRows[0];
    const publishPayload = resolvePayloadFromInput(input, currentPage);
    const newVersion = (currentPage.version || 1) + 1;
    const now = new Date();
    const finalTitle = (input.title && String(input.title).trim()) || currentPage.title;
    const summary = input.changeSummary || `Published version ${newVersion} via CMS Admin`;

    const updatedPage = await db.transaction(async (tx) => {
      const updated = await tx
        .update(pageContents)
        .set({
          title: finalTitle,
          heroConfig: publishPayload.heroConfig,
          sections: publishPayload.sections,
          seo: publishPayload.seo,
          publishedData: publishPayload,
          draftData: publishPayload,
          status: 'PUBLISHED',
          version: newVersion,
          lastSavedBy: actor,
          lastPublishError: null,
          publishedAt: now,
          scheduledPublishAt: null,
          archivedAt: null,
          updatedAt: now,
        })
        .where(eq(pageContents.id, currentPage.id))
        .returning();

      await tx.insert(pageContentRevisions).values({
        pageSlug: cleanSlug,
        version: newVersion,
        title: `${finalTitle} - Version ${newVersion}`,
        snapshotData: publishPayload,
        changeSummary: summary,
        author: actor,
        status: 'PUBLISHED',
        actionType: 'PUBLISH',
        publishedAt: now,
        isPublished: true,
        createdAt: now,
      });

      await tx.insert(publicationHistory).values({
        targetType: 'page',
        targetSlug: cleanSlug,
        targetTitle: finalTitle,
        action: 'PUBLISH',
        fromStatus: currentPage.status || 'DRAFT',
        toStatus: 'PUBLISHED',
        version: newVersion,
        success: true,
        performedBy: actor,
        details: summary,
      });

      await tx.insert(cmsActivityLogs).values({
        module: 'PAGE_BUILDER',
        action: 'PUBLISH',
        recordId: String(currentPage.id),
        recordTitle: `Page: ${finalTitle} (${cleanSlug}) v${newVersion}`,
        performedBy: actorEmail || actor,
        details: `Published live version ${newVersion} with ${publishPayload.sections.length} sections`,
      });

      return updated[0];
    });

    await recordPublishingOperation({
      moduleType: 'page',
      entityId: currentPage.id,
      entitySlug: cleanSlug,
      entityTitle: finalTitle,
      action: 'PUBLISH',
      status: 'PUBLISHED_TO_DATABASE',
      fromStatus: currentPage.status || 'DRAFT',
      requiresDeploy: false,
      performedBy: actorEmail || actor,
    }).catch(() => {});

    return { page: updatedPage, version: newVersion };
  });
}

export async function transitionPageWorkflow(
  slug: string,
  action: PageWorkflowAction,
  options: PageWorkflowOptions,
  actor: string,
  actorEmail?: string
) {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) {
    throw new PageContentServiceError('Page slug is required.', 400, 'INVALID_SLUG');
  }

  return withPageSchemaRetry(async () => {
    const rows = await db.select().from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);
    if (rows.length === 0) {
      throw new PageContentServiceError(`Page "${cleanSlug}" not found.`, 404, 'PAGE_NOT_FOUND');
    }

    const page = rows[0];
    const now = new Date();
    const fromStatus = page.status;
    const rawDraft = resolvePayloadFromInput(
      options.payload && typeof options.payload === 'object' ? options.payload : {},
      page
    );

    if (action === 'schedule') {
      const schedDate = parseOptionalTimestamp(options.scheduledPublishAt);
      if (!schedDate) {
        await db.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'FAIL',
          fromStatus,
          toStatus: fromStatus,
          success: false,
          errorMessage: 'Valid future scheduledPublishAt timestamp is required.',
          performedBy: actor,
        });
        throw new PageContentServiceError('Valid scheduledPublishAt timestamp is required.', 400, 'INVALID_SCHEDULE_DATE');
      }
      const expDate = parseOptionalTimestamp(options.expiresAt) || page.expiresAt;

      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({
            status: 'SCHEDULED',
            draftData: rawDraft,
            scheduledPublishAt: schedDate,
            expiresAt: expDate,
            lastSavedBy: actor,
            lastPublishError: null,
            updatedAt: now,
          })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'SCHEDULE',
          fromStatus,
          toStatus: 'SCHEDULED',
          version: page.version,
          scheduledFor: schedDate,
          success: true,
          performedBy: actor,
          details: options.changeSummary || `Scheduled publication for ${schedDate.toISOString()}`,
        });

        return upd[0];
      });

      return { page: updatedPage, version: updatedPage.version };
    }

    if (action === 'submit-review') {
      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({
            status: 'PENDING_REVIEW',
            reviewStatus: 'REVIEW_REQUIRED',
            draftData: rawDraft,
            lastSavedBy: actor,
            updatedAt: now,
          })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'SUBMIT_REVIEW',
          fromStatus,
          toStatus: 'PENDING_REVIEW',
          version: page.version,
          success: true,
          performedBy: actor,
          details: options.approvalNotes || 'Submitted for editorial & factual review',
        });
        return upd[0];
      });
      return { page: updatedPage, version: updatedPage.version };
    }

    if (action === 'approve') {
      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({
            status: 'APPROVED',
            reviewStatus: 'APPROVED_BY_ADMIN',
            approvalNotes: options.approvalNotes || 'Approved by authorized administrator',
            approvedBy: actor,
            approvedAt: now,
            draftData: rawDraft,
            updatedAt: now,
          })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'APPROVE',
          fromStatus,
          toStatus: 'APPROVED',
          version: page.version,
          success: true,
          performedBy: actor,
          details: options.approvalNotes || 'Approved for live publication',
        });
        return upd[0];
      });
      return { page: updatedPage, version: updatedPage.version };
    }

    if (action === 'publish' || action === 'republish') {
      const nextVersion = (page.version || 1) + 1;
      const summary = options.changeSummary || `${action === 'republish' ? 'Republished' : 'Published'} v${nextVersion}`;
      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({
            heroConfig: rawDraft.heroConfig,
            sections: rawDraft.sections,
            seo: rawDraft.seo,
            draftData: rawDraft,
            publishedData: rawDraft,
            status: 'PUBLISHED',
            version: nextVersion,
            publishedAt: now,
            scheduledPublishAt: null,
            archivedAt: null,
            lastSavedBy: actor,
            lastPublishError: null,
            updatedAt: now,
          })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(pageContentRevisions).values({
          pageSlug: cleanSlug,
          version: nextVersion,
          title: `${page.title} - v${nextVersion}`,
          snapshotData: rawDraft,
          changeSummary: summary,
          author: actor,
          status: 'PUBLISHED',
          actionType: action.toUpperCase(),
          publishedAt: now,
          isPublished: true,
        });

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: action.toUpperCase(),
          fromStatus,
          toStatus: 'PUBLISHED',
          version: nextVersion,
          success: true,
          performedBy: actor,
          details: summary,
        });

        await tx.insert(cmsActivityLogs).values({
          module: 'PUBLISHING_CENTRE',
          action: action.toUpperCase(),
          recordId: String(page.id),
          recordTitle: `${page.title} (/${cleanSlug}) v${nextVersion}`,
          performedBy: actorEmail || actor,
          details: summary,
        });

        return upd[0];
      });

      await recordPublishingOperation({
        moduleType: 'page',
        entityId: page.id,
        entitySlug: cleanSlug,
        entityTitle: page.title,
        action: action.toUpperCase(),
        status: 'PUBLISHED_TO_DATABASE',
        fromStatus,
        requiresDeploy: false,
        performedBy: actorEmail || actor,
      }).catch(() => {});

      return { page: updatedPage, version: nextVersion };
    }

    if (action === 'unpublish') {
      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({ status: 'UNPUBLISHED', lastSavedBy: actor, updatedAt: now })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'UNPUBLISH',
          fromStatus,
          toStatus: 'UNPUBLISHED',
          version: page.version,
          success: true,
          performedBy: actor,
        });

        await tx.insert(cmsActivityLogs).values({
          module: 'PAGE_BUILDER',
          action: 'UNPUBLISH',
          recordId: String(page.id),
          recordTitle: `Page: ${page.title} (${cleanSlug})`,
          performedBy: actorEmail || actor,
          details: `Unpublished page ${cleanSlug}`,
        });

        return upd[0];
      });

      await recordPublishingOperation({
        moduleType: 'page',
        entityId: page.id,
        entitySlug: cleanSlug,
        entityTitle: page.title,
        action: 'UNPUBLISH',
        status: 'DRAFT',
        fromStatus,
        performedBy: actorEmail || actor,
      }).catch(() => {});

      return { page: updatedPage, version: updatedPage.version };
    }

    if (action === 'archive') {
      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({ status: 'ARCHIVED', archivedAt: now, lastSavedBy: actor, updatedAt: now })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'ARCHIVE',
          fromStatus,
          toStatus: 'ARCHIVED',
          version: page.version,
          success: true,
          performedBy: actor,
        });
        return upd[0];
      });
      return { page: updatedPage, version: updatedPage.version };
    }

    if (action === 'restore') {
      const updatedPage = await db.transaction(async (tx) => {
        const upd = await tx
          .update(pageContents)
          .set({ status: 'DRAFT', archivedAt: null, lastSavedBy: actor, updatedAt: now })
          .where(eq(pageContents.id, page.id))
          .returning();

        await tx.insert(publicationHistory).values({
          targetType: 'page',
          targetSlug: cleanSlug,
          targetTitle: page.title,
          action: 'RESTORE',
          fromStatus,
          toStatus: 'DRAFT',
          version: page.version,
          success: true,
          performedBy: actor,
        });
        return upd[0];
      });
      return { page: updatedPage, version: updatedPage.version };
    }

    throw new PageContentServiceError(`Unsupported workflow action "${action}".`, 400, 'INVALID_WORKFLOW_ACTION');
  });
}

export async function restorePageRevision(slug: string, revisionId: number, actor: string, actorEmail?: string) {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug || !Number.isSafeInteger(revisionId) || revisionId <= 0) {
    throw new PageContentServiceError('Valid page slug and revisionId are required.', 400, 'INVALID_REVISION_REQUEST');
  }

  return withPageSchemaRetry(async () => {
    const rev = await db
      .select()
      .from(pageContentRevisions)
      .where(and(eq(pageContentRevisions.id, revisionId), eq(pageContentRevisions.pageSlug, cleanSlug)))
      .limit(1);

    if (rev.length === 0) {
      throw new PageContentServiceError('Revision not found', 404, 'REVISION_NOT_FOUND');
    }

    const rawSnapshot = rev[0].snapshotData as any;
    if (!rawSnapshot) {
      throw new PageContentServiceError('Selected revision has no snapshot data', 400, 'EMPTY_REVISION_SNAPSHOT');
    }

    const existingRows = await db.select().from(pageContents).where(eq(pageContents.slug, cleanSlug)).limit(1);
    if (existingRows.length === 0) {
      throw new PageContentServiceError(`Page "${cleanSlug}" not found`, 404, 'PAGE_NOT_FOUND');
    }
    const existing = existingRows[0];
    const cleanSnapshot = normalizeJsonField(sanitizeCmsPagePayload(rawSnapshot), {
      heroConfig: {},
      sections: [],
      seo: {},
    });
    const now = new Date();

    const updatedPage = await db.transaction(async (tx) => {
      // Preserve live publishedData if currently PUBLISHED; load restored snapshot cleanly into draftData
      const nextStatus = existing.publishedData && existing.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
      const updated = await tx
        .update(pageContents)
        .set({
          draftData: cleanSnapshot,
          status: nextStatus,
          lastSavedBy: actor,
          updatedAt: now,
        })
        .where(eq(pageContents.id, existing.id))
        .returning();

      await tx.insert(publicationHistory).values({
        targetType: 'page',
        targetSlug: cleanSlug,
        targetTitle: existing.title,
        action: 'RESTORE_REVISION',
        fromStatus: existing.status,
        toStatus: nextStatus,
        version: existing.version,
        success: true,
        performedBy: actor,
        details: `Restored v${rev[0].version} snapshot (#${revisionId}) into active draft`,
      });

      await tx.insert(cmsActivityLogs).values({
        module: 'PAGE_BUILDER',
        action: 'RESTORE_REVISION',
        recordId: String(revisionId),
        recordTitle: `Page: ${cleanSlug} restored to revision #${revisionId} (v${rev[0].version})`,
        performedBy: actorEmail || actor,
        details: `Restored snapshot from ${new Date(rev[0].createdAt).toISOString()} into draft`,
      });

      return updated[0];
    });

    return { page: updatedPage, restoredRevision: rev[0] };
  });
}

export async function syncPageSeoPatch(
  slug: string,
  seoPatch: Record<string, any>,
  actor: string
): Promise<boolean> {
  return withPageSchemaRetry(async () => {
    const existing = await db
      .select({ id: pageContents.id, seo: pageContents.seo, draftData: pageContents.draftData, publishedData: pageContents.publishedData })
      .from(pageContents)
      .where(eq(pageContents.slug, slug))
      .limit(1);

    if (existing.length === 0) return false;

    const prevSeo = normalizeJsonField<Record<string, any>>(existing[0].seo, {});
    const mergedSeo = {
      ...prevSeo,
      ...seoPatch,
    };

    const nextDraft = existing[0].draftData && typeof existing[0].draftData === 'object'
      ? { ...(existing[0].draftData as any), seo: mergedSeo }
      : undefined;
    const nextPublished = existing[0].publishedData && typeof existing[0].publishedData === 'object'
      ? { ...(existing[0].publishedData as any), seo: mergedSeo }
      : undefined;

    await db
      .update(pageContents)
      .set({
        seo: mergedSeo,
        ...(nextDraft ? { draftData: nextDraft } : {}),
        ...(nextPublished ? { publishedData: nextPublished } : {}),
        lastSavedBy: actor,
        updatedAt: new Date(),
      })
      .where(eq(pageContents.id, existing[0].id));

    return true;
  });
}

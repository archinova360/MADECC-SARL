import { asc, eq } from 'drizzle-orm';
import { db, getDatabaseConnectionString } from '../db/index.ts';
import {
  siteSettings,
  heroBanners,
  pageContents,
  projects,
  blogPosts,
  services,
  salesProducts,
  teamMembers,
  galleryItems,
  businessDivisions,
  divisionServices,
  sustainabilityContent,
  sustainabilityInitiatives,
  socialImpactProjects,
  cmsActivityLogs,
} from '../db/schema.ts';
import {
  ROOT_MEDIA_CONFIG,
  buildGenericSlotCandidates,
  isLegacyPlaceholderOrBrokenUrl,
  resolveFirstExistingPublicUrl,
  slugifyMediaKey,
} from '../db/rootMediaConfig.ts';
import { importProjectAssetToMediaLibrary, scanProjectMediaAssets } from './projectMediaService.ts';

export interface RootMediaSyncChange {
  table: string;
  recordId: number | string;
  recordLabel: string;
  field: string;
  previousValue: string | null;
  nextValue: string;
  applied: boolean;
}

export interface RootMediaSyncTableSummary {
  table: string;
  checked: number;
  updated: number;
  skippedReason?: string;
}

export interface RootMediaSyncReport {
  success: boolean;
  databaseConnected: boolean;
  dryRun: boolean;
  triggeredBy: string;
  message: string;
  scannedPublicFiles: number;
  publicFolders: Array<{ folder: string; count: number }>;
  mediaLibraryNewlyRegistered: number;
  mediaLibraryAlreadyRegistered: number;
  totalUpdated: number;
  tables: RootMediaSyncTableSummary[];
  changes: RootMediaSyncChange[];
  ranAt: string;
}

export interface RootMediaSyncOptions {
  dryRun?: boolean;
  triggeredBy?: string;
  includeMediaLibrary?: boolean;
}

function shouldAdoptLocalMedia(
  currentValue: string | null | undefined,
  matchedLocalUrl: string | null,
  opts?: { onlyIfMissingOrPlaceholder?: boolean }
): boolean {
  if (!matchedLocalUrl) return false;
  const current = String(currentValue || '').trim();
  if (current === matchedLocalUrl) return false;
  if (opts?.onlyIfMissingOrPlaceholder) {
    return isLegacyPlaceholderOrBrokenUrl(current);
  }
  return true;
}

function findKeywordMatch<T extends { keywords: string[] }>(
  items: T[],
  haystack: string
): T | undefined {
  const lower = haystack.toLowerCase();
  return items.find((entry) => entry.keywords.some((kw) => lower.includes(kw.toLowerCase())));
}

export async function syncRootMediaToDatabase(
  options: RootMediaSyncOptions = {}
): Promise<RootMediaSyncReport> {
  const dryRun = Boolean(options.dryRun);
  const triggeredBy = options.triggeredBy || 'System Sync';
  const includeMediaLibrary = options.includeMediaLibrary !== false;
  const ranAt = new Date().toISOString();

  // Always scan disk public/ folders first (works even if DATABASE_URL is absent)
  const scanned = await scanProjectMediaAssets().catch(() => ({
    assets: [],
    folders: [],
    total: 0,
    registeredCount: 0,
  }));

  const publicAssetsOnly = scanned.assets.filter((a) => !a.folder.startsWith('uploads'));
  const publicFolderCounts = scanned.folders.filter((f) => !f.folder.startsWith('uploads'));

  if (!getDatabaseConnectionString()) {
    return {
      success: false,
      databaseConnected: false,
      dryRun,
      triggeredBy,
      message:
        'PostgreSQL DATABASE_URL is not configured in this environment. Scanned local public/ assets successfully; connect DATABASE_URL (local .env or live host) and run npm run sync:media or use Admin Media Library -> Sync Root Media.',
      scannedPublicFiles: publicAssetsOnly.length,
      publicFolders: publicFolderCounts,
      mediaLibraryNewlyRegistered: 0,
      mediaLibraryAlreadyRegistered: 0,
      totalUpdated: 0,
      tables: [],
      changes: [],
      ranAt,
    };
  }

  const tables: RootMediaSyncTableSummary[] = [];
  const changes: RootMediaSyncChange[] = [];
  let mediaLibraryNewlyRegistered = 0;
  let mediaLibraryAlreadyRegistered = 0;

  // 1. Register local public/ files in media_library (idempotent)
  if (includeMediaLibrary) {
    for (const asset of publicAssetsOnly) {
      if (asset.isRegistered) {
        mediaLibraryAlreadyRegistered += 1;
        continue;
      }
      if (dryRun) {
        mediaLibraryNewlyRegistered += 1;
        changes.push({
          table: 'media_library',
          recordId: asset.relativePath,
          recordLabel: asset.filename,
          field: 'fileUrl',
          previousValue: null,
          nextValue: asset.fileUrl,
          applied: false,
        });
      } else {
        try {
          const imported = await importProjectAssetToMediaLibrary(
            {
              relativePath: asset.relativePath,
              fileUrl: asset.fileUrl,
              folder: asset.folder,
              category: asset.folder.includes('images')
                ? 'Project Images'
                : asset.folder.includes('videos')
                  ? 'Project Videos'
                  : 'Project Assets',
            },
            { email: triggeredBy }
          );
          if (imported.created) {
            mediaLibraryNewlyRegistered += 1;
            changes.push({
              table: 'media_library',
              recordId: imported.media.id,
              recordLabel: imported.media.title,
              field: 'fileUrl',
              previousValue: null,
              nextValue: asset.fileUrl,
              applied: true,
            });
          } else {
            mediaLibraryAlreadyRegistered += 1;
          }
        } catch (err: any) {
          console.warn('[ROOT_MEDIA_SYNC] media_library import skipped:', asset.fileUrl, err?.message || err);
        }
      }
    }
  }

  const recordChange = (change: Omit<RootMediaSyncChange, 'applied'>) => {
    changes.push({ ...change, applied: !dryRun });
  };

  // 2. site_settings (logo, favicon, globalSeo.ogImage)
  try {
    const rows = await db.select().from(siteSettings).orderBy(asc(siteSettings.id));
    let updatedCount = 0;
    const explicitLogo = resolveFirstExistingPublicUrl(
      ROOT_MEDIA_CONFIG.siteSettings.explicitLogoCandidates,
      'image'
    );
    const defaultLogo = resolveFirstExistingPublicUrl(
      ROOT_MEDIA_CONFIG.siteSettings.defaultBrandLogoCandidates,
      'image'
    );
    const faviconCandidate = resolveFirstExistingPublicUrl(
      ROOT_MEDIA_CONFIG.siteSettings.faviconCandidates,
      'image'
    );
    const ogCandidate = resolveFirstExistingPublicUrl(
      ROOT_MEDIA_CONFIG.siteSettings.ogImageCandidates,
      'image'
    );

    for (const row of rows) {
      const updatePayload: Record<string, any> = {};
      const nextLogo = explicitLogo
        ? explicitLogo
        : isLegacyPlaceholderOrBrokenUrl(row.logoUrl)
          ? defaultLogo
          : null;

      if (shouldAdoptLocalMedia(row.logoUrl, nextLogo)) {
        updatePayload.logoUrl = nextLogo;
        recordChange({
          table: 'site_settings',
          recordId: row.id,
          recordLabel: row.siteName || 'Global Site Settings',
          field: 'logoUrl',
          previousValue: row.logoUrl || null,
          nextValue: nextLogo!,
        });
      }

      if (faviconCandidate && isLegacyPlaceholderOrBrokenUrl(row.faviconUrl) && row.faviconUrl !== faviconCandidate) {
        updatePayload.faviconUrl = faviconCandidate;
        recordChange({
          table: 'site_settings',
          recordId: row.id,
          recordLabel: row.siteName || 'Global Site Settings',
          field: 'faviconUrl',
          previousValue: row.faviconUrl || null,
          nextValue: faviconCandidate,
        });
      }

      if (ogCandidate) {
        const currentSeo = (row.globalSeo && typeof row.globalSeo === 'object' ? row.globalSeo : {}) as Record<string, any>;
        const currentOg = typeof currentSeo.ogImage === 'string' ? currentSeo.ogImage : null;
        if (shouldAdoptLocalMedia(currentOg, ogCandidate, { onlyIfMissingOrPlaceholder: !currentOg || isLegacyPlaceholderOrBrokenUrl(currentOg) })) {
          updatePayload.globalSeo = { ...currentSeo, ogImage: ogCandidate };
          recordChange({
            table: 'site_settings',
            recordId: row.id,
            recordLabel: row.siteName || 'Global Site Settings',
            field: 'globalSeo.ogImage',
            previousValue: currentOg,
            nextValue: ogCandidate,
          });
        }
      }

      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          updatePayload.updatedAt = new Date();
          await db.update(siteSettings).set(updatePayload).where(eq(siteSettings.id, row.id));
        }
      }
    }
    tables.push({ table: 'site_settings', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'site_settings', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 3. hero_banners
  try {
    const rows = await db.select().from(heroBanners).orderBy(asc(heroBanners.displayOrder), asc(heroBanners.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const orderNum = row.displayOrder && row.displayOrder > 0 ? row.displayOrder : i + 1;
      const spec = ROOT_MEDIA_CONFIG.heroBannersByOrder[orderNum];
      const slugKey = slugifyMediaKey(row.title);
      const imageCandidates = [
        ...(spec?.image || []),
        `/images/hero/hero-${orderNum}.jpg`,
        `/images/hero-${orderNum}.jpg`,
        ...(slugKey ? [`/images/hero/${slugKey}.jpg`] : []),
      ];
      const videoCandidates = [
        ...(spec?.video || []),
        `/videos/hero-${orderNum}.mp4`,
        `/videos/hero/hero-${orderNum}.mp4`,
        `/assets/hero-${orderNum}.mp4`,
        ...(slugKey ? [`/videos/hero/${slugKey}.mp4`] : []),
      ];

      const matchedImage = resolveFirstExistingPublicUrl(imageCandidates, 'image');
      const matchedVideo = resolveFirstExistingPublicUrl(videoCandidates, 'video');
      const updatePayload: Record<string, any> = {};

      if (shouldAdoptLocalMedia(row.imageUrl, matchedImage)) {
        updatePayload.imageUrl = matchedImage;
        recordChange({
          table: 'hero_banners',
          recordId: row.id,
          recordLabel: row.title,
          field: 'imageUrl',
          previousValue: row.imageUrl || null,
          nextValue: matchedImage!,
        });
      }
      if (shouldAdoptLocalMedia(row.videoUrl, matchedVideo)) {
        updatePayload.videoUrl = matchedVideo;
        recordChange({
          table: 'hero_banners',
          recordId: row.id,
          recordLabel: row.title,
          field: 'videoUrl',
          previousValue: row.videoUrl || null,
          nextValue: matchedVideo!,
        });
      }

      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          await db.update(heroBanners).set(updatePayload).where(eq(heroBanners.id, row.id));
        }
      }
    }
    tables.push({ table: 'hero_banners', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'hero_banners', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 4. page_contents (heroConfig, sections, seo + draftData/publishedData snapshots)
  try {
    const rows = await db.select().from(pageContents).orderBy(asc(pageContents.id));
    let updatedCount = 0;

    for (const row of rows) {
      const slug = String(row.slug || '').trim();
      const spec = ROOT_MEDIA_CONFIG.pagesBySlug[slug];
      const heroImageCandidates = [
        ...(spec?.heroImage || []),
        `/images/pages/${slug}-hero.jpg`,
        `/images/${slug}-hero.jpg`,
      ];
      const heroVideoCandidates = [
        ...(spec?.heroVideo || []),
        `/videos/pages/${slug}-hero.mp4`,
        `/videos/${slug}-hero.mp4`,
      ];
      const mobileCandidates = [
        ...(spec?.mobileImage || []),
        `/images/pages/${slug}-mobile.jpg`,
        `/images/${slug}-mobile.jpg`,
      ];
      const ogCandidates = [
        ...(spec?.ogImage || []),
        `/images/pages/${slug}-og.jpg`,
      ];

      const matchedHeroImg = resolveFirstExistingPublicUrl(heroImageCandidates, 'image');
      const matchedHeroVid = resolveFirstExistingPublicUrl(heroVideoCandidates, 'video');
      const matchedMobileImg = resolveFirstExistingPublicUrl(mobileCandidates, 'image');
      const matchedOg = resolveFirstExistingPublicUrl(ogCandidates, 'image');

      let pageMutated = false;

      const patchHeroObj = (heroObj: any, snapshotLabel: string) => {
        if (!heroObj || typeof heroObj !== 'object') return heroObj;
        const copy = { ...heroObj };
        let changed = false;

        if (shouldAdoptLocalMedia(copy.imageUrl, matchedHeroImg)) {
          if (snapshotLabel === 'live') {
            recordChange({
              table: 'page_contents',
              recordId: row.id,
              recordLabel: `page:${slug}`,
              field: 'heroConfig.imageUrl',
              previousValue: copy.imageUrl || null,
              nextValue: matchedHeroImg!,
            });
          }
          copy.imageUrl = matchedHeroImg;
          changed = true;
        }
        if (shouldAdoptLocalMedia(copy.posterUrl, matchedHeroImg)) {
          if (snapshotLabel === 'live' && copy.posterUrl !== matchedHeroImg) {
            recordChange({
              table: 'page_contents',
              recordId: row.id,
              recordLabel: `page:${slug}`,
              field: 'heroConfig.posterUrl',
              previousValue: copy.posterUrl || null,
              nextValue: matchedHeroImg!,
            });
          }
          copy.posterUrl = matchedHeroImg;
          changed = true;
        }
        if (shouldAdoptLocalMedia(copy.videoUrl, matchedHeroVid)) {
          if (snapshotLabel === 'live') {
            recordChange({
              table: 'page_contents',
              recordId: row.id,
              recordLabel: `page:${slug}`,
              field: 'heroConfig.videoUrl',
              previousValue: copy.videoUrl || null,
              nextValue: matchedHeroVid!,
            });
          }
          copy.videoUrl = matchedHeroVid;
          changed = true;
        }
        if (shouldAdoptLocalMedia(copy.mobileImageUrl, matchedMobileImg)) {
          if (snapshotLabel === 'live') {
            recordChange({
              table: 'page_contents',
              recordId: row.id,
              recordLabel: `page:${slug}`,
              field: 'heroConfig.mobileImageUrl',
              previousValue: copy.mobileImageUrl || null,
              nextValue: matchedMobileImg!,
            });
          }
          copy.mobileImageUrl = matchedMobileImg;
          changed = true;
        }
        if (changed) pageMutated = true;
        return changed ? copy : heroObj;
      };

      const patchSectionsArr = (sectionsArr: any, snapshotLabel: string) => {
        if (!Array.isArray(sectionsArr)) return sectionsArr;
        let arrChanged = false;
        const nextArr = sectionsArr.map((sec: any) => {
          if (!sec || typeof sec !== 'object') return sec;
          const secId = String(sec.id || '').trim();
          const secSpecCandidates = [
            ...(spec?.sectionMedia?.[secId] || []),
            ...(secId ? [`/images/pages/${slug}-${secId}.jpg`] : []),
          ];
          const matchedSecMedia = resolveFirstExistingPublicUrl(secSpecCandidates, 'image');
          if (shouldAdoptLocalMedia(sec.mediaUrl, matchedSecMedia)) {
            if (snapshotLabel === 'live') {
              recordChange({
                table: 'page_contents',
                recordId: row.id,
                recordLabel: `page:${slug}`,
                field: `sections[${secId}].mediaUrl`,
                previousValue: sec.mediaUrl || null,
                nextValue: matchedSecMedia!,
              });
            }
            arrChanged = true;
            pageMutated = true;
            return { ...sec, mediaUrl: matchedSecMedia };
          }
          return sec;
        });
        return arrChanged ? nextArr : sectionsArr;
      };

      const patchSeoObj = (seoObj: any, snapshotLabel: string) => {
        if (!seoObj || typeof seoObj !== 'object') return seoObj;
        if (!matchedOg) return seoObj;
        const currentOg = typeof seoObj.ogImage === 'string' ? seoObj.ogImage : null;
        if (shouldAdoptLocalMedia(currentOg, matchedOg, { onlyIfMissingOrPlaceholder: !currentOg || isLegacyPlaceholderOrBrokenUrl(currentOg) })) {
          if (snapshotLabel === 'live') {
            recordChange({
              table: 'page_contents',
              recordId: row.id,
              recordLabel: `page:${slug}`,
              field: 'seo.ogImage',
              previousValue: currentOg,
              nextValue: matchedOg,
            });
          }
          pageMutated = true;
          return { ...seoObj, ogImage: matchedOg };
        }
        return seoObj;
      };

      const nextHeroConfig = patchHeroObj(row.heroConfig, 'live');
      const nextSections = patchSectionsArr(row.sections, 'live');
      const nextSeo = patchSeoObj(row.seo, 'live');

      let nextPublishedData = row.publishedData as Record<string, any> | null;
      if (nextPublishedData && typeof nextPublishedData === 'object') {
        nextPublishedData = {
          ...nextPublishedData,
          heroConfig: patchHeroObj(nextPublishedData.heroConfig, 'published'),
          sections: patchSectionsArr(nextPublishedData.sections, 'published'),
          seo: patchSeoObj(nextPublishedData.seo, 'published'),
        };
      }

      let nextDraftData = row.draftData as Record<string, any> | null;
      if (nextDraftData && typeof nextDraftData === 'object') {
        nextDraftData = {
          ...nextDraftData,
          heroConfig: patchHeroObj(nextDraftData.heroConfig, 'draft'),
          sections: patchSectionsArr(nextDraftData.sections, 'draft'),
          seo: patchSeoObj(nextDraftData.seo, 'draft'),
        };
      }

      if (pageMutated) {
        updatedCount += 1;
        if (!dryRun) {
          await db
            .update(pageContents)
            .set({
              heroConfig: nextHeroConfig,
              sections: nextSections,
              seo: nextSeo,
              ...(nextPublishedData ? { publishedData: nextPublishedData } : {}),
              ...(nextDraftData ? { draftData: nextDraftData } : {}),
              updatedAt: new Date(),
            })
            .where(eq(pageContents.id, row.id));
        }
      }
    }
    tables.push({ table: 'page_contents', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'page_contents', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 5. projects
  try {
    const rows = await db.select().from(projects).orderBy(asc(projects.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const kwMatch = findKeywordMatch(ROOT_MEDIA_CONFIG.projectsByKeyword, row.title || '');
      const matchedImage = resolveFirstExistingPublicUrl(
        [
          ...(kwMatch?.image || []),
          ...buildGenericSlotCandidates('projects', row.title, i + 1, 'image'),
        ],
        'image'
      );
      const matchedVideo = resolveFirstExistingPublicUrl(
        [
          ...(kwMatch?.video || []),
          ...buildGenericSlotCandidates('projects', row.title, i + 1, 'video'),
        ],
        'video'
      );
      const updatePayload: Record<string, any> = {};
      if (shouldAdoptLocalMedia(row.image, matchedImage)) {
        updatePayload.image = matchedImage;
        recordChange({
          table: 'projects',
          recordId: row.id,
          recordLabel: row.title,
          field: 'image',
          previousValue: row.image || null,
          nextValue: matchedImage!,
        });
      }
      if (shouldAdoptLocalMedia(row.videoUrl, matchedVideo)) {
        updatePayload.videoUrl = matchedVideo;
        recordChange({
          table: 'projects',
          recordId: row.id,
          recordLabel: row.title,
          field: 'videoUrl',
          previousValue: row.videoUrl || null,
          nextValue: matchedVideo!,
        });
      }
      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          await db.update(projects).set(updatePayload).where(eq(projects.id, row.id));
        }
      }
    }
    tables.push({ table: 'projects', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'projects', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 6. blog_posts
  try {
    const rows = await db.select().from(blogPosts).orderBy(asc(blogPosts.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const kwMatch = findKeywordMatch(ROOT_MEDIA_CONFIG.blogByKeyword, row.title || '');
      const matchedImage = resolveFirstExistingPublicUrl(
        [
          ...(kwMatch?.image || []),
          ...buildGenericSlotCandidates('blog', row.title, i + 1, 'image'),
        ],
        'image'
      );
      const matchedVideo = resolveFirstExistingPublicUrl(
        [
          ...(kwMatch?.video || []),
          ...buildGenericSlotCandidates('blog', row.title, i + 1, 'video'),
        ],
        'video'
      );
      const updatePayload: Record<string, any> = {};
      if (shouldAdoptLocalMedia(row.image, matchedImage)) {
        updatePayload.image = matchedImage;
        recordChange({
          table: 'blog_posts',
          recordId: row.id,
          recordLabel: row.title,
          field: 'image',
          previousValue: row.image || null,
          nextValue: matchedImage!,
        });
      }
      if (shouldAdoptLocalMedia(row.videoUrl, matchedVideo)) {
        updatePayload.videoUrl = matchedVideo;
        recordChange({
          table: 'blog_posts',
          recordId: row.id,
          recordLabel: row.title,
          field: 'videoUrl',
          previousValue: row.videoUrl || null,
          nextValue: matchedVideo!,
        });
      }
      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          await db.update(blogPosts).set(updatePayload).where(eq(blogPosts.id, row.id));
        }
      }
    }
    tables.push({ table: 'blog_posts', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'blog_posts', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 7. services
  try {
    const rows = await db.select().from(services).orderBy(asc(services.displayOrder), asc(services.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const slugKey = slugifyMediaKey(row.slug || row.name);
      const spec = ROOT_MEDIA_CONFIG.servicesBySlugOrOrder[slugKey];
      const orderNum = row.displayOrder && row.displayOrder > 0 ? row.displayOrder : i + 1;
      const matchedImage = resolveFirstExistingPublicUrl(
        [
          ...(spec?.image || []),
          ...buildGenericSlotCandidates('services', row.slug || row.name, orderNum, 'image'),
        ],
        'image'
      );
      const updatePayload: Record<string, any> = {};
      if (shouldAdoptLocalMedia(row.coverImage, matchedImage)) {
        updatePayload.coverImage = matchedImage;
        recordChange({
          table: 'services',
          recordId: row.id,
          recordLabel: row.name,
          field: 'coverImage',
          previousValue: row.coverImage || null,
          nextValue: matchedImage!,
        });
      }
      if (matchedImage && isLegacyPlaceholderOrBrokenUrl(row.socialImage) && row.socialImage !== matchedImage) {
        updatePayload.socialImage = matchedImage;
        recordChange({
          table: 'services',
          recordId: row.id,
          recordLabel: row.name,
          field: 'socialImage',
          previousValue: row.socialImage || null,
          nextValue: matchedImage,
        });
      }
      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          updatePayload.updatedAt = new Date();
          await db.update(services).set(updatePayload).where(eq(services.id, row.id));
        }
      }
    }
    tables.push({ table: 'services', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'services', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 8. sales_products (KRR Bookstore)
  try {
    const rows = await db.select().from(salesProducts).orderBy(asc(salesProducts.displayOrder), asc(salesProducts.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const spec =
        ROOT_MEDIA_CONFIG.salesBySkuOrSlug[String(row.sku || '').toUpperCase()] ||
        ROOT_MEDIA_CONFIG.salesBySkuOrSlug[String(row.slug || '')];
      const orderNum = row.displayOrder && row.displayOrder > 0 ? row.displayOrder : i + 1;
      const skuLower = slugifyMediaKey(row.sku);

      const matchedCover = resolveFirstExistingPublicUrl(
        [
          ...(spec?.coverImage || []),
          ...(skuLower ? [`/images/store/${skuLower}.jpg`] : []),
          ...buildGenericSlotCandidates('store', row.slug || row.title, orderNum, 'image'),
        ],
        'image'
      );
      const matchedPreview = resolveFirstExistingPublicUrl(
        [
          ...(spec?.previewPdf || []),
          ...(skuLower ? [`/assets/store/${skuLower}-preview.pdf`, `/assets/${skuLower}-preview.pdf`] : []),
          `/assets/${slugifyMediaKey(row.slug)}-preview.pdf`,
        ],
        'document'
      );
      const matchedDigital = resolveFirstExistingPublicUrl(
        [
          ...(spec?.digitalPdf || []),
          ...(skuLower ? [`/assets/store/${skuLower}.pdf`] : []),
        ],
        'document'
      );

      const updatePayload: Record<string, any> = {};
      if (shouldAdoptLocalMedia(row.coverImage, matchedCover)) {
        updatePayload.coverImage = matchedCover;
        recordChange({
          table: 'sales_products',
          recordId: row.id,
          recordLabel: row.title,
          field: 'coverImage',
          previousValue: row.coverImage || null,
          nextValue: matchedCover!,
        });
      }
      if (shouldAdoptLocalMedia(row.previewPdfUrl, matchedPreview)) {
        updatePayload.previewPdfUrl = matchedPreview;
        recordChange({
          table: 'sales_products',
          recordId: row.id,
          recordLabel: row.title,
          field: 'previewPdfUrl',
          previousValue: row.previewPdfUrl || null,
          nextValue: matchedPreview!,
        });
      }
      if (shouldAdoptLocalMedia(row.digitalFileUrl, matchedDigital)) {
        updatePayload.digitalFileUrl = matchedDigital;
        recordChange({
          table: 'sales_products',
          recordId: row.id,
          recordLabel: row.title,
          field: 'digitalFileUrl',
          previousValue: row.digitalFileUrl || null,
          nextValue: matchedDigital!,
        });
      }
      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          updatePayload.updatedAt = new Date();
          await db.update(salesProducts).set(updatePayload).where(eq(salesProducts.id, row.id));
        }
      }
    }
    tables.push({ table: 'sales_products', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'sales_products', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 9. team_members
  try {
    const rows = await db.select().from(teamMembers).orderBy(asc(teamMembers.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const hay = `${row.name || ''} ${row.email || ''}`;
      const kwMatch = findKeywordMatch(ROOT_MEDIA_CONFIG.teamByEmailOrIndex, hay);
      const matchedImage = resolveFirstExistingPublicUrl(
        [
          ...(kwMatch?.image || []),
          ...buildGenericSlotCandidates('team', row.name, i + 1, 'image'),
        ],
        'image'
      );
      if (shouldAdoptLocalMedia(row.image, matchedImage)) {
        updatedCount += 1;
        recordChange({
          table: 'team_members',
          recordId: row.id,
          recordLabel: row.name,
          field: 'image',
          previousValue: row.image || null,
          nextValue: matchedImage!,
        });
        if (!dryRun) {
          await db.update(teamMembers).set({ image: matchedImage! }).where(eq(teamMembers.id, row.id));
        }
      }
    }
    tables.push({ table: 'team_members', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'team_members', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 10. gallery_items
  try {
    const rows = await db.select().from(galleryItems).orderBy(asc(galleryItems.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const matchedImage = resolveFirstExistingPublicUrl(
        buildGenericSlotCandidates('gallery', row.title, i + 1, 'image'),
        'image'
      );
      const matchedVideo = resolveFirstExistingPublicUrl(
        buildGenericSlotCandidates('gallery', row.title, i + 1, 'video'),
        'video'
      );
      const updatePayload: Record<string, any> = {};
      if (shouldAdoptLocalMedia(row.imageUrl, matchedImage)) {
        updatePayload.imageUrl = matchedImage;
        recordChange({
          table: 'gallery_items',
          recordId: row.id,
          recordLabel: row.title,
          field: 'imageUrl',
          previousValue: row.imageUrl || null,
          nextValue: matchedImage!,
        });
      }
      if (shouldAdoptLocalMedia(row.videoUrl, matchedVideo)) {
        updatePayload.videoUrl = matchedVideo;
        recordChange({
          table: 'gallery_items',
          recordId: row.id,
          recordLabel: row.title,
          field: 'videoUrl',
          previousValue: row.videoUrl || null,
          nextValue: matchedVideo!,
        });
      }
      if (Object.keys(updatePayload).length > 0) {
        updatedCount += 1;
        if (!dryRun) {
          await db.update(galleryItems).set(updatePayload).where(eq(galleryItems.id, row.id));
        }
      }
    }
    tables.push({ table: 'gallery_items', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'gallery_items', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 11. business_divisions & division_services
  try {
    const rows = await db
      .select()
      .from(businessDivisions)
      .orderBy(asc(businessDivisions.displayOrder), asc(businessDivisions.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const spec =
        ROOT_MEDIA_CONFIG.divisionsByCodeOrSlug[String(row.code || '').toUpperCase()] ||
        ROOT_MEDIA_CONFIG.divisionsByCodeOrSlug[String(row.slug || '')];
      const orderNum = row.displayOrder && row.displayOrder > 0 ? row.displayOrder : i + 1;
      const matchedImage = resolveFirstExistingPublicUrl(
        [
          ...(spec?.image || []),
          ...buildGenericSlotCandidates('divisions', row.slug || row.code || row.name, orderNum, 'image'),
        ],
        'image'
      );
      if (shouldAdoptLocalMedia(row.imageUrl, matchedImage)) {
        updatedCount += 1;
        recordChange({
          table: 'business_divisions',
          recordId: row.id,
          recordLabel: row.name,
          field: 'imageUrl',
          previousValue: row.imageUrl || null,
          nextValue: matchedImage!,
        });
        if (!dryRun) {
          await db
            .update(businessDivisions)
            .set({ imageUrl: matchedImage!, updatedAt: new Date() })
            .where(eq(businessDivisions.id, row.id));
        }
      }
    }
    tables.push({ table: 'business_divisions', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'business_divisions', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  try {
    const rows = await db
      .select()
      .from(divisionServices)
      .orderBy(asc(divisionServices.displayOrder), asc(divisionServices.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const matchedImage = resolveFirstExistingPublicUrl(
        [`/images/divisions/${slugifyMediaKey(row.slug || row.name)}.jpg`],
        'image'
      );
      if (shouldAdoptLocalMedia(row.imageUrl, matchedImage)) {
        updatedCount += 1;
        recordChange({
          table: 'division_services',
          recordId: row.id,
          recordLabel: row.name,
          field: 'imageUrl',
          previousValue: row.imageUrl || null,
          nextValue: matchedImage!,
        });
        if (!dryRun) {
          await db
            .update(divisionServices)
            .set({ imageUrl: matchedImage!, updatedAt: new Date() })
            .where(eq(divisionServices.id, row.id));
        }
      }
    }
    tables.push({ table: 'division_services', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'division_services', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  // 12. sustainability_content, sustainability_initiatives, social_impact_projects
  try {
    const rows = await db.select().from(sustainabilityContent).orderBy(asc(sustainabilityContent.id));
    let updatedCount = 0;
    const matchedHero = resolveFirstExistingPublicUrl(ROOT_MEDIA_CONFIG.sustainability.heroImage, 'image');
    for (const row of rows) {
      if (shouldAdoptLocalMedia(row.heroImage, matchedHero)) {
        updatedCount += 1;
        recordChange({
          table: 'sustainability_content',
          recordId: row.id,
          recordLabel: row.title || 'Sustainability Hero',
          field: 'heroImage',
          previousValue: row.heroImage || null,
          nextValue: matchedHero!,
        });
        if (!dryRun) {
          await db
            .update(sustainabilityContent)
            .set({ heroImage: matchedHero!, updatedAt: new Date() })
            .where(eq(sustainabilityContent.id, row.id));
        }
      }
    }
    tables.push({ table: 'sustainability_content', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'sustainability_content', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  try {
    const rows = await db.select().from(sustainabilityInitiatives).orderBy(asc(sustainabilityInitiatives.displayOrder), asc(sustainabilityInitiatives.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const matched = resolveFirstExistingPublicUrl(
        buildGenericSlotCandidates('sustainability', row.title, i + 1, 'image'),
        'image'
      );
      if (shouldAdoptLocalMedia(row.image, matched)) {
        updatedCount += 1;
        recordChange({
          table: 'sustainability_initiatives',
          recordId: row.id,
          recordLabel: row.title,
          field: 'image',
          previousValue: row.image || null,
          nextValue: matched!,
        });
        if (!dryRun) {
          await db
            .update(sustainabilityInitiatives)
            .set({ image: matched!, updatedAt: new Date() })
            .where(eq(sustainabilityInitiatives.id, row.id));
        }
      }
    }
    tables.push({ table: 'sustainability_initiatives', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'sustainability_initiatives', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  try {
    const rows = await db.select().from(socialImpactProjects).orderBy(asc(socialImpactProjects.displayOrder), asc(socialImpactProjects.id));
    let updatedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const slugKey = slugifyMediaKey(row.title);
      const matched = resolveFirstExistingPublicUrl(
        [
          ...(slugKey ? [`/images/sustainability/${slugKey}.jpg`] : []),
          `/images/sustainability/impact-${i + 1}.jpg`,
        ],
        'image'
      );
      if (shouldAdoptLocalMedia(row.image, matched)) {
        updatedCount += 1;
        recordChange({
          table: 'social_impact_projects',
          recordId: row.id,
          recordLabel: row.title,
          field: 'image',
          previousValue: row.image || null,
          nextValue: matched!,
        });
        if (!dryRun) {
          await db
            .update(socialImpactProjects)
            .set({ image: matched!, updatedAt: new Date() })
            .where(eq(socialImpactProjects.id, row.id));
        }
      }
    }
    tables.push({ table: 'social_impact_projects', checked: rows.length, updated: updatedCount });
  } catch (err: any) {
    tables.push({ table: 'social_impact_projects', checked: 0, updated: 0, skippedReason: err?.message || 'Skipped' });
  }

  const totalUpdated = changes.length;

  if (!dryRun && totalUpdated > 0) {
    await db
      .insert(cmsActivityLogs)
      .values({
        module: 'MEDIA_LIBRARY',
        action: 'ROOT_MEDIA_SYNC',
        recordId: 'root-public',
        recordTitle: `Synced ${totalUpdated} PostgreSQL media links from public/`,
        performedBy: triggeredBy,
        details: `Registered ${mediaLibraryNewlyRegistered} public files; updated ${tables
          .filter((t) => t.updated > 0)
          .map((t) => `${t.table}(${t.updated})`)
          .join(', ')}`,
      })
      .catch(() => {});
  }

  const summaryMsg = dryRun
    ? `Dry-run complete: scanned ${publicAssetsOnly.length} public/ files; found ${totalUpdated} database updates to apply.`
    : `Root media sync complete: scanned ${publicAssetsOnly.length} public/ files, registered ${mediaLibraryNewlyRegistered} new library assets, and updated ${totalUpdated} database media references.`;

  return {
    success: true,
    databaseConnected: true,
    dryRun,
    triggeredBy,
    message: summaryMsg,
    scannedPublicFiles: publicAssetsOnly.length,
    publicFolders: publicFolderCounts,
    mediaLibraryNewlyRegistered,
    mediaLibraryAlreadyRegistered,
    totalUpdated,
    tables,
    changes,
    ranAt,
  };
}

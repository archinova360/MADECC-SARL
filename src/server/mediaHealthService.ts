import fs from 'fs';
import path from 'path';
import { eq, desc } from 'drizzle-orm';
import { db, pool, getOrInitPool } from '../db/index.ts';
import {
  mediaLibrary,
  heroBanners,
  projects,
  blogPosts,
  galleryItems,
  teamMembers,
  salesProducts,
  companyDocuments,
  services,
  sustainabilityContent,
  sustainabilityInitiatives,
  socialImpactProjects,
  businessDivisions,
  realEstateProjects,
  siteSettings,
  pageContents,
} from '../db/schema.ts';
import { validateRemoteHttpsUrlForSsrf, isServerlessRuntime } from './storageService.ts';
import { safeExternalHttpsFetch } from './integrations/ssrfGuard.ts';
import { getMadeccMountedVolumeDir } from './mediaStorageQuotaService.ts';

export type MediaStaticHealthStatus =
  | 'ok_remote'
  | 'warn_local_uploads'
  | 'risk_ephemeral_uploads'
  | 'risk_localhost'
  | 'warn_html_share'
  | 'warn_insecure_http'
  | 'warn_malformed';

export type MediaLiveProbeStatus =
  | 'unverified'
  | 'healthy'
  | 'healthy_local'
  | 'html_share_mismatch'
  | 'broken_http'
  | 'missing_on_server'
  | 'serverless_ephemeral_unreachable'
  | 'blocked_ssrf'
  | 'timeout_or_network_error';

export interface MediaReferenceLocation {
  table: string;
  label: string;
  recordId: number | string;
  recordTitle: string;
  field: string;
  expectedKind: 'image' | 'video' | 'document' | 'any';
  isPublicRecord: boolean;
}

export interface MediaHealthEntry {
  url: string;
  provider: 'cloudinary' | 'supabase' | 'madecc_library' | 'project_public' | 'external_https' | 'local_uploads' | 'localhost' | 'unknown';
  staticStatus: MediaStaticHealthStatus;
  staticReason: string;
  expectedKind: 'image' | 'video' | 'document' | 'any';
  references: MediaReferenceLocation[];
  mediaLibraryId: number | null;
  liveProbe?: {
    status: MediaLiveProbeStatus;
    httpStatus: number | null;
    contentType: string | null;
    latencyMs: number;
    message: string;
    checkedAt: string;
  };
}

export interface MediaHealthReport {
  generatedAt: string;
  runtime: {
    serverless: boolean;
    hasMadeccStorageServer: boolean;
    hasMountedVolume: boolean;
    nodeEnv: string;
  };
  summary: {
    totalUniqueUrls: number;
    totalReferences: number;
    healthyCount: number;
    atRiskCount: number;
    localhostLeakCount: number;
    ephemeralUploadCount: number;
    htmlShareUrlCount: number;
    insecureHttpCount: number;
    malformedCount: number;
    liveVerifiedOkCount: number;
    liveVerifiedBrokenCount: number;
  };
  entries: MediaHealthEntry[];
}

export interface MediaAssignmentTargetOption {
  targetType:
    | 'hero_banner'
    | 'project_cover'
    | 'project_gallery'
    | 'blog_post'
    | 'team_member'
    | 'sales_product'
    | 'company_document'
    | 'service'
    | 'business_division'
    | 'site_settings_logo';
  label: string;
  records: Array<{
    id: number;
    title: string;
    subtitle?: string;
    currentUrl?: string | null;
  }>;
}

function classifyProvider(url: string): MediaHealthEntry['provider'] {
  const lower = url.toLowerCase();
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/i.test(lower)) {
    return 'localhost';
  }
  if (lower.includes('res.cloudinary.com')) return 'cloudinary';
  if (lower.includes('supabase.co/storage')) return 'supabase';
  if (lower.startsWith('/api/media/deliver/')) return 'madecc_library';
  if (lower.startsWith('/uploads/') || lower.startsWith('uploads/')) return 'local_uploads';
  if (lower.startsWith('/images/') || lower.startsWith('/assets/') || lower.startsWith('/screenshots/') || lower.startsWith('/')) {
    return 'project_public';
  }
  if (lower.startsWith('https://') || lower.startsWith('http://')) return 'external_https';
  return 'unknown';
}

function looksLikeHtmlShareUrl(url: string): boolean {
  const lower = url.toLowerCase();
  const hasDirectExt = /\.(jpg|jpeg|png|webp|gif|avif|svg|mp4|webm|mov|m4v|pdf|zip|docx?|xlsx?|mp3|wav)(\?|#|$)/i.test(lower);
  if (hasDirectExt) return false;

  if (
    /^https?:\/\/(www\.)?(kommodo\.ai\/i\/|kommodo\.ai\/v\/|loom\.com\/share\/|drive\.google\.com\/file\/|dropbox\.com\/s\/|photos\.app\.goo\.gl\/|canva\.com\/design\/)/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

function classifyStaticStatus(
  url: string,
  expectedKind: 'image' | 'video' | 'document' | 'any'
): { status: MediaStaticHealthStatus; reason: string } {
  const trimmed = url.trim();
  const lower = trimmed.toLowerCase();

  if (!trimmed || lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/html')) {
    return { status: 'warn_malformed', reason: 'Empty or unsafe URL scheme.' };
  }

  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/i.test(lower)) {
    return {
      status: 'risk_localhost',
      reason: 'Contains a hardcoded localhost URL that will fail for external production visitors on Netlify.',
    };
  }

  if (lower.startsWith('/api/media/deliver/')) {
    return {
      status: 'ok_remote',
      reason: 'Served via central MADECC media delivery router.',
    };
  }

  if (lower.startsWith('/uploads/') || lower.startsWith('uploads/')) {
    const hasStorageNode = Boolean((process.env.MADECC_STORAGE_SERVER_URL || '').trim());
    const hasMountedDir = Boolean(getMadeccMountedVolumeDir());
    if (isServerlessRuntime() && !hasStorageNode && !hasMountedDir) {
      return {
        status: 'risk_ephemeral_uploads',
        reason: 'Relative /uploads/ path on serverless Netlify without MADECC_STORAGE_SERVER_URL will 404 in production.',
      };
    }
    return {
      status: 'warn_local_uploads',
      reason: hasStorageNode
        ? 'Relative /uploads/ path backed by configured MADECC_STORAGE_SERVER_URL.'
        : 'Local /uploads/ path — migrate to Cloudinary/Supabase or configure MADECC_STORAGE_SERVER_URL before deploying to Netlify.',
    };
  }

  if (lower.startsWith('http://')) {
    return {
      status: 'warn_insecure_http',
      reason: 'Plain HTTP URL may be blocked as mixed content on HTTPS production domains.',
    };
  }

  if (expectedKind === 'image' && looksLikeHtmlShareUrl(trimmed)) {
    return {
      status: 'warn_html_share',
      reason: 'Points to a web viewer/share page instead of a direct image asset; requires og:image resolution or direct image URL.',
    };
  }

  if (lower.startsWith('https://')) {
    return {
      status: 'ok_remote',
      reason: 'External HTTPS CDN / direct asset URL.',
    };
  }

  if (lower.startsWith('/')) {
    return {
      status: 'ok_remote',
      reason: 'Static app-relative public asset path.',
    };
  }

  return {
    status: 'warn_malformed',
    reason: 'Missing leading slash or HTTPS protocol.',
  };
}

function collectUrlsFromJsonValue(
  val: any,
  out: Array<{ url: string; field: string; expectedKind: 'image' | 'video' | 'document' | 'any' }>,
  prefix: string,
  depth = 0
): void {
  if (depth > 5 || val === null || val === undefined) return;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('/uploads/') ||
      trimmed.startsWith('/images/') ||
      trimmed.startsWith('/videos/') ||
      trimmed.startsWith('/assets/') ||
      trimmed.startsWith('/screenshots/') ||
      trimmed.startsWith('/logo') ||
      trimmed.startsWith('/api/media/deliver/') ||
      trimmed.startsWith('uploads/')
    ) {
      const lowerKey = prefix.toLowerCase();
      const expectedKind: 'image' | 'video' | 'document' | 'any' =
        lowerKey.includes('video')
          ? 'video'
          : lowerKey.includes('doc') || lowerKey.includes('pdf') || lowerKey.includes('report')
            ? 'document'
            : lowerKey.includes('image') ||
                lowerKey.includes('photo') ||
                lowerKey.includes('render') ||
                lowerKey.includes('logo') ||
                lowerKey.includes('thumbnail') ||
                lowerKey.includes('bg') ||
                lowerKey.includes('poster')
              ? 'image'
              : 'any';
      out.push({ url: trimmed, field: prefix, expectedKind });
    }
    return;
  }
  if (Array.isArray(val)) {
    val.forEach((item, idx) => collectUrlsFromJsonValue(item, out, `${prefix}[${idx}]`, depth + 1));
    return;
  }
  if (typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      collectUrlsFromJsonValue(v, out, `${prefix}.${k}`, depth + 1);
    }
  }
}

export async function auditAllMediaInventory(): Promise<MediaHealthReport> {
  const urlMap = new Map<string, MediaHealthEntry>();
  let totalReferences = 0;

  const registerRef = (
    rawUrl: unknown,
    ref: MediaReferenceLocation,
    mediaLibId: number | null = null
  ) => {
    if (typeof rawUrl !== 'string') return;
    const url = rawUrl.trim();
    if (!url || url.startsWith('data:image/')) return;
    totalReferences += 1;

    const existing = urlMap.get(url);
    if (existing) {
      existing.references.push(ref);
      if (mediaLibId && !existing.mediaLibraryId) {
        existing.mediaLibraryId = mediaLibId;
      }
      return;
    }

    const staticCheck = classifyStaticStatus(url, ref.expectedKind);
    urlMap.set(url, {
      url,
      provider: classifyProvider(url),
      staticStatus: staticCheck.status,
      staticReason: staticCheck.reason,
      expectedKind: ref.expectedKind,
      references: [ref],
      mediaLibraryId: mediaLibId,
    });
  };

  // Safe query helper so optional tables never break audit
  const safeQuery = async (fn: () => Promise<any[]>): Promise<any[]> => {
    try {
      const res = await fn();
      return Array.isArray(res) ? res : [];
    } catch {
      return [];
    }
  };

  const [
    libRows,
    bannerRows,
    projectRows,
    blogRows,
    galleryRows,
    teamRows,
    salesRows,
    docRows,
    serviceRows,
    sustContentRows,
    sustInitRows,
    socialImpactRows,
    divisionRows,
    realEstateRows,
    settingsRows,
    pageRows,
  ] = await Promise.all([
    safeQuery(() => db.select().from(mediaLibrary)),
    safeQuery(() => db.select().from(heroBanners)),
    safeQuery(() => db.select().from(projects)),
    safeQuery(() => db.select().from(blogPosts)),
    safeQuery(() => db.select().from(galleryItems)),
    safeQuery(() => db.select().from(teamMembers)),
    safeQuery(() => db.select().from(salesProducts)),
    safeQuery(() => db.select().from(companyDocuments)),
    safeQuery(() => db.select().from(services)),
    safeQuery(() => db.select().from(sustainabilityContent)),
    safeQuery(() => db.select().from(sustainabilityInitiatives)),
    safeQuery(() => db.select().from(socialImpactProjects)),
    safeQuery(() => db.select().from(businessDivisions)),
    safeQuery(() => db.select().from(realEstateProjects)),
    safeQuery(() => db.select().from(siteSettings)),
    safeQuery(() => db.select().from(pageContents)),
  ]);

  for (const row of libRows) {
    if (row.status === 'ARCHIVED') continue;
    const kind: MediaReferenceLocation['expectedKind'] =
      row.fileType === 'video' ? 'video' : row.fileType === 'document' ? 'document' : 'image';
    registerRef(
      row.fileUrl,
      {
        table: 'media_library',
        label: 'Media Library',
        recordId: row.id,
        recordTitle: row.title,
        field: 'fileUrl',
        expectedKind: kind,
        isPublicRecord: row.isPublic !== false,
      },
      row.id
    );
    if (row.thumbnailUrl) {
      registerRef(
        row.thumbnailUrl,
        {
          table: 'media_library',
          label: 'Media Library',
          recordId: row.id,
          recordTitle: row.title,
          field: 'thumbnailUrl',
          expectedKind: 'image',
          isPublicRecord: row.isPublic !== false,
        },
        row.id
      );
    }
  }

  for (const row of bannerRows) {
    registerRef(row.imageUrl, {
      table: 'hero_banners',
      label: 'Hero Banner',
      recordId: row.id,
      recordTitle: row.title,
      field: 'imageUrl',
      expectedKind: 'image',
      isPublicRecord: row.active,
    });
    if (row.videoUrl) {
      registerRef(row.videoUrl, {
        table: 'hero_banners',
        label: 'Hero Banner',
        recordId: row.id,
        recordTitle: row.title,
        field: 'videoUrl',
        expectedKind: 'video',
        isPublicRecord: row.active,
      });
    }
  }

  for (const row of projectRows) {
    const pub = row.publishStatus === 'PUBLISHED';
    registerRef(row.image, {
      table: 'projects',
      label: 'Engineering Project',
      recordId: row.id,
      recordTitle: row.title,
      field: 'image',
      expectedKind: 'image',
      isPublicRecord: pub,
    });
    if (row.videoUrl) {
      registerRef(row.videoUrl, {
        table: 'projects',
        label: 'Engineering Project',
        recordId: row.id,
        recordTitle: row.title,
        field: 'videoUrl',
        expectedKind: 'video',
        isPublicRecord: pub,
      });
    }
    if (Array.isArray(row.galleryImages)) {
      row.galleryImages.forEach((imgUrl, idx) => {
        registerRef(imgUrl, {
          table: 'projects',
          label: 'Engineering Project',
          recordId: row.id,
          recordTitle: row.title,
          field: `galleryImages[${idx}]`,
          expectedKind: 'image',
          isPublicRecord: pub,
        });
      });
    }
  }

  for (const row of blogRows) {
    const pub = row.status === 'PUBLISHED';
    registerRef(row.image, {
      table: 'blog_posts',
      label: 'Insight / Blog Post',
      recordId: row.id,
      recordTitle: row.title,
      field: 'image',
      expectedKind: 'image',
      isPublicRecord: pub,
    });
    if (row.videoUrl) {
      registerRef(row.videoUrl, {
        table: 'blog_posts',
        label: 'Insight / Blog Post',
        recordId: row.id,
        recordTitle: row.title,
        field: 'videoUrl',
        expectedKind: 'video',
        isPublicRecord: pub,
      });
    }
  }

  for (const row of galleryRows) {
    registerRef(row.imageUrl, {
      table: 'gallery_items',
      label: 'Site Gallery',
      recordId: row.id,
      recordTitle: row.title,
      field: 'imageUrl',
      expectedKind: 'image',
      isPublicRecord: true,
    });
    if (row.videoUrl) {
      registerRef(row.videoUrl, {
        table: 'gallery_items',
        label: 'Site Gallery',
        recordId: row.id,
        recordTitle: row.title,
        field: 'videoUrl',
        expectedKind: 'video',
        isPublicRecord: true,
      });
    }
  }

  for (const row of teamRows) {
    if (row.image) {
      registerRef(row.image, {
        table: 'team_members',
        label: 'Team Member',
        recordId: row.id,
        recordTitle: row.name,
        field: 'image',
        expectedKind: 'image',
        isPublicRecord: true,
      });
    }
  }

  for (const row of salesRows) {
    const pub = row.status === 'PUBLISHED';
    registerRef(row.coverImage, {
      table: 'sales_products',
      label: 'Bookshop Product',
      recordId: row.id,
      recordTitle: row.title,
      field: 'coverImage',
      expectedKind: 'image',
      isPublicRecord: pub,
    });
    if (row.previewPdfUrl) {
      registerRef(row.previewPdfUrl, {
        table: 'sales_products',
        label: 'Bookshop Product',
        recordId: row.id,
        recordTitle: row.title,
        field: 'previewPdfUrl',
        expectedKind: 'document',
        isPublicRecord: pub,
      });
    }
    if (row.digitalFileUrl) {
      registerRef(row.digitalFileUrl, {
        table: 'sales_products',
        label: 'Bookshop Product',
        recordId: row.id,
        recordTitle: row.title,
        field: 'digitalFileUrl',
        expectedKind: 'document',
        isPublicRecord: false,
      });
    }
  }

  for (const row of docRows) {
    registerRef(row.fileUrl, {
      table: 'company_documents',
      label: 'Company Document',
      recordId: row.id,
      recordTitle: row.title,
      field: 'fileUrl',
      expectedKind: 'document',
      isPublicRecord: true,
    });
  }

  for (const row of serviceRows) {
    const pub = row.status === 'PUBLISHED';
    if (row.coverImage) {
      registerRef(row.coverImage, {
        table: 'services',
        label: 'Engineering Service',
        recordId: row.id,
        recordTitle: row.name,
        field: 'coverImage',
        expectedKind: 'image',
        isPublicRecord: pub,
      });
    }
    if (row.socialImage) {
      registerRef(row.socialImage, {
        table: 'services',
        label: 'Engineering Service',
        recordId: row.id,
        recordTitle: row.name,
        field: 'socialImage',
        expectedKind: 'image',
        isPublicRecord: pub,
      });
    }
  }

  for (const row of sustContentRows) {
    if (row.heroImage) {
      registerRef(row.heroImage, {
        table: 'sustainability_content',
        label: 'Sustainability Hero',
        recordId: row.id,
        recordTitle: row.title,
        field: 'heroImage',
        expectedKind: 'image',
        isPublicRecord: row.status === 'PUBLISHED',
      });
    }
  }

  for (const row of sustInitRows) {
    if (row.image) {
      registerRef(row.image, {
        table: 'sustainability_initiatives',
        label: 'ESG Initiative',
        recordId: row.id,
        recordTitle: row.title,
        field: 'image',
        expectedKind: 'image',
        isPublicRecord: row.status === 'PUBLISHED',
      });
    }
  }

  for (const row of socialImpactRows) {
    if (row.image) {
      registerRef(row.image, {
        table: 'social_impact_projects',
        label: 'Social Impact Project',
        recordId: row.id,
        recordTitle: row.title,
        field: 'image',
        expectedKind: 'image',
        isPublicRecord: row.status === 'PUBLISHED',
      });
    }
  }

  for (const row of divisionRows) {
    if (row.imageUrl) {
      registerRef(row.imageUrl, {
        table: 'business_divisions',
        label: 'Business Division',
        recordId: row.id,
        recordTitle: row.name,
        field: 'imageUrl',
        expectedKind: 'image',
        isPublicRecord: row.publishStatus === 'PUBLISHED',
      });
    }
  }

  for (const row of realEstateRows) {
    const extracted: Array<{ url: string; field: string; expectedKind: 'image' | 'video' | 'document' | 'any' }> = [];
    collectUrlsFromJsonValue(row.photographsJson, extracted, 'photographsJson');
    collectUrlsFromJsonValue(row.rendersJson, extracted, 'rendersJson');
    for (const item of extracted) {
      registerRef(item.url, {
        table: 'real_estate_projects',
        label: 'Real Estate Pipeline',
        recordId: row.id,
        recordTitle: row.name,
        field: item.field,
        expectedKind: item.expectedKind,
        isPublicRecord: row.publishStatus === 'PUBLISHED',
      });
    }
  }

  for (const row of settingsRows) {
    if (row.logoUrl) {
      registerRef(row.logoUrl, {
        table: 'site_settings',
        label: 'Site Branding',
        recordId: row.id,
        recordTitle: row.siteName,
        field: 'logoUrl',
        expectedKind: 'image',
        isPublicRecord: true,
      });
    }
    if (row.faviconUrl) {
      registerRef(row.faviconUrl, {
        table: 'site_settings',
        label: 'Site Branding',
        recordId: row.id,
        recordTitle: row.siteName,
        field: 'faviconUrl',
        expectedKind: 'image',
        isPublicRecord: true,
      });
    }
  }

  for (const row of pageRows) {
    const extracted: Array<{ url: string; field: string; expectedKind: 'image' | 'video' | 'document' | 'any' }> = [];
    collectUrlsFromJsonValue(row.heroConfig, extracted, 'heroConfig');
    collectUrlsFromJsonValue(row.sections, extracted, 'sections');
    for (const item of extracted) {
      registerRef(item.url, {
        table: 'page_contents',
        label: `CMS Page (${row.slug})`,
        recordId: row.id,
        recordTitle: row.title,
        field: item.field,
        expectedKind: item.expectedKind,
        isPublicRecord: row.status === 'PUBLISHED',
      });
    }
  }

  const entries = Array.from(urlMap.values()).sort((a, b) => {
    const priority = (s: MediaStaticHealthStatus) =>
      s === 'risk_localhost'
        ? 0
        : s === 'risk_ephemeral_uploads'
          ? 1
          : s === 'warn_html_share'
            ? 2
            : s === 'warn_insecure_http'
              ? 3
              : s === 'warn_local_uploads'
                ? 4
                : s === 'warn_malformed'
                  ? 5
                  : 6;
    return priority(a.staticStatus) - priority(b.staticStatus);
  });

  const healthyCount = entries.filter((e) => e.staticStatus === 'ok_remote').length;
  const localhostLeakCount = entries.filter((e) => e.staticStatus === 'risk_localhost').length;
  const ephemeralUploadCount = entries.filter((e) => e.staticStatus === 'risk_ephemeral_uploads').length;
  const htmlShareUrlCount = entries.filter((e) => e.staticStatus === 'warn_html_share').length;
  const insecureHttpCount = entries.filter((e) => e.staticStatus === 'warn_insecure_http').length;
  const malformedCount = entries.filter((e) => e.staticStatus === 'warn_malformed').length;
  const atRiskCount = entries.length - healthyCount;

  return {
    generatedAt: new Date().toISOString(),
    runtime: {
      serverless: isServerlessRuntime(),
      hasMadeccStorageServer: Boolean((process.env.MADECC_STORAGE_SERVER_URL || '').trim()),
      hasMountedVolume: Boolean(getMadeccMountedVolumeDir()),
      nodeEnv: process.env.NODE_ENV || 'development',
    },
    summary: {
      totalUniqueUrls: entries.length,
      totalReferences,
      healthyCount,
      atRiskCount,
      localhostLeakCount,
      ephemeralUploadCount,
      htmlShareUrlCount,
      insecureHttpCount,
      malformedCount,
      liveVerifiedOkCount: 0,
      liveVerifiedBrokenCount: 0,
    },
    entries,
  };
}

function checkLocalUploadExists(rawUrl: string): { exists: boolean; location: string | null } {
  const cleanName = path.basename(rawUrl.split('?')[0].split('#')[0]);
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    return { exists: false, location: null };
  }
  const mounted = getMadeccMountedVolumeDir();
  const candidates = [
    mounted ? path.join(mounted, cleanName) : '',
    path.join(process.cwd(), 'uploads', cleanName),
    path.join(process.cwd(), 'public', 'uploads', cleanName),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { exists: true, location: candidate };
      }
    } catch {}
  }
  return { exists: false, location: null };
}

export async function verifyMediaInventoryUrls(options?: {
  limit?: number;
  onlyAtRisk?: boolean;
}): Promise<MediaHealthReport> {
  const report = await auditAllMediaInventory();
  const maxProbes = Math.min(60, Math.max(1, Number(options?.limit || 30)));
  const targets = (options?.onlyAtRisk
    ? report.entries.filter((e) => e.staticStatus !== 'ok_remote')
    : report.entries
  ).slice(0, maxProbes);

  let liveOk = 0;
  let liveBroken = 0;

  const probeOne = async (entry: MediaHealthEntry): Promise<void> => {
    const start = Date.now();
    const checkedAt = new Date().toISOString();

    if (entry.staticStatus === 'risk_localhost') {
      liveBroken += 1;
      entry.liveProbe = {
        status: 'broken_http',
        httpStatus: null,
        contentType: null,
        latencyMs: Date.now() - start,
        message: 'Localhost URL is unreachable from external production browsers.',
        checkedAt,
      };
      return;
    }

    if (entry.provider === 'local_uploads') {
      const storageOrigin = (process.env.MADECC_STORAGE_SERVER_URL || '').trim().replace(/\/+$/, '');
      if (storageOrigin) {
        const cleanName = path.basename(entry.url.split('?')[0].split('#')[0]);
        const target = `${storageOrigin}/uploads/${encodeURIComponent(cleanName)}`;
        try {
          await validateRemoteHttpsUrlForSsrf(target);
        } catch (ssrfErr: any) {
          liveBroken += 1;
          entry.liveProbe = {
            status: 'blocked_ssrf',
            httpStatus: null,
            contentType: null,
            latencyMs: Date.now() - start,
            message: `Storage node URL rejected: ${ssrfErr?.message || 'Blocked host'}`,
            checkedAt,
          };
          return;
        }
        try {
          const resp = await safeExternalHttpsFetch(target, { method: 'HEAD', timeoutMs: 4500 });
          const respCt = resp.headers['content-type'] || null;
          if (resp.status >= 200 && resp.status < 400) {
            liveOk += 1;
            entry.liveProbe = {
              status: 'healthy_local',
              httpStatus: resp.status,
              contentType: respCt,
              latencyMs: Date.now() - start,
              message: `Reachable on configured MADECC storage server (HTTP ${resp.status}).`,
              checkedAt,
            };
          } else {
            liveBroken += 1;
            entry.liveProbe = {
              status: 'missing_on_server',
              httpStatus: resp.status,
              contentType: respCt,
              latencyMs: Date.now() - start,
              message: `Missing on configured MADECC storage server (HTTP ${resp.status}).`,
              checkedAt,
            };
          }
        } catch (err: any) {
          liveBroken += 1;
          entry.liveProbe = {
            status: 'timeout_or_network_error',
            httpStatus: null,
            contentType: null,
            latencyMs: Date.now() - start,
            message: err?.message || 'Storage server unreachable.',
            checkedAt,
          };
        }
        return;
      }

      const localCheck = checkLocalUploadExists(entry.url);
      if (localCheck.exists && !isServerlessRuntime()) {
        liveOk += 1;
        entry.liveProbe = {
          status: 'healthy_local',
          httpStatus: 200,
          contentType: null,
          latencyMs: Date.now() - start,
          message: 'Present on local development disk only; upload to cloud or configure MADECC_STORAGE_SERVER_URL for Netlify.',
          checkedAt,
        };
      } else {
        liveBroken += 1;
        entry.liveProbe = {
          status: isServerlessRuntime() ? 'serverless_ephemeral_unreachable' : 'missing_on_server',
          httpStatus: 404,
          contentType: null,
          latencyMs: Date.now() - start,
          message: isServerlessRuntime()
            ? 'Relative /uploads/ file does not exist on ephemeral Netlify function filesystem.'
            : 'File missing from local /uploads directory.',
          checkedAt,
        };
      }
      return;
    }

    if (entry.url.startsWith('/')) {
      const allowedRoot = path.resolve(process.cwd(), 'public');
      const relativeSegments = entry.url.replace(/^\/+/, '').split('/').filter(Boolean);
      const resolved = path.resolve([allowedRoot, ...relativeSegments].join(path.sep));
      if (resolved.startsWith(allowedRoot + path.sep) && fs.existsSync(resolved)) {
        liveOk += 1;
        entry.liveProbe = {
          status: 'healthy',
          httpStatus: 200,
          contentType: null,
          latencyMs: Date.now() - start,
          message: 'Static asset verified in public/ directory.',
          checkedAt,
        };
      } else {
        liveBroken += 1;
        entry.liveProbe = {
          status: 'missing_on_server',
          httpStatus: 404,
          contentType: null,
          latencyMs: Date.now() - start,
          message: entry.url.startsWith('/api/')
            ? 'Dynamic delivery endpoint (check via live session or signed link).'
            : 'Static file not found in public/.',
          checkedAt,
        };
      }
      return;
    }

    try {
      await validateRemoteHttpsUrlForSsrf(entry.url);
    } catch (ssrfErr: any) {
      liveBroken += 1;
      entry.liveProbe = {
        status: 'blocked_ssrf',
        httpStatus: null,
        contentType: null,
        latencyMs: Date.now() - start,
        message: ssrfErr?.message || 'Blocked remote URL host.',
        checkedAt,
      };
      return;
    }

    try {
      let resp = await safeExternalHttpsFetch(entry.url, { method: 'HEAD', timeoutMs: 5000 });
      if (resp.status === 405 || resp.status === 501) {
        resp = await safeExternalHttpsFetch(
          entry.url,
          { method: 'GET', headers: { Range: 'bytes=0-1024' }, timeoutMs: 5000, maxBytes: 16384 }
        );
      }
      const ctype = (resp.headers['content-type'] || '').toLowerCase();
      if (resp.status < 200 || resp.status >= 400) {
        liveBroken += 1;
        entry.liveProbe = {
          status: 'broken_http',
          httpStatus: resp.status,
          contentType: ctype || null,
          latencyMs: Date.now() - start,
          message: `Remote host returned HTTP ${resp.status}.`,
          checkedAt,
        };
        return;
      }

      if (entry.expectedKind === 'image' && ctype.includes('text/html')) {
        liveBroken += 1;
        entry.liveProbe = {
          status: 'html_share_mismatch',
          httpStatus: resp.status,
          contentType: ctype,
          latencyMs: Date.now() - start,
          message: `Returned HTML (${ctype}) instead of an image binary. Use /api/resolve-image or replace with a direct CDN image.`,
          checkedAt,
        };
        return;
      }

      liveOk += 1;
      entry.liveProbe = {
        status: 'healthy',
        httpStatus: resp.status,
        contentType: ctype || null,
        latencyMs: Date.now() - start,
        message: `Verified reachable (HTTP ${resp.status}${ctype ? ` · ${ctype}` : ''}).`,
        checkedAt,
      };
    } catch (err: any) {
      liveBroken += 1;
      entry.liveProbe = {
        status: 'timeout_or_network_error',
        httpStatus: null,
        contentType: null,
        latencyMs: Date.now() - start,
        message: err?.message || 'Remote probe timed out or failed.',
        checkedAt,
      };
    }
  };

  // Run bounded concurrency probes (5 at a time)
  const queue = [...targets];
  const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (next) await probeOne(next);
    }
  });
  await Promise.all(workers);

  report.summary.liveVerifiedOkCount = liveOk;
  report.summary.liveVerifiedBrokenCount = liveBroken;
  return report;
}

export async function getMediaAssignmentTargets(): Promise<MediaAssignmentTargetOption[]> {
  const safeQuery = async (fn: () => Promise<any[]>): Promise<any[]> => {
    try {
      const res = await fn();
      return Array.isArray(res) ? res : [];
    } catch {
      return [];
    }
  };

  const [
    banners,
    projectList,
    blogList,
    teamList,
    productList,
    docList,
    serviceList,
    divisionList,
    settingsList,
  ] = await Promise.all([
    safeQuery(() => db.select().from(heroBanners).orderBy(heroBanners.displayOrder)),
    safeQuery(() => db.select().from(projects).orderBy(desc(projects.id))),
    safeQuery(() => db.select().from(blogPosts).orderBy(desc(blogPosts.id))),
    safeQuery(() => db.select().from(teamMembers).orderBy(teamMembers.id)),
    safeQuery(() => db.select().from(salesProducts).orderBy(salesProducts.displayOrder)),
    safeQuery(() => db.select().from(companyDocuments).orderBy(desc(companyDocuments.id))),
    safeQuery(() => db.select().from(services).orderBy(services.displayOrder)),
    safeQuery(() => db.select().from(businessDivisions).orderBy(businessDivisions.displayOrder)),
    safeQuery(() => db.select().from(siteSettings).orderBy(siteSettings.id)),
  ]);

  return [
    {
      targetType: 'hero_banner',
      label: 'Hero Banners (Homepage Slides)',
      records: banners.map((b) => ({
        id: b.id,
        title: b.title,
        subtitle: b.active ? 'Active' : 'Inactive',
        currentUrl: b.imageUrl,
      })),
    },
    {
      targetType: 'project_cover',
      label: 'Project Cover Image / Video',
      records: projectList.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: p.location,
        currentUrl: p.image,
      })),
    },
    {
      targetType: 'project_gallery',
      label: 'Append to Project Gallery Photos',
      records: projectList.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `${Array.isArray(p.galleryImages) ? p.galleryImages.length : 0} existing photo(s)`,
        currentUrl: p.image,
      })),
    },
    {
      targetType: 'blog_post',
      label: 'Blog / Insights Article Cover',
      records: blogList.map((b) => ({
        id: b.id,
        title: b.title,
        subtitle: b.category,
        currentUrl: b.image,
      })),
    },
    {
      targetType: 'team_member',
      label: 'Team Member Photo',
      records: teamList.map((t) => ({
        id: t.id,
        title: t.name,
        subtitle: t.role,
        currentUrl: t.image,
      })),
    },
    {
      targetType: 'sales_product',
      label: 'Digital Bookshop Product Cover',
      records: productList.map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: s.sku,
        currentUrl: s.coverImage,
      })),
    },
    {
      targetType: 'company_document',
      label: 'Company Document File URL',
      records: docList.map((d) => ({
        id: d.id,
        title: d.title,
        subtitle: d.docType,
        currentUrl: d.fileUrl,
      })),
    },
    {
      targetType: 'service',
      label: 'Engineering Service Cover',
      records: serviceList.map((s) => ({
        id: s.id,
        title: s.name,
        subtitle: s.category || 'Service',
        currentUrl: s.coverImage,
      })),
    },
    {
      targetType: 'business_division',
      label: 'Business Division Image',
      records: divisionList.map((d) => ({
        id: d.id,
        title: d.name,
        subtitle: d.code,
        currentUrl: d.imageUrl,
      })),
    },
    {
      targetType: 'site_settings_logo',
      label: 'Website Primary Logo',
      records: settingsList.map((st) => ({
        id: st.id,
        title: st.siteName || 'MADECC GROUP',
        subtitle: 'Global Site Branding',
        currentUrl: st.logoUrl,
      })),
    },
  ];
}

export async function assignMediaAssetToContentTarget(input: {
  mediaUrl: string;
  mediaId?: number | null;
  targetType: MediaAssignmentTargetOption['targetType'];
  targetRecordId: number;
  mediaKind?: 'image' | 'video' | 'document' | 'logo' | 'audio';
}): Promise<{ updatedRecordTitle: string; targetLabel: string }> {
  const cleanUrl = String(input.mediaUrl || '').trim();
  if (!cleanUrl || (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://') && !cleanUrl.startsWith('/'))) {
    throw new Error('A valid media URL (https:// or app-relative /) is required for content assignment.');
  }
  if (/^(javascript|vbscript|data):/i.test(cleanUrl)) {
    throw new Error('Unsafe URL protocol rejected.');
  }

  const recordId = Number(input.targetRecordId);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new Error('A valid existing target record ID is required.');
  }

  let updatedRecordTitle = '';
  let targetLabel = '';

  switch (input.targetType) {
    case 'hero_banner': {
      const [row] = await db.select().from(heroBanners).where(eq(heroBanners.id, recordId)).limit(1);
      if (!row) throw new Error('Hero Banner record not found.');
      const patch =
        input.mediaKind === 'video' ? { videoUrl: cleanUrl } : { imageUrl: cleanUrl };
      await db.update(heroBanners).set(patch).where(eq(heroBanners.id, recordId));
      updatedRecordTitle = row.title;
      targetLabel = `Hero Banner: ${row.title}`;
      break;
    }
    case 'project_cover': {
      const [row] = await db.select().from(projects).where(eq(projects.id, recordId)).limit(1);
      if (!row) throw new Error('Project record not found.');
      const patch = input.mediaKind === 'video' ? { videoUrl: cleanUrl } : { image: cleanUrl };
      await db.update(projects).set(patch).where(eq(projects.id, recordId));
      updatedRecordTitle = row.title;
      targetLabel = `Project Cover: ${row.title}`;
      break;
    }
    case 'project_gallery': {
      const [row] = await db.select().from(projects).where(eq(projects.id, recordId)).limit(1);
      if (!row) throw new Error('Project record not found.');
      const existing = Array.isArray(row.galleryImages) ? row.galleryImages : [];
      if (!existing.includes(cleanUrl)) {
        await db
          .update(projects)
          .set({ galleryImages: [...existing, cleanUrl] })
          .where(eq(projects.id, recordId));
      }
      updatedRecordTitle = row.title;
      targetLabel = `Project Gallery: ${row.title}`;
      break;
    }
    case 'blog_post': {
      const [row] = await db.select().from(blogPosts).where(eq(blogPosts.id, recordId)).limit(1);
      if (!row) throw new Error('Blog post not found.');
      const patch = input.mediaKind === 'video' ? { videoUrl: cleanUrl } : { image: cleanUrl };
      await db.update(blogPosts).set(patch).where(eq(blogPosts.id, recordId));
      updatedRecordTitle = row.title;
      targetLabel = `Blog Post: ${row.title}`;
      break;
    }
    case 'team_member': {
      const [row] = await db.select().from(teamMembers).where(eq(teamMembers.id, recordId)).limit(1);
      if (!row) throw new Error('Team member not found.');
      await db.update(teamMembers).set({ image: cleanUrl }).where(eq(teamMembers.id, recordId));
      updatedRecordTitle = row.name;
      targetLabel = `Team Member: ${row.name}`;
      break;
    }
    case 'sales_product': {
      const [row] = await db.select().from(salesProducts).where(eq(salesProducts.id, recordId)).limit(1);
      if (!row) throw new Error('Bookshop product not found.');
      const patch =
        input.mediaKind === 'document'
          ? { digitalFileUrl: cleanUrl, updatedAt: new Date() }
          : { coverImage: cleanUrl, updatedAt: new Date() };
      await db.update(salesProducts).set(patch).where(eq(salesProducts.id, recordId));
      updatedRecordTitle = row.title;
      targetLabel = `Bookshop Product: ${row.title}`;
      break;
    }
    case 'company_document': {
      const [row] = await db.select().from(companyDocuments).where(eq(companyDocuments.id, recordId)).limit(1);
      if (!row) throw new Error('Company document not found.');
      await db.update(companyDocuments).set({ fileUrl: cleanUrl }).where(eq(companyDocuments.id, recordId));
      updatedRecordTitle = row.title;
      targetLabel = `Document: ${row.title}`;
      break;
    }
    case 'service': {
      const [row] = await db.select().from(services).where(eq(services.id, recordId)).limit(1);
      if (!row) throw new Error('Service record not found.');
      await db
        .update(services)
        .set({ coverImage: cleanUrl, updatedAt: new Date() })
        .where(eq(services.id, recordId));
      updatedRecordTitle = row.name;
      targetLabel = `Service: ${row.name}`;
      break;
    }
    case 'business_division': {
      const [row] = await db.select().from(businessDivisions).where(eq(businessDivisions.id, recordId)).limit(1);
      if (!row) throw new Error('Business division not found.');
      await db
        .update(businessDivisions)
        .set({ imageUrl: cleanUrl, updatedAt: new Date() })
        .where(eq(businessDivisions.id, recordId));
      updatedRecordTitle = row.name;
      targetLabel = `Division: ${row.name}`;
      break;
    }
    case 'site_settings_logo': {
      const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, recordId)).limit(1);
      if (!row) throw new Error('Site settings record not found.');
      await db
        .update(siteSettings)
        .set({ logoUrl: cleanUrl, updatedAt: new Date() })
        .where(eq(siteSettings.id, recordId));
      updatedRecordTitle = row.siteName;
      targetLabel = `Site Branding Logo (${row.siteName})`;
      break;
    }
    default:
      throw new Error('Unsupported content assignment target.');
  }

  // Record usage annotation on media_library row if ID supplied
  if (input.mediaId && Number.isInteger(Number(input.mediaId))) {
    try {
      const [libRow] = await db
        .select()
        .from(mediaLibrary)
        .where(eq(mediaLibrary.id, Number(input.mediaId)))
        .limit(1);
      if (libRow) {
        const existingUsed = Array.isArray(libRow.usedIn) ? libRow.usedIn.map(String) : [];
        if (!existingUsed.includes(targetLabel)) {
          await db
            .update(mediaLibrary)
            .set({ usedIn: [...existingUsed, targetLabel], updatedAt: new Date() })
            .where(eq(mediaLibrary.id, libRow.id));
        }
      }
    } catch {}
  }

  // Also ensure active connection pool check isn't unused
  void (pool || getOrInitPool());

  return { updatedRecordTitle, targetLabel };
}

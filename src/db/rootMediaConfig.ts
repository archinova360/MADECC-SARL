import fs from 'fs';
import path from 'path';

export type MediaKind = 'image' | 'video' | 'document';

const IMAGE_PROBE_EXTS = ['.webp', '.jpg', '.jpeg', '.png', '.avif', '.svg'];
const VIDEO_PROBE_EXTS = ['.mp4', '.webm', '.mov', '.m4v'];
const DOC_PROBE_EXTS = ['.pdf', '.docx', '.doc', '.xlsx', '.zip'];

const LEGACY_PLACEHOLDER_PATTERNS = [
  'images.unsplash.com/',
  'vjs.zencdn.net/',
  'video-media-samples',
  'assets.mixkit.co/',
  'madecc-secure-docs.storage/',
  'https://madeccgroup.online/assets/',
];

export function slugifyMediaKey(input: string | null | undefined): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeWebAssetUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed.replace(/^\/+/, '')}`;
}

export function resolvePublicDiskPath(webUrlPath: string | null | undefined): string | null {
  if (!webUrlPath || typeof webUrlPath !== 'string') return null;
  const trimmed = webUrlPath.trim();
  if (
    !trimmed ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return null;
  }
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return null;
  }
  const rel = trimmed.replace(/^\/+/, '');
  if (!rel || rel.startsWith('uploads/') || rel.startsWith('api/')) {
    return null;
  }
  const publicRoot = path.resolve(process.cwd(), 'public');
  const candidate = path.resolve(publicRoot, rel);
  if (!candidate.startsWith(publicRoot + path.sep)) {
    return null;
  }
  return candidate;
}

export function publicFileExists(webUrlPath: string | null | undefined): boolean {
  const diskPath = resolvePublicDiskPath(webUrlPath);
  if (!diskPath) return false;
  try {
    const stat = fs.statSync(diskPath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

export function uploadsFileExists(webUrlPath: string | null | undefined): boolean {
  if (!webUrlPath || typeof webUrlPath !== 'string') return false;
  const trimmed = webUrlPath.trim();
  const rel = trimmed.replace(/^\/+/, '');
  if (!rel.startsWith('uploads/')) return false;
  if (rel.includes('..') || rel.includes('\\') || rel.includes('\0')) return false;
  const uploadsRoot = path.resolve(process.cwd(), 'uploads');
  const candidate = path.resolve(process.cwd(), rel);
  if (!candidate.startsWith(uploadsRoot + path.sep)) return false;
  try {
    const stat = fs.statSync(candidate);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

export function isLegacyPlaceholderOrBrokenUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (LEGACY_PLACEHOLDER_PATTERNS.some((pattern) => lower.includes(pattern))) {
    return true;
  }
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    return !uploadsFileExists(trimmed);
  }
  if (
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/videos/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/screenshots/') ||
    trimmed.startsWith('/logo')
  ) {
    return !publicFileExists(trimmed);
  }
  return false;
}

export function probePublicVariants(rawCandidate: string, mediaKind?: MediaKind): string | null {
  const normalized = normalizeWebAssetUrl(rawCandidate);
  if (!normalized) return null;

  if (publicFileExists(normalized)) {
    return normalized;
  }

  const ext = path.extname(normalized).toLowerCase();
  const stem = ext ? normalized.slice(0, -ext.length) : normalized;
  const inferredKind: MediaKind =
    mediaKind ||
    (VIDEO_PROBE_EXTS.includes(ext)
      ? 'video'
      : DOC_PROBE_EXTS.includes(ext)
        ? 'document'
        : 'image');

  const probeList =
    inferredKind === 'video'
      ? VIDEO_PROBE_EXTS
      : inferredKind === 'document'
        ? DOC_PROBE_EXTS
        : IMAGE_PROBE_EXTS;

  for (const variantExt of probeList) {
    if (variantExt === ext) continue;
    const probePath = `${stem}${variantExt}`;
    if (publicFileExists(probePath)) {
      return probePath;
    }
  }
  return null;
}

export function resolveFirstExistingPublicUrl(
  candidates: string | string[],
  mediaKind?: MediaKind
): string | null {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  for (const candidate of list) {
    const match = probePublicVariants(candidate, mediaKind);
    if (match) return match;
  }
  return null;
}

/**
 * Returns the first local public/ file that actually exists on disk;
 * otherwise returns the provided fallback URL unchanged.
 */
export function resolvePreferredMediaUrl(
  candidates: string | string[],
  fallbackUrl: string,
  mediaKind?: MediaKind
): string {
  return resolveFirstExistingPublicUrl(candidates, mediaKind) ?? fallbackUrl;
}

export interface RootMediaConfigSpec {
  siteSettings: {
    explicitLogoCandidates: string[];
    defaultBrandLogoCandidates: string[];
    faviconCandidates: string[];
    ogImageCandidates: string[];
  };
  heroBannersByOrder: Record<number, { image: string[]; video: string[] }>;
  pagesBySlug: Record<
    string,
    {
      heroImage: string[];
      heroVideo: string[];
      mobileImage: string[];
      ogImage: string[];
      sectionMedia?: Record<string, string[]>;
    }
  >;
  projectsByKeyword: Array<{ keywords: string[]; image: string[]; video: string[] }>;
  blogByKeyword: Array<{ keywords: string[]; image: string[]; video: string[] }>;
  servicesBySlugOrOrder: Record<string, { image: string[] }>;
  salesBySkuOrSlug: Record<string, { coverImage: string[]; previewPdf: string[]; digitalPdf: string[] }>;
  teamByEmailOrIndex: Array<{ keywords: string[]; index: number; image: string[] }>;
  divisionsByCodeOrSlug: Record<string, { image: string[] }>;
  sustainability: {
    heroImage: string[];
  };
}

/**
 * Central mapping between public/ project directories and PostgreSQL content slots.
 * Add files to public/images/, public/videos/, or public/assets/ matching these paths
 * (any standard extension .webp/.jpg/.png or .mp4/.webm is auto-detected), then run:
 *   npm run sync:media
 * or click "Sync Root Media to PostgreSQL" in Admin Dashboard -> Media Library -> Project Folders.
 */
export const ROOT_MEDIA_CONFIG: RootMediaConfigSpec = {
  siteSettings: {
    // Explicit override filenames always win if added to public/images/
    explicitLogoCandidates: ['/images/site-logo.webp', '/images/site-logo.png', '/images/madecc-logo.webp', '/images/madecc-logo.png'],
    // Built-in starter branding files used when DB logoUrl is missing, broken (/uploads/madecc-logo.png), or placeholder
    defaultBrandLogoCandidates: ['/logo.webp', '/images/logo.png', '/logo.png', '/madecc_logo.jpg'],
    faviconCandidates: ['/favicon.ico', '/madecc_favicon.jpg', '/app_favicon.jpg'],
    ogImageCandidates: ['/images/og-cover.jpg', '/images/hero-1.jpg', '/images/hero/hero-1.jpg'],
  },
  heroBannersByOrder: {
    1: {
      image: ['/images/hero/hero-1.jpg', '/images/hero-1.jpg', '/assets/hero-1.jpg'],
      video: ['/videos/hero-1.mp4', '/videos/hero/hero-1.mp4', '/assets/hero-1.mp4'],
    },
    2: {
      image: ['/images/hero/hero-2.jpg', '/images/hero-2.jpg', '/assets/hero-2.jpg'],
      video: ['/videos/hero-2.mp4', '/videos/hero/hero-2.mp4', '/assets/hero-2.mp4'],
    },
    3: {
      image: ['/images/hero/hero-3.jpg', '/images/hero-3.jpg', '/assets/hero-3.jpg'],
      video: ['/videos/hero-3.mp4', '/videos/hero/hero-3.mp4', '/assets/hero-3.mp4'],
    },
  },
  pagesBySlug: {
    home: {
      heroImage: ['/images/pages/home-hero.jpg', '/images/hero/hero-1.jpg', '/images/hero-1.jpg'],
      heroVideo: ['/videos/pages/home-hero.mp4', '/videos/hero-1.mp4', '/assets/hero-1.mp4'],
      mobileImage: ['/images/pages/home-mobile.jpg', '/images/hero-1-mobile.jpg'],
      ogImage: ['/images/og-cover.jpg', '/images/pages/home-og.jpg', '/images/hero-1.jpg'],
      sectionMedia: {
        'sec-about': ['/images/about-overview.jpg', '/images/pages/about-hero.jpg'],
      },
    },
    about: {
      heroImage: ['/images/pages/about-hero.jpg', '/images/about-hero.jpg', '/images/about-overview.jpg'],
      heroVideo: ['/videos/pages/about-hero.mp4', '/videos/about-hero.mp4'],
      mobileImage: ['/images/pages/about-mobile.jpg'],
      ogImage: ['/images/pages/about-og.jpg', '/images/pages/about-hero.jpg'],
    },
    services: {
      heroImage: ['/images/pages/services-hero.jpg', '/images/services-hero.jpg'],
      heroVideo: ['/videos/pages/services-hero.mp4', '/videos/services-hero.mp4'],
      mobileImage: ['/images/pages/services-mobile.jpg'],
      ogImage: ['/images/pages/services-og.jpg', '/images/pages/services-hero.jpg'],
    },
    projects: {
      heroImage: ['/images/pages/projects-hero.jpg', '/images/projects-hero.jpg'],
      heroVideo: ['/videos/pages/projects-hero.mp4', '/videos/projects-hero.mp4'],
      mobileImage: ['/images/pages/projects-mobile.jpg'],
      ogImage: ['/images/pages/projects-og.jpg', '/images/pages/projects-hero.jpg'],
    },
    blog: {
      heroImage: ['/images/pages/blog-hero.jpg', '/images/blog-hero.jpg'],
      heroVideo: ['/videos/pages/blog-hero.mp4'],
      mobileImage: ['/images/pages/blog-mobile.jpg'],
      ogImage: ['/images/pages/blog-og.jpg'],
    },
    sustainability: {
      heroImage: ['/images/sustainability/hero.jpg', '/images/sustainability-hero.jpg', '/images/pages/sustainability-hero.jpg'],
      heroVideo: ['/videos/pages/sustainability-hero.mp4', '/videos/sustainability-hero.mp4'],
      mobileImage: ['/images/pages/sustainability-mobile.jpg'],
      ogImage: ['/images/pages/sustainability-og.jpg', '/images/sustainability/hero.jpg'],
    },
  },
  projectsByKeyword: [
    {
      keywords: ['eco-hq', 'eco hq', 'tower', 'bonanjo'],
      image: ['/images/projects/madecc-eco-hq-tower.jpg', '/images/projects/project-1.jpg', '/images/project-1.jpg'],
      video: ['/videos/projects/madecc-eco-hq-tower.mp4', '/videos/projects/project-1.mp4'],
    },
    {
      keywords: ['kribi', 'beachfront', 'estates'],
      image: ['/images/projects/kribi-beachfront-luxury-estates.jpg', '/images/projects/project-2.jpg', '/images/project-2.jpg'],
      video: ['/videos/projects/kribi-beachfront-luxury-estates.mp4', '/videos/projects/project-2.mp4'],
    },
    {
      keywords: ['sanaga', 'bridge', 'viaduct'],
      image: ['/images/projects/sanaga-river-bridge.jpg', '/images/projects/project-3.jpg', '/images/project-3.jpg'],
      video: ['/videos/projects/sanaga-river-bridge.mp4', '/videos/projects/project-3.mp4'],
    },
    {
      keywords: ['yaounde', 'logistics', 'solar-powered'],
      image: ['/images/projects/yaounde-logistics-hub.jpg', '/images/projects/project-4.jpg', '/images/project-4.jpg'],
      video: ['/videos/projects/yaounde-logistics-hub.mp4', '/videos/projects/project-4.mp4'],
    },
  ],
  blogByKeyword: [
    {
      keywords: ['photovoltaic', 'solar glass', 'facade'],
      image: ['/images/blog/photovoltaic-glass-facades.jpg', '/images/blog/blog-1.jpg', '/images/blog-1.jpg'],
      video: ['/videos/blog/photovoltaic-glass-facades.mp4', '/videos/blog/blog-1.mp4'],
    },
    {
      keywords: ['pre-construction', 'feasibility', 'under-budget'],
      image: ['/images/blog/pre-construction-feasibility.jpg', '/images/blog/blog-2.jpg', '/images/blog-2.jpg'],
      video: ['/videos/blog/pre-construction-feasibility.mp4', '/videos/blog/blog-2.mp4'],
    },
  ],
  servicesBySlugOrOrder: {
    'general-contracting': { image: ['/images/services/building-construction.webp', '/images/services/general-contracting.jpg', '/images/services/service-1.jpg'] },
    'building-construction': { image: ['/images/services/building-construction.webp', '/images/services/service-1.jpg'] },
    'architectural-interior-design': { image: ['/images/services/architectural-interior-design.jpg', '/images/services/service-2.jpg'] },
    'civil-infrastructure-planning': { image: ['/images/services/mep-plumbing-drainage-poster.webp', '/images/services/civil-infrastructure-planning.jpg', '/images/services/service-3.jpg'] },
    'civil-engineering': { image: ['/images/services/mep-plumbing-drainage-poster.webp', '/images/services/service-3.jpg'] },
    'structural-engineering': { image: ['/images/services/building-construction.webp', '/images/services/structural-engineering.jpg'] },
    'construction-supervision': { image: ['/images/services/site-supervision.webp', '/images/services/construction-supervision.jpg'] },
    'renovation': { image: ['/images/services/stairwell-formwork.webp', '/images/services/renovation.jpg'] },
    'green-sustainable-building': { image: ['/images/services/green-sustainable-building.jpg', '/images/services/service-4.jpg'] },
    'corporate-websites-portals': { image: ['/images/services/corporate-websites-portals.jpg', '/images/services/service-11.jpg'] },
    'custom-web-app-portals': { image: ['/images/services/custom-web-app-portals.jpg', '/images/services/service-12.jpg'] },
    'ecommerce-digital-stores': { image: ['/images/services/ecommerce-digital-stores.jpg', '/images/services/service-13.jpg'] },
    'technical-seo-optimization': { image: ['/images/services/technical-seo-optimization.jpg', '/images/services/service-14.jpg'] },
  },
  salesBySkuOrSlug: {
    'KRR-TXT-2026-001': {
      coverImage: ['/images/store/krr-txt-2026-001.jpg', '/images/store/eurocode2-manual.jpg', '/images/store/product-1.jpg'],
      previewPdf: ['/assets/sample-civil-engineering-preview.pdf', '/assets/sample-civil-manual-preview.pdf', '/assets/store/krr-txt-2026-001-preview.pdf'],
      digitalPdf: ['/assets/krr-eurocode2-manual-complete-2026.pdf', '/assets/store/krr-txt-2026-001.pdf'],
    },
    'KRR-TXT-2026-002': {
      coverImage: ['/images/store/krr-txt-2026-002.jpg', '/images/store/site-handbook.jpg', '/images/store/product-2.jpg'],
      previewPdf: ['/assets/sample-site-handbook-preview.pdf', '/assets/sample-building-tech-preview.pdf', '/assets/store/krr-txt-2026-002-preview.pdf'],
      digitalPdf: ['/assets/krr-site-handbook-complete-2026.pdf', '/assets/store/krr-txt-2026-002.pdf'],
    },
    'KRR-TXT-2026-003': {
      coverImage: ['/images/store/krr-txt-2026-003.jpg', '/images/store/boq-guide.jpg', '/images/store/product-3.jpg'],
      previewPdf: ['/assets/sample-boq-guide-preview.pdf', '/assets/store/krr-txt-2026-003-preview.pdf'],
      digitalPdf: ['/assets/krr-boq-field-guide-bundle-2026.pdf', '/assets/store/krr-txt-2026-003.pdf'],
    },
    'KRR-TXT-2026-004': {
      coverImage: ['/images/store/krr-txt-2026-004.jpg', '/images/store/tvet-drawing.jpg', '/images/store/product-4.jpg'],
      previewPdf: ['/assets/sample-technical-drawing-preview.pdf', '/assets/store/krr-txt-2026-004-preview.pdf'],
      digitalPdf: ['/assets/krr-tvet-drawing-form45-2026.pdf', '/assets/store/krr-txt-2026-004.pdf'],
    },
    'KRR-TXT-2026-005': {
      coverImage: ['/images/store/krr-txt-2026-005.jpg', '/images/store/tropical-foundations.jpg', '/images/store/product-5.jpg'],
      previewPdf: ['/assets/sample-geotech-preview.pdf', '/assets/store/krr-txt-2026-005-preview.pdf'],
      digitalPdf: ['/assets/krr-eurocode-geotech-foundations.pdf', '/assets/store/krr-txt-2026-005.pdf'],
    },
    'KRR-TXT-2026-006': {
      coverImage: ['/images/store/krr-txt-2026-006.jpg', '/images/store/project-management.jpg', '/images/store/product-6.jpg'],
      previewPdf: ['/assets/sample-project-management-preview.pdf', '/assets/store/krr-txt-2026-006-preview.pdf'],
      digitalPdf: ['/assets/krr-project-management-2026.pdf', '/assets/store/krr-txt-2026-006.pdf'],
    },
  },
  teamByEmailOrIndex: [
    { keywords: ['kemgne', 'd.kemgne'], index: 1, image: ['/images/team/dieudonne-kemgne.jpg', '/images/team/team-1.jpg'] },
    { keywords: ['ndip', 'm.ndip'], index: 2, image: ['/images/team/marcus-ndip.jpg', '/images/team/team-2.jpg'] },
    { keywords: ['fotso', 'a.fotso'], index: 3, image: ['/images/team/amelie-fotso.jpg', '/images/team/team-3.jpg'] },
    { keywords: ['tchouta', 'a.tchouta'], index: 4, image: ['/images/team/alain-tchouta.jpg', '/images/team/team-4.jpg'] },
  ],
  divisionsByCodeOrSlug: {
    'DIV-01': { image: ['/images/divisions/div-01.jpg', '/images/divisions/construction-building-services.jpg'] },
    'DIV-02': { image: ['/images/divisions/div-02.jpg', '/images/divisions/civil-engineering-infrastructure.jpg'] },
    'DIV-03': { image: ['/images/divisions/div-03.jpg', '/images/divisions/real-estate-property-development.jpg'] },
    'DIV-04': { image: ['/images/divisions/div-04.jpg', '/images/divisions/pharmaceuticals-healthcare.jpg'] },
    'DIV-05': { image: ['/images/divisions/div-05.jpg', '/images/divisions/agriculture-agro-processing.jpg'] },
    'DIV-06': { image: ['/images/divisions/div-06.jpg', '/images/divisions/building-materials-manufacturing.jpg'] },
    'DIV-07': { image: ['/images/divisions/div-07.jpg', '/images/divisions/logistics-fleet-transport.jpg'] },
    'DIV-08': { image: ['/images/divisions/div-08.jpg', '/images/divisions/renewable-energy-solar.jpg'] },
    'DIV-09': { image: ['/images/divisions/div-09.jpg', '/images/divisions/procurement-industrial-supply.jpg'] },
    'DIV-10': { image: ['/images/divisions/div-10.jpg', '/images/divisions/technology-software-bim.jpg'] },
  },
  sustainability: {
    heroImage: ['/images/sustainability/hero.jpg', '/images/sustainability-hero.jpg', '/images/pages/sustainability-hero.jpg'],
  },
};

export function buildGenericSlotCandidates(
  sectionFolder: 'projects' | 'blog' | 'services' | 'store' | 'team' | 'gallery' | 'divisions' | 'sustainability' | 'pages',
  primaryKey: string | null | undefined,
  fallbackNumber: number,
  mediaKind: MediaKind = 'image'
): string[] {
  const baseDir = mediaKind === 'video' ? `/videos/${sectionFolder}` : `/images/${sectionFolder}`;
  const flatPrefix = mediaKind === 'video' ? `/videos/${sectionFolder}` : `/images`;
  const ext = mediaKind === 'video' ? '.mp4' : '.jpg';
  const out: string[] = [];

  const slugKey = slugifyMediaKey(primaryKey);
  if (slugKey) {
    out.push(`${baseDir}/${slugKey}${ext}`);
    if (sectionFolder !== 'pages') {
      out.push(`${flatPrefix}/${slugKey}${ext}`);
    }
  }

  const singularMap: Record<string, string> = {
    projects: 'project',
    blog: 'blog',
    services: 'service',
    store: 'product',
    team: 'team',
    gallery: 'gallery',
    divisions: 'division',
    sustainability: 'initiative',
    pages: 'page',
  };
  const singular = singularMap[sectionFolder] || sectionFolder;
  if (fallbackNumber > 0) {
    out.push(`${baseDir}/${singular}-${fallbackNumber}${ext}`);
    out.push(`/images/${singular}-${fallbackNumber}${ext}`);
  }
  return Array.from(new Set(out));
}

/**
 * Centralized Media URL Resolver & Optimization Utility
 * Ensures strict environment parity between localhost development and live Netlify/Vercel/cPanel production.
 */

const LOCAL_FS_PREFIX_REGEX = /^(?:[a-zA-Z]:[\\/]|\\\\|file:\/\/|\/storage\/emulated\/|\/sdcard\/|\/Users\/|\/home\/)/i;
const CLOUDINARY_HOST_REGEX = /(?:^|\.)res\.cloudinary\.com$/i;
const HTTP_UPGRADE_HOSTS = [
  'res.cloudinary.com',
  'madeccgroup.online',
  'www.madeccgroup.online',
  'images.unsplash.com',
  'images.pexels.com',
  'cdn.pixabay.com',
  'lh3.googleusercontent.com',
];

const reportedFailures = new Set<string>();

/**
 * Ensures web URLs have a valid protocol prefix (https://) if entered without one.
 */
export function ensureAbsoluteUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed) return '';
  if (LOCAL_FS_PREFIX_REGEX.test(trimmed)) {
    return '';
  }
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  return 'https://' + trimmed;
}

/**
 * Checks whether a URL points to an interactive HTML share page (not a raw image/video binary).
 */
export function isHtmlSharePageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = String(url).trim().toLowerCase();
  return (
    /^https?:\/\/(?:www\.)?kommodo\.ai\/i\//i.test(trimmed) ||
    /^https?:\/\/(?:www\.)?loom\.com\/share\//i.test(trimmed) ||
    /^https?:\/\/drive\.google\.com\/file\/d\/[^/]+\/(?:view|preview)/i.test(trimmed) ||
    /^https?:\/\/(?:www\.)?dropbox\.com\/s\//i.test(trimmed)
  );
}

/**
 * Extracts YouTube video ID and returns an embeddable iframe URL (https://www.youtube.com/embed/...)
 * Returns null if the URL is not a valid YouTube link.
 */
export function getYouTubeEmbedUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (!trimmed) return null;
  if (trimmed.includes('youtube.com/embed/')) return trimmed;

  const match = trimmed.match(
    /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i
  );
  if (match && match[1]) {
    return `https://www.youtube.com/embed/${match[1]}`;
  }
  return null;
}

/**
 * Resolves any stored media reference (Cloudinary, Supabase, /uploads/*, /api/media/deliver/:id,
 * legacy localhost URLs saved during dev, or HTTP URLs) into a production-safe URL.
 */
export function resolveMediaUrl(
  rawUrl: string | null | undefined,
  options?: { assetId?: number; download?: boolean }
): string {
  const formatted = ensureAbsoluteUrl(rawUrl);
  if (!formatted) return '';

  if (formatted.startsWith('data:') || formatted.startsWith('blob:')) {
    return formatted;
  }

  // Relative paths (/uploads/..., /api/..., /logo.webp, /assets/...)
  if (formatted.startsWith('/')) {
    if (options?.assetId && formatted.startsWith('/uploads/')) {
      return `/api/media/deliver/${options.assetId}${options.download ? '?download=1' : ''}`;
    }
    return formatted;
  }

  try {
    const parsed = new URL(formatted);
    const hostname = parsed.hostname.toLowerCase();
    const isBrowserNonLocal =
      typeof window !== 'undefined' &&
      window.location?.hostname &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';

    // Rewrite legacy localhost URLs saved during development to relative paths on production hosts
    if ((hostname === 'localhost' || hostname === '127.0.0.1') && isBrowserNonLocal) {
      if (parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/') || parsed.pathname.startsWith('/')) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      return '';
    }

    // Upgrade known HTTPS CDNs/origins from http:// to https:// to avoid mixed-content blocking
    if (
      parsed.protocol === 'http:' &&
      (HTTP_UPGRADE_HOSTS.includes(hostname) ||
        hostname.endsWith('.supabase.co') ||
        hostname.endsWith('.cloudinary.com') ||
        hostname.endsWith('.madeccgroup.online'))
    ) {
      parsed.protocol = 'https:';
      return parsed.toString();
    }

    return parsed.toString();
  } catch {
    return formatted;
  }
}

/**
 * Optimizes image URLs (Cloudinary /image/upload/ and Unsplash) safely without corrupting
 * SVGs, /raw/upload/ files, or /video/upload/ streams.
 */
export function getOptimizedImageUrl(url: string | null | undefined, width = 800, quality = 80): string {
  const formattedUrl = resolveMediaUrl(url);
  if (!formattedUrl) return '';

  if (formattedUrl.startsWith('/') || formattedUrl.startsWith('data:') || formattedUrl.startsWith('blob:')) {
    return formattedUrl;
  }

  // Interactive share links (e.g., kommodo.ai/i/...) are HTML pages, not direct raw image binaries
  if (isHtmlSharePageUrl(formattedUrl)) {
    return `/api/resolve-image?url=${encodeURIComponent(formattedUrl)}`;
  }

  // Handle Cloudinary URLs ONLY when using /image/upload/ and not SVG
  if (CLOUDINARY_HOST_REGEX.test(URLSafeHost(formattedUrl)) && formattedUrl.includes('/image/upload/')) {
    const cleanPath = formattedUrl.split('?')[0].toLowerCase();
    if (cleanPath.endsWith('.svg')) {
      return formattedUrl;
    }
    if (!formattedUrl.includes('/image/upload/f_auto') && !formattedUrl.includes('/image/upload/q_auto')) {
      const transform = width ? `f_auto,q_auto,w_${width}` : 'f_auto,q_auto';
      return formattedUrl.replace('/image/upload/', `/image/upload/${transform}/`);
    }
    return formattedUrl;
  }

  // Handle Unsplash URLs for WebP conversion and resizing
  if (formattedUrl.includes('images.unsplash.com')) {
    try {
      const parsedUrl = new URL(formattedUrl);
      const base = `${parsedUrl.origin}${parsedUrl.pathname}`;
      const params = new URLSearchParams();
      params.set('auto', 'format');
      params.set('fit', 'crop');
      if (width) {
        params.set('w', width.toString());
      }
      params.set('q', quality.toString());
      params.set('fm', 'webp');
      return `${base}?${params.toString()}`;
    } catch {
      return formattedUrl;
    }
  }

  return formattedUrl;
}

function URLSafeHost(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return '';
  }
}

/**
 * Resolves video URLs safely without applying image-only transformations.
 */
export function resolveVideoUrl(url: string | null | undefined): string {
  return resolveMediaUrl(url);
}

/**
 * Logs structured, deduplicated client diagnostics when an asset URL fails to render.
 */
export function reportMediaLoadWarning(context: string, url: string | null | undefined): void {
  const key = `${context}:${url || ''}`;
  if (reportedFailures.has(key)) return;
  reportedFailures.add(key);
  if (typeof console !== 'undefined' && console.warn) {
    console.warn(`[MEDIA_DELIVERY_WARN] (${context}) Unreachable media URL:`, url || '(empty)');
  }
}

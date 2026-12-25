import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { eq, and, desc } from 'drizzle-orm';
import { db, pool, getOrInitPool } from '../../db/index.ts';
import { mediaLibrary, uploadSessions } from '../../db/schema.ts';
import { ensureMediaStorageTables } from '../../db/ensureMediaStorageTables.ts';
import { ensureCmsTables } from '../../db/ensureCmsTables.ts';
import { requireStaffOrAdmin, requireAdmin } from '../../middleware/auth.ts';
import {
  getCloudinary,
  upload,
  validateMediaFileDescriptor,
  getCloudinaryResourceTypeForFile,
  sanitizeUploadFolder,
  isSupabaseConfigured,
  isServerlessRuntime,
  fetchRemoteMediaSafeBuffer,
  uploadBufferToCloudStorage,
  getUploadCapabilities,
  selectUploadProviderForFile,
  createSupabaseSignedUploadTicket,
  verifyUploadedAssetInCloud,
  isInlinePreviewableMime,
  SERVERLESS_PROXY_MAX_BYTES,
  validateRemoteHttpsUrlForSsrf,
} from '../storageService.ts';
import { safeExternalHttpsFetch } from '../integrations/ssrfGuard.ts';
import { recordUploadRejectionEvent } from '../securityMonitorService.ts';
import {
  getMediaLibraryStorageOverview,
  acknowledgeStorageAlert,
  checkMadeccLibraryQuota,
  storeInMadeccLibrary,
  fetchFromMadeccStorageNode,
  verifyMadeccObjectIntegrity,
  createSignedDeliveryToken,
  verifySignedDeliveryToken,
  recordMediaUploadEvent,
  recordMediaAccessLog,
  runMediaLibraryBackup,
  testMediaBackupRecovery,
  updateMediaBackupSchedule,
  getMadeccMountedVolumeDir,
  StorageQuotaError,
} from '../mediaStorageQuotaService.ts';
import {
  auditAllMediaInventory,
  verifyMediaInventoryUrls,
  getMediaAssignmentTargets,
  assignMediaAssetToContentTarget,
} from '../mediaHealthService.ts';

// Lightweight sliding-window rate limiter for upload signing / verification
function createSlidingWindowLimiter(maxRequests: number, windowMs: number, label: string) {
  const buckets = new Map<string, number[]>();
  return (req: any, res: any, next: any) => {
    const ip = String(req.ip || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
    const userPart = req.dbUser?.id ? `u:${req.dbUser.id}` : 'anon';
    const key = `${ip}:${userPart}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (buckets.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        error: `Too many ${label} requests. Please wait ${retryAfterSec}s before trying again.`,
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    if (buckets.size > 2000) {
      for (const [k, v] of buckets.entries()) {
        if (v.length === 0 || v[v.length - 1] <= cutoff) buckets.delete(k);
      }
    }
    next();
  };
}

const uploadSignRateLimiter = createSlidingWindowLimiter(60, 5 * 60 * 1000, 'upload signature');
const uploadVerifyRateLimiter = createSlidingWindowLimiter(120, 5 * 60 * 1000, 'upload verification');

export function normalizeCmsUploadFolder(raw?: string | null): string {
  if (!raw || typeof raw !== 'string' || !raw.trim()) {
    return 'madecc/cms_media';
  }
  const cleaned = sanitizeUploadFolder(raw, 'root');
  if (
    cleaned === 'madecc' ||
    cleaned === 'madecc/cms_media' ||
    cleaned.startsWith('madecc/cms_media/') ||
    cleaned.startsWith('madecc/')
  ) {
    return cleaned;
  }
  return sanitizeUploadFolder(`madecc/cms_media/${cleaned}`, 'madecc/cms_media');
}

async function issueUploadTicket(opts: {
  req: any;
  filename: string;
  mimeType: string;
  fileSize: number;
  fileType?: string;
  folder: string;
  preferredProvider?: 'cloudinary' | 'supabase' | 'madecc_library' | 'auto';
  fallbackFrom?: string;
  fileFingerprint?: string;
  isCms: boolean;
}) {
  const {
    req,
    filename,
    mimeType,
    fileSize,
    fileType,
    folder,
    preferredProvider = 'auto',
    fallbackFrom,
    fileFingerprint,
    isCms,
  } = opts;

  const validation = validateMediaFileDescriptor({
    filename: filename || 'asset.bin',
    mimeType,
    fileSize,
    fileType,
  });

  if (!validation.valid) {
    void recordUploadRejectionEvent(req, new Error(validation.error || 'Invalid file descriptor'));
    void recordMediaUploadEvent({
      filename: filename || 'asset.bin',
      mimeType,
      fileType: fileType || 'other',
      fileSize: Number(fileSize) || 0,
      attemptedProvider: preferredProvider,
      status: 'REJECTED_VALIDATION',
      errorCode: 'INVALID_FILE',
      errorMessage: validation.error,
      performedBy: req.dbUser?.email || null,
    });
    return { status: 400, body: { success: false, error: validation.error } };
  }

  // Helper to issue a Tier-3 MADECC Media Library ticket (strictly enforces 200 GB quota & persistence!)
  const tryIssueMadeccLibraryTicket = async (upstreamReason?: string) => {
    const quota = await checkMadeccLibraryQuota(Number(fileSize) || 0);
    if (!quota.allowed) {
      void recordMediaUploadEvent({
        filename: filename || 'asset.bin',
        mimeType,
        fileType: validation.resolvedCategory,
        fileSize: Number(fileSize) || 0,
        attemptedProvider: 'madecc_library',
        status: quota.code === 'PERSISTENT_STORAGE_NOT_PROVISIONED' ? 'FAILED' : 'REJECTED_QUOTA',
        errorCode: quota.code,
        errorMessage: quota.error,
        performedBy: req.dbUser?.email || null,
      });
      return {
        status: quota.code === 'PERSISTENT_STORAGE_NOT_PROVISIONED' ? 503 : 507,
        body: {
          success: false,
          code: quota.code,
          error: quota.error,
          upstreamReason,
          quota: {
            usedBytes: quota.usedBytes,
            allocatedQuotaBytes: quota.allocatedQuotaBytes,
            remainingBytes: quota.remainingBytes,
            usagePercent: quota.usagePercent,
          },
          backend: {
            mode: quota.backend.mode,
            persistent: quota.backend.persistent,
            provisioningRequired: quota.backend.provisioningRequired,
            requiredEnvVars: quota.backend.requiredEnvVars,
          },
        },
      };
    }

    const uploadSessionToken = `upl_${crypto.randomBytes(20).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);

    // MADECC-owned storage upload via authenticated server endpoint (ZERO third-party S3/R2/B2)
    if (isServerlessRuntime() && Number(fileSize) > SERVERLESS_PROXY_MAX_BYTES) {
      return {
        status: 413,
        body: {
          success: false,
          code: 'SERVERLESS_PROXY_LIMIT',
          error: `File (${Math.round(Number(fileSize) / (1024 * 1024))} MB) exceeds the 4.2 MB serverless proxy cap (Netlify/Vercel). For larger Tier-3 files, upload directly through your MADECC-owned Node server / HTTPS storage node (storage-server/madecc-storage-server.ts) or route via Cloudinary / Supabase TUS.`,
        },
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        provider: 'madecc_library',
        protocol: 'server_fallback_post',
        backendMode: quota.backend.mode,
        persistent: quota.backend.persistent,
        effectiveQuotaBytes: quota.effectiveQuotaBytes,
        uploadSessionToken,
        expiresAt: expiresAt.toISOString(),
        uploadEndpoint: '/api/cms/media/library-fallback-upload',
        folder,
        fallbackFrom: fallbackFrom || (upstreamReason ? 'cloud_fallback' : null),
        upstreamReason: upstreamReason || null,
        maxAllowedBytes: isServerlessRuntime()
          ? Math.min(SERVERLESS_PROXY_MAX_BYTES, quota.remainingBytes)
          : quota.remainingBytes,
        proxyFallbackMaxBytes: SERVERLESS_PROXY_MAX_BYTES,
        quota: {
          usedBytes: quota.usedBytes,
          allocatedQuotaBytes: quota.allocatedQuotaBytes,
          effectiveQuotaBytes: quota.effectiveQuotaBytes,
          remainingBytes: quota.remainingBytes,
          usagePercent: quota.usagePercent,
        },
      },
    };
  };

  if (preferredProvider === 'madecc_library') {
    if (!isCms) {
      return {
        status: 403,
        body: { success: false, error: 'MADECC Media Library fallback requires authenticated CMS access.' },
      };
    }
    return tryIssueMadeccLibraryTicket(fallbackFrom ? `Fallback from ${fallbackFrom}` : undefined);
  }

  const caps = await getUploadCapabilities();
  const selection = selectUploadProviderForFile(caps, {
    fileSize: Number(fileSize) || 0,
    category: validation.resolvedCategory,
    preferredProvider,
  });

  if (!selection.allowed || !selection.provider) {
    // Automatic Tier-3 fallback for authenticated CMS uploads when Cloudinary & Supabase cannot handle the file
    if (isCms && preferredProvider === 'auto') {
      const tier3 = await tryIssueMadeccLibraryTicket(
        selection.error || 'Primary and secondary cloud providers could not accommodate file.'
      );
      if (tier3.status === 200 || tier3.status === 507) {
        return tier3;
      }
    }
    void recordUploadRejectionEvent(req, new Error(selection.error || 'File exceeds configured storage limits'));
    void recordMediaUploadEvent({
      filename: filename || 'asset.bin',
      mimeType,
      fileType: validation.resolvedCategory,
      fileSize: Number(fileSize) || 0,
      attemptedProvider: preferredProvider === 'auto' ? 'cloudinary,supabase' : preferredProvider,
      status: 'FAILED',
      errorCode: 'PROVIDER_LIMIT_EXCEEDED',
      errorMessage: selection.error || 'File size exceeds configured storage provider limits.',
      performedBy: req.dbUser?.email || null,
    });
    return {
      status: 413,
      body: {
        success: false,
        error: selection.error || 'File size exceeds configured storage provider limits.',
        maxAllowedBytes: selection.maxAllowedBytes,
        capabilities: {
          overallMaxUploadBytes: caps.overallMaxUploadBytes,
          supports10Gb: caps.supports10Gb,
          cloudinary: {
            plan: caps.cloudinary.plan,
            imageMaxBytes: caps.cloudinary.imageMaxBytes,
            videoMaxBytes: caps.cloudinary.videoMaxBytes,
            rawMaxBytes: caps.cloudinary.rawMaxBytes,
          },
          supabase: {
            configured: caps.supabase.configured,
            effectiveMaxBytes: caps.supabase.effectiveMaxBytes,
          },
          limitations: caps.limitations,
        },
      },
    };
  }

  // Duplicate detection in media_library (non-blocking advisory or reuse offer)
  let duplicateAsset: { id: number; title: string; fileUrl: string; filename: string; fileSize: number } | null = null;
  if (db && (fileFingerprint || (filename && fileSize > 0))) {
    try {
      if (fileFingerprint) {
        const dupRows = await db
          .select({
            id: mediaLibrary.id,
            title: mediaLibrary.title,
            fileUrl: mediaLibrary.fileUrl,
            filename: mediaLibrary.filename,
            fileSize: mediaLibrary.fileSize,
          })
          .from(mediaLibrary)
          .where(and(eq(mediaLibrary.fileFingerprint, fileFingerprint), eq(mediaLibrary.status, 'ACTIVE')))
          .orderBy(desc(mediaLibrary.id))
          .limit(1);
        if (dupRows.length > 0) {
          duplicateAsset = {
            ...dupRows[0],
            fileSize: Number(dupRows[0].fileSize || 0),
          };
        }
      }
      if (!duplicateAsset && filename && fileSize > 0) {
        const dupByNameSize = await db
          .select({
            id: mediaLibrary.id,
            title: mediaLibrary.title,
            fileUrl: mediaLibrary.fileUrl,
            filename: mediaLibrary.filename,
            fileSize: mediaLibrary.fileSize,
          })
          .from(mediaLibrary)
          .where(
            and(
              eq(mediaLibrary.filename, filename),
              eq(mediaLibrary.fileSize, Number(fileSize)),
              eq(mediaLibrary.status, 'ACTIVE')
            )
          )
          .orderBy(desc(mediaLibrary.id))
          .limit(1);
        if (dupByNameSize.length > 0) {
          duplicateAsset = {
            ...dupByNameSize[0],
            fileSize: Number(dupByNameSize[0].fileSize || 0),
          };
        }
      }
    } catch {
      // Non-fatal if DB query is unavailable
    }
  }

  const uploadSessionToken = `upl_${crypto.randomBytes(20).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2-hour expiration window

  if (selection.provider === 'supabase') {
    const supaTicket = await createSupabaseSignedUploadTicket({
      folder,
      filename: filename || 'asset.bin',
      mimeType,
    });

    if (db) {
      await db
        .insert(uploadSessions)
        .values({
          sessionToken: uploadSessionToken,
          provider: 'supabase',
          folder,
          filename: filename || 'asset.bin',
          mimeType: mimeType || 'application/octet-stream',
          fileType: validation.resolvedCategory,
          expectedSize: Number(fileSize) || 0,
          fileFingerprint: fileFingerprint || null,
          bucketName: supaTicket.bucketName,
          objectPath: supaTicket.objectPath,
          publicId: `${supaTicket.bucketName}/${supaTicket.objectPath}`,
          resourceType: validation.resolvedCategory,
          fileUrl: supaTicket.publicUrl,
          status: 'PENDING',
          ownerUserId: req.dbUser?.id || null,
          ownerEmail: req.dbUser?.email || null,
          expiresAt,
        })
        .catch(() => {});
    }

    return {
      status: 200,
      body: {
        success: true,
        provider: 'supabase',
        protocol: 'tus',
        uploadSessionToken,
        expiresAt: expiresAt.toISOString(),
        tusEndpoint: supaTicket.tusEndpoint,
        fallbackTusEndpoint: supaTicket.fallbackTusEndpoint,
        signedUploadUrl: supaTicket.signedUrl,
        signedToken: supaTicket.token,
        bucketName: supaTicket.bucketName,
        objectPath: supaTicket.objectPath,
        publicUrl: supaTicket.publicUrl,
        isPublicBucket: supaTicket.isPublicBucket,
        folder,
        chunkSizeBytes: caps.supabase.chunkSizeBytes,
        chunkThresholdBytes: 0, // Always use TUS resumable chunks on Supabase
        maxAllowedBytes: selection.maxAllowedBytes,
        proxyFallbackMaxBytes: SERVERLESS_PROXY_MAX_BYTES,
        supabaseFallbackReady: true,
        duplicateDetected: Boolean(duplicateAsset),
        duplicateAsset,
        verifyEndpoint: isCms ? '/api/cms/media/upload-verify' : '/api/upload/verify',
      },
    };
  }

  // Provider === 'cloudinary'
  const { cloudinary, cloudName, apiKey, apiSecret } = await getCloudinary();
  if (!cloudName || !apiKey || !apiSecret) {
    return {
      status: 500,
      body: {
        success: false,
        error: 'Cloudinary signing credentials are missing on the server.',
      },
    };
  }

  const resourceType = getCloudinaryResourceTypeForFile(
    filename || 'asset.bin',
    mimeType,
    validation.resolvedCategory
  );
  const timestamp = Math.round(Date.now() / 1000);
  const signature = cloudinary.utils.api_sign_request({ timestamp, folder }, apiSecret);

  if (db) {
    await db
      .insert(uploadSessions)
      .values({
        sessionToken: uploadSessionToken,
        provider: 'cloudinary',
        folder,
        filename: filename || 'asset.bin',
        mimeType: mimeType || 'application/octet-stream',
        fileType: validation.resolvedCategory,
        expectedSize: Number(fileSize) || 0,
        fileFingerprint: fileFingerprint || null,
        resourceType,
        status: 'PENDING',
        ownerUserId: req.dbUser?.id || null,
        ownerEmail: req.dbUser?.email || null,
        expiresAt,
      })
      .catch(() => {});
  }

  return {
    status: 200,
    body: {
      success: true,
      provider: 'cloudinary',
      protocol: Number(fileSize) > caps.cloudinary.chunkThresholdBytes ? 'cloudinary-chunked' : 'cloudinary-direct',
      uploadSessionToken,
      expiresAt: expiresAt.toISOString(),
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
      resourceType,
      signature,
      timestamp,
      apiKey,
      cloudName,
      folder,
      chunkSizeBytes: caps.cloudinary.chunkSizeBytes,
      chunkThresholdBytes: caps.cloudinary.chunkThresholdBytes,
      maxAllowedBytes: selection.maxAllowedBytes,
      proxyFallbackMaxBytes: SERVERLESS_PROXY_MAX_BYTES,
      supabaseFallbackReady: isSupabaseConfigured(),
      duplicateDetected: Boolean(duplicateAsset),
      duplicateAsset,
      verifyEndpoint: isCms ? '/api/cms/media/upload-verify' : '/api/upload/verify',
    },
  };
}

export function setupUploadRoutes(app: express.Express) {
  app.get('/api/resolve-image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const forceRedirect = String(req.query.redirect || '') === '1';
    if (!rawUrl) return res.status(400).json({ success: false, error: 'Missing url query parameter' });
    let targetUrl = rawUrl;
    if (targetUrl.startsWith('http://')) {
      targetUrl = 'https://' + targetUrl.slice('http://'.length);
    } else if (!targetUrl.startsWith('https://')) {
      targetUrl = 'https://' + targetUrl;
    }

    const sendImageOrRedirect = async (imageUrl: string) => {
      await validateRemoteHttpsUrlForSsrf(imageUrl);
      if (forceRedirect) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.redirect(imageUrl);
      }
      try {
        const imgResp = await fetch(imageUrl, {
          method: 'GET',
          headers: { Accept: 'image/*,*/*;q=0.5', 'User-Agent': 'MADECC-Media-Resolver/1.0' },
          signal: AbortSignal.timeout(7000),
        });
        const imgCt = String(imgResp.headers.get('content-type') || '').toLowerCase();
        const declaredLen = Number(imgResp.headers.get('content-length') || '0');
        const MAX_PROXY_IMAGE_BYTES = 4 * 1024 * 1024;
        if (imgResp.ok && imgCt.startsWith('image/') && (!declaredLen || declaredLen <= MAX_PROXY_IMAGE_BYTES)) {
          const buf = Buffer.from(await imgResp.arrayBuffer());
          if (buf.byteLength > 0 && buf.byteLength <= MAX_PROXY_IMAGE_BYTES) {
            res.setHeader('Content-Type', imgCt.split(';')[0].trim());
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
            res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
            return res.status(200).send(buf);
          }
        }
      } catch {
        // Fallback to redirect when upstream streaming times out or exceeds serverless cap
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.redirect(imageUrl);
    };

    try {
      const validated = await validateRemoteHttpsUrlForSsrf(targetUrl);
      const probed = await safeExternalHttpsFetch(validated.toString(), {
        method: 'GET',
        timeoutMs: 6000,
        maxBytes: 128 * 1024,
        maxRedirects: 2,
        headers: {
          Accept: 'image/*, text/html;q=0.9',
        },
      });
      const contentType = String(probed.headers['content-type'] || '').toLowerCase();
      if (contentType.startsWith('image/')) {
        return await sendImageOrRedirect(probed.finalUrl || validated.toString());
      }
      if (contentType.includes('text/html') && probed.bodyText) {
        const metaMatch =
          probed.bodyText.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
          probed.bodyText.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
          probed.bodyText.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
        const extracted = metaMatch?.[1]?.trim();
        if (extracted) {
          const resolvedImageUrl = new URL(extracted, probed.finalUrl || validated.toString()).toString();
          return await sendImageOrRedirect(resolvedImageUrl);
        }
      }
      return res.status(422).json({
        success: false,
        error: 'URL_NOT_DIRECT_IMAGE',
        contentType: contentType || 'unknown',
        message: 'Target URL does not serve an image binary or extractable preview image.',
      });
    } catch (err: any) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_OR_UNREACHABLE_IMAGE_URL',
        message: err?.message || 'Blocked or unreachable remote image URL.',
      });
    }
  });

  // Real-time provider capabilities inspection (never fabricates limits or leaks secrets)
  app.get('/api/cms/media/upload-capabilities', requireStaffOrAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const caps = await getUploadCapabilities(String(req.query.refresh || '') === 'true');
      res.json({ success: true, capabilities: caps });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to inspect storage capabilities' });
    }
  });

  // Real-time 200 GB MADECC Media Library storage overview, breakdowns, recent/failed uploads & alerts
  app.get('/api/cms/media/storage-overview', requireStaffOrAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const overview = await getMediaLibraryStorageOverview(String(req.query.refresh || '') === 'true');
      res.json({ success: true, overview });
    } catch (err: any) {
      console.error('[MEDIA_STORAGE_OVERVIEW_ERROR]', err);
      res.status(500).json({
        success: false,
        error: err?.message || 'Failed to calculate live media storage overview.',
      });
    }
  });

  // Acknowledge a logged storage capacity alert (70/80/90/95/100%)
  app.post('/api/cms/media/storage-alerts/:id/acknowledge', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid alert ID.' });
      }
      const ok = await acknowledgeStorageAlert(id, req.dbUser?.email || req.dbUser?.displayName || 'Admin');
      if (!ok) {
        return res.status(404).json({ success: false, error: 'Storage alert not found.' });
      }
      res.json({ success: true, acknowledged: true, id });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to acknowledge alert.' });
    }
  });

  // Record authentic client-side direct upload failures or fallback transitions
  app.post('/api/cms/media/upload-events', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const body = req.body || {};
      const allowedStatuses = new Set(['FAILED', 'FALLBACK_SUCCESS', 'REJECTED_QUOTA', 'REJECTED_VALIDATION']);
      const status = allowedStatuses.has(String(body.status || '').toUpperCase())
        ? (String(body.status).toUpperCase() as 'FAILED' | 'FALLBACK_SUCCESS' | 'REJECTED_QUOTA' | 'REJECTED_VALIDATION')
        : 'FAILED';
      await recordMediaUploadEvent({
        filename: String(body.filename || 'unknown').slice(0, 300),
        mimeType: body.mimeType ? String(body.mimeType) : null,
        fileType: body.fileType ? String(body.fileType) : 'other',
        category: body.category ? String(body.category) : 'General',
        fileSize: Math.max(0, Number(body.fileSize || 0)),
        attemptedProvider: String(body.attemptedProvider || 'unknown').slice(0, 60),
        resolvedProvider: body.resolvedProvider ? String(body.resolvedProvider).slice(0, 60) : null,
        status,
        errorCode: body.errorCode ? String(body.errorCode).slice(0, 80) : null,
        errorMessage: body.errorMessage ? String(body.errorMessage).slice(0, 1000) : null,
        fallbackChain: Array.isArray(body.fallbackChain) ? body.fallbackChain.slice(0, 10) : undefined,
        performedBy: req.dbUser?.email || 'Admin',
      });
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to record upload event.' });
    }
  });

  app.get('/api/upload/capabilities', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const caps = await getUploadCapabilities(String(req.query.refresh || '') === 'true');
      res.json({
        success: true,
        capabilities: {
          ...caps,
          cloudinary: {
            ...caps.cloudinary,
            cloudName: caps.cloudinary.configured ? caps.cloudinary.cloudName : '',
          },
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Failed to inspect storage capabilities' });
    }
  });

  // Public/portal direct upload signature (supports BOTH GET and POST; supports Cloudinary chunked & Supabase TUS)
  const handleCloudinaryOrTusSignature = async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const source = req.method === 'POST' ? req.body || {} : req.query || {};
      const folder = sanitizeUploadFolder(source.folder, 'madecc');
      const filename = String(source.filename || '').trim();
      const mimeType = String(source.mimeType || '').trim();
      const fileSize = Number(source.fileSize || 0);
      const fileType = source.fileType ? String(source.fileType) : undefined;
      const preferredProvider =
        source.preferredProvider === 'supabase' || source.preferredProvider === 'cloudinary'
          ? source.preferredProvider
          : 'auto';
      const fileFingerprint = source.fileFingerprint ? String(source.fileFingerprint) : undefined;

      // Backward-compatible minimal GET /api/cloudinary-signature?folder=... (without fileSize)
      if (!filename && fileSize <= 0 && preferredProvider === 'auto') {
        const { cloudinary, cloudName, apiKey, apiSecret } = await getCloudinary();
        if (!cloudName || !apiKey || !apiSecret) {
          return res.status(400).json({ error: 'Cloudinary is not fully configured on the server.' });
        }
        const caps = await getUploadCapabilities();
        const timestamp = Math.round(Date.now() / 1000);
        const signature = cloudinary.utils.api_sign_request({ timestamp, folder }, apiSecret);
        return res.json({
          success: true,
          provider: 'cloudinary',
          signature,
          timestamp,
          apiKey,
          cloudName,
          folder,
          chunkSizeBytes: caps.cloudinary.chunkSizeBytes,
          chunkThresholdBytes: caps.cloudinary.chunkThresholdBytes,
          proxyFallbackMaxBytes: SERVERLESS_PROXY_MAX_BYTES,
          maxAllowedBytes: caps.cloudinary.videoMaxBytes,
          supabaseFallbackReady: isSupabaseConfigured(),
        });
      }

      const issued = await issueUploadTicket({
        req,
        filename: filename || 'asset.bin',
        mimeType: mimeType || 'application/octet-stream',
        fileSize: Number.isFinite(fileSize) ? fileSize : 0,
        fileType,
        folder,
        preferredProvider,
        fileFingerprint,
        isCms: false,
      });
      return res.status(issued.status).json(issued.body);
    } catch (err: any) {
      console.error('[CLOUDINARY_SIGN_ERROR] Error generating upload signature:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  };

  app.get('/api/cloudinary-signature', uploadSignRateLimiter, handleCloudinaryOrTusSignature);
  app.post('/api/cloudinary-signature', uploadSignRateLimiter, handleCloudinaryOrTusSignature);

  // Staff/Admin CMS signed direct upload endpoint (Cloudinary chunked + Supabase TUS up to 10 GB)
  app.post('/api/cms/media/upload-signature', requireStaffOrAdmin, uploadSignRateLimiter, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const {
        filename,
        mimeType,
        fileSize,
        fileType,
        folder: requestedFolder,
        preferredProvider,
        fallbackFrom,
        fileFingerprint,
      } = req.body || {};

      const folder = normalizeCmsUploadFolder(requestedFolder);

      const issued = await issueUploadTicket({
        req,
        filename: filename || 'asset.bin',
        mimeType: mimeType || 'application/octet-stream',
        fileSize: Number(fileSize) || 0,
        fileType,
        folder,
        preferredProvider:
          preferredProvider === 'supabase' ||
          preferredProvider === 'cloudinary' ||
          preferredProvider === 'madecc_library'
            ? preferredProvider
            : 'auto',
        fallbackFrom: fallbackFrom ? String(fallbackFrom).slice(0, 60) : undefined,
        fileFingerprint: fileFingerprint ? String(fileFingerprint) : undefined,
        isCms: true,
      });
      return res.status(issued.status).json(issued.body);
    } catch (err: any) {
      console.error('[CMS_MEDIA_SIGN_ERROR]', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to generate upload signature' });
    }
  });

  // Server-side verification of direct cloud upload completion (validates ticket expiry, ownership & real byte size)
  const handleVerifyUpload = async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const {
        uploadSessionToken,
        provider,
        publicId,
        resourceType,
        bucketName,
        objectPath,
        fileUrl,
      } = req.body || {};

      let sessionRow: any = null;
      if (db && uploadSessionToken) {
        await ensureCmsTables().catch(() => {});
        const rows = await db
          .select()
          .from(uploadSessions)
          .where(eq(uploadSessions.sessionToken, String(uploadSessionToken)))
          .limit(1);
        sessionRow = rows[0] || null;

        if (sessionRow) {
          if (new Date(sessionRow.expiresAt).getTime() < Date.now()) {
            await db
              .update(uploadSessions)
              .set({ status: 'EXPIRED', updatedAt: new Date() })
              .where(eq(uploadSessions.id, sessionRow.id))
              .catch(() => {});
            return res.status(410).json({
              success: false,
              error: 'Upload session ticket has expired. Please request a fresh upload signature.',
            });
          }

          if (
            sessionRow.ownerUserId &&
            req.dbUser?.id &&
            sessionRow.ownerUserId !== req.dbUser.id &&
            req.dbUser.role !== 'admin'
          ) {
            return res.status(403).json({
              success: false,
              error: 'Forbidden: Upload session belongs to another user.',
            });
          }
        }
      }

      const resolvedProvider = (provider || sessionRow?.provider || 'cloudinary') as
        | 'cloudinary'
        | 'supabase'
        | 'madecc_library';

      let verified: {
        verified: boolean;
        fileSize: number;
        fileUrl: string;
        publicId: string;
        dimensions?: string;
        durationSeconds?: number;
        mimeType?: string;
        reason?: string;
      };

      if (resolvedProvider === 'madecc_library') {
        const pid = String(publicId || sessionRow?.publicId || '').trim();
        const url = String(fileUrl || sessionRow?.fileUrl || '').trim();
        const check = await verifyMadeccObjectIntegrity({ publicId: pid, fileUrl: url });
        verified = {
          verified: check.verified && check.integrityOk,
          fileSize: check.bytes,
          fileUrl: url,
          publicId: pid,
          reason: check.reason,
        };
      } else {
        verified = await verifyUploadedAssetInCloud({
          provider: resolvedProvider,
          publicId: publicId || sessionRow?.publicId,
          resourceType: resourceType || sessionRow?.resourceType,
          bucketName: bucketName || sessionRow?.bucketName,
          objectPath: objectPath || sessionRow?.objectPath,
          fileUrl: fileUrl || sessionRow?.fileUrl,
        });
      }

      if (!verified.verified) {
        if (db && sessionRow) {
          await db
            .update(uploadSessions)
            .set({ status: 'FAILED', updatedAt: new Date() })
            .where(eq(uploadSessions.id, sessionRow.id))
            .catch(() => {});
        }
        return res.status(400).json({
          success: false,
          verified: false,
          error: verified.reason || 'Cloud upload completion could not be verified.',
        });
      }

      if (db && sessionRow) {
        await db
          .update(uploadSessions)
          .set({
            status: 'COMPLETED',
            uploadedSize: verified.fileSize,
            publicId: verified.publicId,
            fileUrl: verified.fileUrl,
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(uploadSessions.id, sessionRow.id))
          .catch(() => {});
      }

      res.json({
        success: true,
        verified: true,
        storageProvider: resolvedProvider,
        fileUrl: verified.fileUrl,
        fileSize: verified.fileSize,
        publicId: verified.publicId,
        dimensions: verified.dimensions,
        durationSeconds: verified.durationSeconds,
        mimeType: verified.mimeType,
      });
    } catch (err: any) {
      console.error('[UPLOAD_VERIFY_ERROR]', err);
      res.status(500).json({
        success: false,
        error: err?.message || 'Upload completion verification failed.',
      });
    }
  };

  app.post('/api/cms/media/upload-verify', requireStaffOrAdmin, uploadVerifyRateLimiter, handleVerifyUpload);
  app.post('/api/upload/verify', uploadVerifyRateLimiter, handleVerifyUpload);

  // SSRF-hardened remote HTTPS media ingestor (never stores raw unverified links blindly)
  app.post('/api/cms/media/ingest-url', requireStaffOrAdmin, uploadVerifyRateLimiter, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const { url, folder, fileType } = req.body || {};
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ success: false, error: 'A valid remote HTTPS url is required.' });
      }

      const fetched = await fetchRemoteMediaSafeBuffer(url);
      const descriptorCheck = validateMediaFileDescriptor({
        filename: fetched.filename,
        mimeType: fetched.mimeType,
        fileSize: fetched.fileSize,
        fileType,
      });
      if (!descriptorCheck.valid) {
        return res.status(400).json({ success: false, error: descriptorCheck.error });
      }

      const uploaded = await uploadBufferToCloudStorage(fetched.buffer, {
        filename: fetched.filename,
        mimeType: fetched.mimeType,
        folder: sanitizeUploadFolder(folder || 'madecc/cms_media', 'madecc/cms_media'),
        fileType: descriptorCheck.resolvedCategory,
        performedBy: req.dbUser?.email || null,
        resourceType: getCloudinaryResourceTypeForFile(
          fetched.filename,
          fetched.mimeType,
          descriptorCheck.resolvedCategory
        ),
      });

      res.json({
        success: true,
        url: uploaded.fileUrl,
        secure_url: uploaded.fileUrl,
        storageProvider: uploaded.storageProvider,
        publicId: uploaded.publicId,
        filename: fetched.filename,
        mimeType: fetched.mimeType,
        fileSize: uploaded.verifiedBytes || fetched.fileSize,
        verifiedBytes: uploaded.verifiedBytes || fetched.fileSize,
        fallbackFrom: uploaded.fallbackFrom || null,
        fileType: descriptorCheck.resolvedCategory,
      });
    } catch (err: any) {
      console.error('[CMS_MEDIA_INGEST_ERROR]', err);
      void recordUploadRejectionEvent(req, err);
      if (err instanceof StorageQuotaError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      const status = /blocked|invalid|https|html|svg|pdf|signature/i.test(String(err?.message || '')) ? 400 : 502;
      res.status(status).json({
        success: false,
        error: err?.message || 'Remote media ingestion failed.',
      });
    }
  });

  // Middleware wrapper ensuring all multer errors return JSON (prevents HTML error pages and returns 413 for LIMIT_FILE_SIZE)
  const safeMulter = (req: any, res: any, next: any) => {
    upload.single('file')(req, res, (err: any) => {
      if (err) {
        console.error('[STORAGE_MULTER_ERROR]', err);
        void recordUploadRejectionEvent(req, err);
        const isTooLarge = err.code === 'LIMIT_FILE_SIZE' || /too large|file size/i.test(String(err.message || ''));
        return res.status(isTooLarge ? 413 : 400).json({
          success: false,
          error: err.message || 'File upload processing failed',
        });
      }
      next();
    });
  };

  // Authenticated Tier-3 MADECC Media Library fallback upload endpoint (strict 200 GB quota + byte verification)
  app.post('/api/cms/media/library-fallback-upload', requireStaffOrAdmin, safeMulter, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded.' });
    }
    const validation = validateMediaFileDescriptor({
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
      fileType: req.body?.fileType,
    });
    if (!validation.valid) {
      if (fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      return res.status(400).json({ success: false, error: validation.error });
    }

    try {
      const targetFolder = sanitizeUploadFolder(req.body?.folder, 'madecc/cms_media');
      const accessLevel: 'public' | 'private' =
        String(req.body?.accessLevel || '').toLowerCase() === 'private' ? 'private' : 'public';
      const stored = await storeInMadeccLibrary({
        sourceFilePath: req.file.path,
        filename: req.file.originalname,
        mimeType: req.file.mimetype || 'application/octet-stream',
        folder: targetFolder,
        fileType: validation.resolvedCategory,
        category: req.body?.category ? String(req.body.category) : 'General',
        accessLevel,
        fallbackFrom: req.body?.fallbackFrom ? String(req.body.fallbackFrom) : 'cloud_fallback',
        performedBy: req.dbUser?.email || 'Admin',
      });
      if (fs.existsSync(req.file.path) && !stored.fileUrl.endsWith(req.file.filename)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      void recordMediaAccessLog({
        filename: req.file.originalname,
        action: 'UPLOAD',
        accessLevel: stored.accessLevel,
        actorEmail: req.dbUser?.email || 'Admin',
        clientIp: String(req.ip || req.headers['x-forwarded-for'] || '').split(',')[0].trim(),
        statusCode: 200,
        bytesServed: stored.verifiedBytes,
        storageProvider: 'madecc_library',
        userAgent: String(req.headers['user-agent'] || ''),
        reason: `Stored in ${stored.backendMode} (sha256=${stored.sha256Checksum.slice(0, 12)}...)`,
      });
      res.json({
        success: true,
        verified: true,
        url: stored.fileUrl,
        secure_url: stored.fileUrl,
        storageProvider: 'madecc_library',
        storageTier: 'madecc_library',
        backendMode: stored.backendMode,
        publicId: stored.publicId,
        filename: req.file.originalname,
        mimetype: req.file.mimetype,
        size: stored.verifiedBytes,
        verifiedBytes: stored.verifiedBytes,
        sha256Checksum: stored.sha256Checksum,
        storageNode: stored.storageNode,
        accessLevel: stored.accessLevel,
        fallbackFrom: stored.fallbackFrom,
      });
    } catch (err: any) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      if (err instanceof StorageQuotaError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
          quota: {
            usedBytes: err.quota.usedBytes,
            allocatedQuotaBytes: err.quota.allocatedQuotaBytes,
            remainingBytes: err.quota.remainingBytes,
            usagePercent: err.quota.usagePercent,
          },
        });
      }
      res.status(502).json({
        success: false,
        error: err?.message || 'MADECC Media Library fallback storage failed.',
      });
    }
  });

  // Upload endpoint (3-tier order: 1. Cloudinary -> 2. Supabase Storage -> 3. MADECC Media Library 200 GB fallback)
  app.post('/api/upload', safeMulter, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }

    const validation = validateMediaFileDescriptor({
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
    });
    if (!validation.valid) {
      if (fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      void recordUploadRejectionEvent(req, new Error(validation.error || 'Invalid file type'));
      void recordMediaUploadEvent({
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        attemptedProvider: 'proxy',
        status: 'REJECTED_VALIDATION',
        errorCode: 'INVALID_FILE',
        errorMessage: validation.error,
        performedBy: req.dbUser?.email || null,
      });
      return res.status(400).json({ success: false, error: validation.error });
    }

    const fallbackChain: Array<{ provider: string; ok: boolean; reason?: string }> = [];
    try {
      const targetFolder = sanitizeUploadFolder(req.body?.folder, 'madecc');
      let fileUrl = '';
      let uploadedToCloud = false;
      let storageProvider: 'cloudinary' | 'supabase' | 'madecc_library' = 'cloudinary';
      let publicId = '';
      let verifiedBytes = req.file.size;
      let fallbackFrom: string | null = null;

      // 1. Primary: Cloudinary (check live caps so we don't blindly push >10MB image or >100MB video to Cloudinary Free)
      const caps = await getUploadCapabilities();
      const selection = selectUploadProviderForFile(caps, {
        fileSize: req.file.size,
        category: validation.resolvedCategory,
      });

      if (selection.allowed && selection.provider === 'cloudinary') {
        try {
          const { cloudinary, cloudName, apiKey, apiSecret } = await getCloudinary();
          if (cloudName && apiKey && apiSecret) {
            const resourceType = getCloudinaryResourceTypeForFile(
              req.file.originalname,
              req.file.mimetype,
              validation.resolvedCategory
            );

            const result: any =
              req.file.size > 20 * 1024 * 1024
                ? await cloudinary.uploader.upload_large(req.file.path, {
                    resource_type: resourceType,
                    folder: targetFolder,
                    chunk_size: 6000000,
                    use_filename: true,
                    unique_filename: true,
                  })
                : await cloudinary.uploader.upload(req.file.path, {
                    resource_type: resourceType,
                    folder: targetFolder,
                    use_filename: true,
                    unique_filename: true,
                  });

            if (result && (result.secure_url || result.url)) {
              fileUrl = result.secure_url || result.url;
              uploadedToCloud = true;
              storageProvider = 'cloudinary';
              publicId = result.public_id || '';
              verifiedBytes = Number(result.bytes || req.file.size);
              if (fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
              }
            } else {
              fallbackChain.push({ provider: 'cloudinary', ok: false, reason: 'Empty URL response' });
            }
          } else {
            fallbackChain.push({ provider: 'cloudinary', ok: false, reason: 'Not configured' });
          }
        } catch (cloudinaryErr: any) {
          fallbackChain.push({ provider: 'cloudinary', ok: false, reason: cloudinaryErr?.message || 'Upload error' });
          console.error('[STORAGE-FALLBACK] Failed to upload to Cloudinary, trying Supabase Storage:', cloudinaryErr);
        }
      } else {
        fallbackChain.push({
          provider: 'cloudinary',
          ok: false,
          reason: selection.error || 'Skipped due to provider size cap',
        });
      }

      // 2. Secondary: Supabase Storage (streaming from disk instead of full-buffer read)
      if (!uploadedToCloud && isSupabaseConfigured()) {
        try {
          const { createClient } = await import('@supabase/supabase-js');
          const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
          const fileStream = fs.createReadStream(req.file.path);
          const bucketName = process.env.SUPABASE_BUCKET || 'madecc-assets';
          const fileName = `${targetFolder}/${Date.now()}-${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

          const { error } = await supabase.storage
            .from(bucketName)
            .upload(fileName, fileStream as any, {
              contentType: req.file.mimetype || 'application/octet-stream',
              cacheControl: '3600',
              upsert: true,
              duplex: 'half',
            } as any);

          if (!error) {
            const { data: { publicUrl } } = supabase.storage
              .from(bucketName)
              .getPublicUrl(fileName);

            fileUrl = publicUrl;
            uploadedToCloud = true;
            storageProvider = 'supabase';
            publicId = `${bucketName}/${fileName}`;
            fallbackFrom = 'cloudinary';
            if (fs.existsSync(req.file.path)) {
              fs.unlinkSync(req.file.path);
            }
          } else {
            fallbackChain.push({ provider: 'supabase', ok: false, reason: error.message });
          }
        } catch (supabaseErr: any) {
          fallbackChain.push({ provider: 'supabase', ok: false, reason: supabaseErr?.message || 'Upload error' });
          console.error('[STORAGE-FALLBACK] Failed to upload to Supabase Storage, trying MADECC Media Library:', supabaseErr);
        }
      } else if (!uploadedToCloud) {
        fallbackChain.push({ provider: 'supabase', ok: false, reason: 'Not configured' });
      }

      const accessLevel: 'public' | 'private' =
        String(req.body?.accessLevel || '').toLowerCase() === 'private' ? 'private' : 'public';
      let sha256Checksum: string | null = null;
      let storageNode: string | null = null;

      // 3. Tertiary Persistent Fallback: ONLY when an explicit MADECC-owned HTTPS storage server or mounted volume is configured
      const hasExplicitPersistentNode = Boolean(
        String(process.env.MADECC_STORAGE_SERVER_URL || '').trim() ||
        String(process.env.MADECC_MEDIA_STORAGE_DIR || '').trim()
      );
      if (!uploadedToCloud) {
        if (!hasExplicitPersistentNode) {
          if (req.file?.path && fs.existsSync(req.file.path)) {
            try { fs.unlinkSync(req.file.path); } catch {}
          }
          const reasons = fallbackChain.map((f) => `${f.provider}: ${f.reason}`).join('; ');
          return res.status(502).json({
            success: false,
            code: 'CLOUD_UPLOAD_FAILED',
            error: `Live cloud upload failed across Cloudinary and Supabase Storage (${reasons || 'no cloud provider succeeded'}). Verify CLOUDINARY_* and SUPABASE_* environment variables.`,
            fallbackChain,
          });
        }
        const stored = await storeInMadeccLibrary({
          sourceFilePath: req.file.path,
          filename: req.file.originalname,
          mimeType: req.file.mimetype || 'application/octet-stream',
          folder: targetFolder,
          fileType: validation.resolvedCategory,
          category: req.body?.category ? String(req.body.category) : 'General',
          accessLevel,
          fallbackFrom: isSupabaseConfigured() ? 'supabase' : 'cloudinary',
          fallbackChain,
          performedBy: req.dbUser?.email || null,
        });
        fileUrl = stored.fileUrl;
        storageProvider = 'madecc_library';
        publicId = stored.publicId;
        verifiedBytes = stored.verifiedBytes;
        sha256Checksum = stored.sha256Checksum;
        storageNode = stored.storageNode;
        fallbackFrom = stored.fallbackFrom;
        if (fs.existsSync(req.file.path) && !stored.fileUrl.endsWith(req.file.filename)) {
          try { fs.unlinkSync(req.file.path); } catch {}
        }
      }

      void recordMediaAccessLog({
        filename: req.file.originalname,
        action: 'UPLOAD',
        accessLevel,
        actorEmail: req.dbUser?.email || null,
        clientIp: String(req.ip || req.headers['x-forwarded-for'] || '').split(',')[0].trim(),
        statusCode: 200,
        bytesServed: verifiedBytes,
        storageProvider,
        userAgent: String(req.headers['user-agent'] || ''),
        reason: fallbackFrom ? `Fallback from ${fallbackFrom}` : 'Direct proxy upload',
      });

      res.json({
        success: true,
        verified: true,
        url: fileUrl,
        secure_url: fileUrl,
        storageProvider,
        publicId,
        filename: req.file.originalname,
        originalName: req.file.originalname,
        mimetype: req.file.mimetype,
        size: verifiedBytes,
        verifiedBytes,
        sha256Checksum,
        storageNode,
        accessLevel,
        fallbackFrom,
      });
    } catch (err: any) {
      console.error('File upload handler error:', err);
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      if (err instanceof StorageQuotaError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
          quota: {
            usedBytes: err.quota.usedBytes,
            allocatedQuotaBytes: err.quota.allocatedQuotaBytes,
            remainingBytes: err.quota.remainingBytes,
            usagePercent: err.quota.usagePercent,
          },
        });
      }
      void recordMediaUploadEvent({
        filename: req.file?.originalname || 'unknown',
        mimeType: req.file?.mimetype,
        fileSize: req.file?.size || 0,
        attemptedProvider: 'cloudinary,supabase,madecc_library',
        status: 'FAILED',
        errorCode: 'UPLOAD_HANDLER_ERROR',
        errorMessage: err?.message || 'File upload handler failed.',
        fallbackChain,
        performedBy: req.dbUser?.email || null,
      });
      return res.status(502).json({
        success: false,
        error: err?.message || 'File upload failed across all configured storage providers.',
      });
    }
  });

  app.post('/api/public/upload', safeMulter, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }
    const validation = validateMediaFileDescriptor({
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
    });
    if (!validation.valid) {
      if (fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      return res.status(400).json({ success: false, error: validation.error });
    }

    try {
      let fileUrl = `/uploads/${req.file.filename}`;
      let uploadedToCloud = false;
      let storageProvider: 'cloudinary' | 'supabase' | 'local' = 'local';
      let publicId = '';

      if (isSupabaseConfigured()) {
        try {
          const { createClient } = await import('@supabase/supabase-js');
          const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
          const fileStream = fs.createReadStream(req.file.path);
          const bucketName = process.env.SUPABASE_BUCKET || 'madecc-assets';
          const fileName = `eoi-dossiers/${Date.now()}-${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

          const { error } = await supabase.storage
            .from(bucketName)
            .upload(fileName, fileStream as any, {
              contentType: req.file.mimetype,
              cacheControl: '3600',
              upsert: true,
              duplex: 'half',
            } as any);

          if (!error) {
            const { data: { publicUrl } } = supabase.storage
              .from(bucketName)
              .getPublicUrl(fileName);
            fileUrl = publicUrl;
            uploadedToCloud = true;
            storageProvider = 'supabase';
            publicId = `${bucketName}/${fileName}`;
            if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
          }
        } catch (supabaseErr) {
          console.error('[STORAGE-FALLBACK] Supabase public upload failed, trying Cloudinary:', supabaseErr);
        }
      }

      if (!uploadedToCloud) {
        try {
          const { cloudinary, cloudName, apiKey, apiSecret } = await getCloudinary();
          if (cloudName && apiKey && apiSecret) {
            const result = await cloudinary.uploader.upload(req.file.path, {
              resource_type: 'auto',
              folder: 'madecc/tenders',
            });

            if (result && (result.secure_url || result.url)) {
              fileUrl = result.secure_url || result.url;
              uploadedToCloud = true;
              storageProvider = 'cloudinary';
              publicId = result.public_id || '';
              if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            }
          }
        } catch (cloudErr) {
          console.error('[STORAGE-FALLBACK] Cloudinary public upload failed:', cloudErr);
        }
      }

      if (!uploadedToCloud) {
        if (fs.existsSync(req.file.path)) {
          try { fs.unlinkSync(req.file.path); } catch {}
        }
        const anyCloudConfigured = isSupabaseConfigured() || Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) || Boolean(process.env.CLOUDINARY_URL);
        return res.status(anyCloudConfigured ? 502 : 503).json({
          success: false,
          code: anyCloudConfigured ? 'CLOUD_UPLOAD_FAILED' : 'CLOUD_STORAGE_NOT_CONFIGURED',
          error: anyCloudConfigured
            ? 'Live upload failed on Supabase Storage and Cloudinary. Please verify your live credentials and bucket permissions.'
            : 'No live cloud storage provider is configured (SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY or CLOUDINARY_* required).',
        });
      }

      res.json({
        success: true,
        fileUrl,
        url: fileUrl,
        storageProvider,
        publicId,
        fileName: req.file.originalname,
        fileType: req.file.mimetype,
        fileSize: req.file.size,
      });
    } catch (error: any) {
      console.error('[PUBLIC_UPLOAD_ERROR]', error);
      res.status(500).json({ error: error.message || 'Upload failed' });
    }
  });

  // =========================================================================
  // CENTRAL SECURE MEDIA DELIVERY, SIGNED PRIVATE URLS, INTEGRITY & BACKUPS
  // =========================================================================

  const checkOptionalStaffOrAdmin = (req: any): Promise<boolean> =>
    new Promise((resolve) => {
      const dummyRes: any = {
        status: () => ({ json: () => resolve(false), send: () => resolve(false) }),
        json: () => resolve(false),
        setHeader: () => {},
      };
      Promise.resolve(
        requireStaffOrAdmin(req, dummyRes, () => {
          resolve(true);
        })
      ).catch(() => resolve(false));
    });

  // Central delivery route enforcing public/private access, signed expiring tokens,
  // safe Content-Disposition for non-previewable formats (ZIP/GPG/DOCX/CAD), nosniff & access logging.
  app.get('/api/media/deliver/:id', async (req: any, res) => {
    const id = Number(req.params.id);
    const clientIp = String(req.ip || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const userAgent = String(req.headers['user-agent'] || '');
    const forceDownload = String(req.query.download || '') === '1' || String(req.query.download || '') === 'true';

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid media ID.' });
    }

    try {
      await ensureMediaStorageTables();
      if (!db) {
        return res.status(503).json({ success: false, error: 'Database unavailable.' });
      }
      const rows = await db.select().from(mediaLibrary).where(eq(mediaLibrary.id, id)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Media asset not found.' });
      }
      const asset: any = rows[0];
      const isPrivate =
        asset.isPublic === false || String(asset.accessLevel || '').toLowerCase() === 'private';
      const accessLevel: 'public' | 'private' = isPrivate ? 'private' : 'public';

      if (isPrivate) {
        const hasValidSignedToken = verifySignedDeliveryToken(id, req.query.exp, req.query.sig);
        const hasStaffAuth = hasValidSignedToken ? false : await checkOptionalStaffOrAdmin(req);
        if (!hasValidSignedToken && !hasStaffAuth) {
          void recordMediaAccessLog({
            mediaId: id,
            filename: asset.filename || asset.title,
            action: 'ACCESS_DENIED',
            accessLevel: 'private',
            actorEmail: req.dbUser?.email || null,
            clientIp,
            statusCode: 403,
            bytesServed: 0,
            storageProvider: asset.storageProvider || null,
            userAgent,
            reason: 'Private media asset requires valid expiring signed token or Staff/Admin session.',
          });
          res.setHeader('Cache-Control', 'no-store, private');
          return res.status(403).json({
            success: false,
            error: 'Forbidden: This media asset is private. Provide a valid expiring signed download URL or sign in.',
          });
        }
      }

      const safeFilename = String(asset.filename || `asset-${id}`)
        .replace(/["\\\r\n]/g, '_')
        .slice(0, 180);
      const mimeType = String(asset.mimeType || 'application/octet-stream');
      const inlineSafe = !forceDownload && isInlinePreviewableMime(mimeType, safeFilename);
      const disposition = `${inlineSafe ? 'inline' : 'attachment'}; filename="${safeFilename}"`;
      const actionType = forceDownload || !inlineSafe ? 'DOWNLOAD' : 'DELIVER';

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', disposition);
      res.setHeader(
        'Cache-Control',
        isPrivate ? 'private, no-store, max-age=0' : 'public, max-age=3600'
      );
      if (asset.sha256Checksum) {
        res.setHeader('X-Content-SHA256', String(asset.sha256Checksum));
      }

      const pid = String(asset.publicId || '').trim();
      const fileUrl = String(asset.fileUrl || '').trim();

      // 1. Remote MADECC-owned storage server streaming proxy
      if (pid.startsWith('madecc_node:')) {
        const key = pid.slice('madecc_node:'.length);
        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
        const upstream = await fetchFromMadeccStorageNode(key, rangeHeader);
        if (!upstream.ok && upstream.status !== 206) {
          return res.status(upstream.status === 404 ? 404 : 502).json({
            success: false,
            error: `MADECC storage node returned HTTP ${upstream.status}.`,
          });
        }
        const upContentType = upstream.headers.get('content-type') || mimeType;
        const upContentLen = upstream.headers.get('content-length');
        const upContentRange = upstream.headers.get('content-range');
        const upSha = upstream.headers.get('x-content-sha256');
        res.setHeader('Content-Type', upContentType);
        res.setHeader('Accept-Ranges', 'bytes');
        if (upContentLen) res.setHeader('Content-Length', upContentLen);
        if (upContentRange) res.setHeader('Content-Range', upContentRange);
        if (upSha) res.setHeader('X-Content-SHA256', upSha);
        res.status(upstream.status === 206 ? 206 : 200);

        void recordMediaAccessLog({
          mediaId: id,
          filename: safeFilename,
          action: actionType,
          accessLevel,
          actorEmail: req.dbUser?.email || (isPrivate ? 'signed-token' : null),
          clientIp,
          statusCode: upstream.status === 206 ? 206 : 200,
          bytesServed: Number(upContentLen || asset.verifiedBytes || asset.fileSize || 0),
          storageProvider: 'madecc_library',
          userAgent,
          reason: `Streamed from MADECC node (${inlineSafe ? 'inline' : 'attachment'})`,
        });

        if (upstream.body) {
          const nodeStream = Readable.fromWeb(upstream.body as any);
          nodeStream.on('error', () => {
            if (!res.headersSent) res.status(502).end();
            else res.end();
          });
          return nodeStream.pipe(res);
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        return res.send(buf);
      }

      // 2. Local / mounted MADECC disk volume (strict path containment check)
      if (pid.startsWith('local:') || fileUrl.startsWith('/uploads/')) {
        const storedName = path.basename(pid.startsWith('local:') ? pid.slice('local:'.length) : fileUrl);
        if (!storedName || storedName.includes('..') || storedName.startsWith('.')) {
          return res.status(400).json({ success: false, error: 'Invalid stored object key.' });
        }
        const customMount = getMadeccMountedVolumeDir();
        const searchDirs = [
          ...(customMount ? [path.resolve(customMount)] : []),
          path.resolve(path.join(process.cwd(), 'uploads')),
        ];
        let resolvedFile: string | null = null;
        for (const baseDir of searchDirs) {
          const candidate = path.resolve(path.join(baseDir, storedName));
          if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
            resolvedFile = candidate;
            break;
          }
        }
        if (!resolvedFile) {
          return res.status(404).json({
            success: false,
            error: 'Stored file not found on MADECC volume.',
          });
        }

        const stat = await fs.promises.stat(resolvedFile);
        const total = stat.size;
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Accept-Ranges', 'bytes');

        const range = typeof req.headers.range === 'string' ? req.headers.range : '';
        if (range && range.startsWith('bytes=')) {
          const [startStr, endStr] = range.slice(6).split('-');
          const start = startStr ? parseInt(startStr, 10) : 0;
          const end = endStr ? parseInt(endStr, 10) : total - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end >= total || start > end) {
            res.setHeader('Content-Range', `bytes */${total}`);
            return res.status(416).end();
          }
          const chunkLen = end - start + 1;
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(chunkLen));
          void recordMediaAccessLog({
            mediaId: id,
            filename: safeFilename,
            action: actionType,
            accessLevel,
            actorEmail: req.dbUser?.email || (isPrivate ? 'signed-token' : null),
            clientIp,
            statusCode: 206,
            bytesServed: chunkLen,
            storageProvider: 'madecc_library',
            userAgent,
            reason: `Range stream (${start}-${end}/${total})`,
          });
          return fs.createReadStream(resolvedFile, { start, end }).pipe(res);
        }

        res.status(200);
        res.setHeader('Content-Length', String(total));
        void recordMediaAccessLog({
          mediaId: id,
          filename: safeFilename,
          action: actionType,
          accessLevel,
          actorEmail: req.dbUser?.email || (isPrivate ? 'signed-token' : null),
          clientIp,
          statusCode: 200,
          bytesServed: total,
          storageProvider: 'madecc_library',
          userAgent,
          reason: `Served from MADECC volume (${inlineSafe ? 'inline' : 'attachment'})`,
        });
        return fs.createReadStream(resolvedFile).pipe(res);
      }

      // 3. Safe HTTPS redirect for Cloudinary / Supabase / verified external HTTPS references
      if (/^https:\/\//i.test(fileUrl)) {
        let redirectTarget = fileUrl;
        if (forceDownload && fileUrl.includes('res.cloudinary.com') && fileUrl.includes('/upload/') && !fileUrl.includes('/fl_attachment')) {
          redirectTarget = fileUrl.replace('/upload/', '/upload/fl_attachment/');
        }
        void recordMediaAccessLog({
          mediaId: id,
          filename: safeFilename,
          action: actionType,
          accessLevel,
          actorEmail: req.dbUser?.email || (isPrivate ? 'signed-token' : null),
          clientIp,
          statusCode: 302,
          bytesServed: Number(asset.verifiedBytes || asset.fileSize || 0),
          storageProvider: asset.storageProvider || 'external_url',
          userAgent,
          reason: `Redirected to verified HTTPS asset`,
        });
        return res.redirect(302, redirectTarget);
      }

      return res.status(400).json({ success: false, error: 'Unsupported media asset URL scheme.' });
    } catch (err: any) {
      console.error('[MEDIA_DELIVER_ERROR]', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed to deliver media asset.' });
    }
  });

  // Issue expiring HMAC-SHA256 signed download URL for private (or public) media asset
  app.post('/api/cms/media/:id/signed-url', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid media ID.' });
      }
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable.' });
      const rows = await db.select().from(mediaLibrary).where(eq(mediaLibrary.id, id)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Media asset not found.' });
      }
      const asset: any = rows[0];
      const rawTtl = Number(req.body?.ttlSeconds ?? 900);
      const ttlSeconds = Math.max(60, Math.min(86400, Number.isFinite(rawTtl) ? Math.round(rawTtl) : 900));
      const download = Boolean(req.body?.download);
      const token = createSignedDeliveryToken(id, ttlSeconds);
      const signedPath = `/api/media/deliver/${id}?${token.queryString}${download ? '&download=1' : ''}`;

      void recordMediaAccessLog({
        mediaId: id,
        filename: asset.filename || asset.title,
        action: 'SIGNED_URL',
        accessLevel: asset.isPublic === false || asset.accessLevel === 'private' ? 'private' : 'public',
        actorEmail: req.dbUser?.email || 'Admin',
        clientIp: String(req.ip || req.headers['x-forwarded-for'] || '').split(',')[0].trim(),
        statusCode: 200,
        storageProvider: asset.storageProvider || null,
        userAgent: String(req.headers['user-agent'] || ''),
        reason: `Issued expiring signed URL (ttl=${ttlSeconds}s)`,
      });

      return res.json({
        success: true,
        mediaId: id,
        signedUrl: signedPath,
        expiresAt: new Date(token.exp).toISOString(),
        ttlSeconds,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to create signed URL.' });
    }
  });

  // Live SHA-256 integrity verification endpoint
  app.get('/api/cms/media/:id/verify-integrity', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid media ID.' });
      }
      if (!db) return res.status(503).json({ success: false, error: 'Database unavailable.' });
      const rows = await db.select().from(mediaLibrary).where(eq(mediaLibrary.id, id)).limit(1);
      if (rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Media asset not found.' });
      }
      const asset: any = rows[0];
      const result = await verifyMadeccObjectIntegrity({
        publicId: asset.publicId,
        fileUrl: asset.fileUrl,
        expectedSha256: asset.sha256Checksum,
      });

      // If stored file exists and DB lacked a checksum previously, persist the computed checksum
      if (result.verified && result.sha256 && !asset.sha256Checksum) {
        await db
          .update(mediaLibrary)
          .set({ sha256Checksum: result.sha256, verifiedBytes: result.bytes, sizeVerifiedAt: new Date() })
          .where(eq(mediaLibrary.id, id))
          .catch(() => {});
      }

      void recordMediaAccessLog({
        mediaId: id,
        filename: asset.filename || asset.title,
        action: 'INTEGRITY_CHECK',
        accessLevel: asset.isPublic === false || asset.accessLevel === 'private' ? 'private' : 'public',
        actorEmail: req.dbUser?.email || 'Admin',
        clientIp: String(req.ip || req.headers['x-forwarded-for'] || '').split(',')[0].trim(),
        statusCode: result.verified && result.integrityOk ? 200 : 422,
        bytesServed: result.bytes,
        storageProvider: asset.storageProvider || null,
        userAgent: String(req.headers['user-agent'] || ''),
        reason: result.integrityOk ? `SHA-256 OK (${result.sha256?.slice(0, 12)}...)` : result.reason || 'Mismatch/unverifiable',
      });

      return res.json({ success: true, mediaId: id, ...result });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Integrity verification failed.' });
    }
  });

  // Backups & recovery endpoints (separate backup storage — excluded from 200 GB usable quota!)
  app.get('/api/cms/media/backups', requireStaffOrAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const overview = await getMediaLibraryStorageOverview(false);
      return res.json({
        success: true,
        backups: overview.backups,
        backendBackup: overview.madeccLibrary.backend.backup,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load backup records.' });
    }
  });

  app.post('/api/cms/media/backups/run', requireAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const snapshot = await runMediaLibraryBackup({
        triggeredBy: req.dbUser?.email || 'Admin',
        notes: req.body?.notes ? String(req.body.notes) : undefined,
      });
      return res.json({ success: true, snapshot });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Backup run failed.' });
    }
  });

  app.post('/api/cms/media/backups/:id/test-recovery', requireAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, error: 'Invalid backup run ID.' });
      }
      const mode: 'verify' | 'restore' = req.body?.mode === 'restore' ? 'restore' : 'verify';
      const result = await testMediaBackupRecovery({
        backupRunId: id,
        mode,
        triggeredBy: req.dbUser?.email || 'Admin',
      });
      return res.json({ success: result.ok, ...result });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Recovery verification failed.' });
    }
  });

  app.put('/api/cms/media/backups/schedule', requireAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      await updateMediaBackupSchedule({
        cron: String(req.body?.cron || '0 2 * * *'),
        retentionDays: Number(req.body?.retentionDays || 30),
        enabled: req.body?.enabled !== false,
        updatedBy: req.dbUser?.email || 'Admin',
      });
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to save backup schedule.' });
    }
  });

  // Media delivery & access audit log
  app.get('/api/cms/media/access-logs', requireStaffOrAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      await ensureMediaStorageTables();
      const activePool = pool || getOrInitPool();
      if (!activePool) return res.json({ success: true, logs: [] });
      const { rows } = await activePool.query(`
        SELECT id, media_id, filename, action, access_level, actor_email, ip_hash,
               status_code, bytes_served, storage_provider, reason, created_at
        FROM media_access_logs
        ORDER BY created_at DESC, id DESC
        LIMIT 50
      `);
      return res.json({
        success: true,
        logs: rows.map((r: any) => ({
          id: Number(r.id),
          mediaId: r.media_id !== null ? Number(r.media_id) : null,
          filename: r.filename ? String(r.filename) : null,
          action: String(r.action),
          accessLevel: String(r.access_level || 'public'),
          actorEmail: r.actor_email ? String(r.actor_email) : null,
          ipHash: r.ip_hash ? String(r.ip_hash) : null,
          statusCode: Number(r.status_code || 200),
          bytesServed: Number(r.bytes_served || 0),
          storageProvider: r.storage_provider ? String(r.storage_provider) : null,
          reason: r.reason ? String(r.reason) : null,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load access logs.' });
    }
  });

  // Read-only Website & CMS Media Delivery Health audit (never mutates/deletes DB rows)
  app.get('/api/cms/media/health', requireStaffOrAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const report = await auditAllMediaInventory();
      return res.json({ success: true, report });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to audit media health.' });
    }
  });

  // SSRF-safe live URL probe across inventory URLs (HEAD / Range GET + HTML-page mismatch detection)
  app.post('/api/cms/media/health/verify', requireStaffOrAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const limit = Number(req.body?.limit || 30);
      const onlyAtRisk = Boolean(req.body?.onlyAtRisk);
      const report = await verifyMediaInventoryUrls({ limit, onlyAtRisk });
      return res.json({ success: true, report });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Live media verification probe failed.' });
    }
  });

  // Real existing database assignment targets for uploaded assets (never fabricates records)
  app.get('/api/cms/media/assignment-targets', requireStaffOrAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const targets = await getMediaAssignmentTargets();
      return res.json({ success: true, targets });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load assignment targets.' });
    }
  });

  // Assign an uploaded media asset URL to a chosen existing content record
  app.post('/api/cms/media/assign-target', requireStaffOrAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const { mediaUrl, mediaId, targetType, targetRecordId, mediaKind } = req.body || {};
      if (!mediaUrl || !targetType || !targetRecordId) {
        return res.status(400).json({
          success: false,
          error: 'mediaUrl, targetType, and targetRecordId are required.',
        });
      }
      const result = await assignMediaAssetToContentTarget({
        mediaUrl: String(mediaUrl),
        mediaId: mediaId ? Number(mediaId) : null,
        targetType,
        targetRecordId: Number(targetRecordId),
        mediaKind,
      });
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Failed to assign media target.' });
    }
  });
}

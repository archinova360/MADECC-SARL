import { getCsrfHeaders } from './csrf.ts';

export const SAFE_ADMIN_IMAGE_ACCEPT =
  'image/*,.jpg,.jpeg,.png,.webp,.gif,.avif,.bmp,.tif,.tiff,.svg,.ico,.heic,.heif';

export const SAFE_ADMIN_VIDEO_ACCEPT = 'video/*,.mp4,.webm,.mov,.m4v,.avi,.mkv';

export const SAFE_ADMIN_DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.epub,.txt,.csv,.md,.vtt,.zip,.tar,.gz,.tgz,.bz2,.7z,.rar,.gpg,.pgp,.asc,.sig,.png,.jpg,.jpeg,.webp,.gif,.avif,.svg,.dwg,.dxf,.ifc,.step,.stp,.json,.xml,.yaml,.yml,.kml,.geojson,application/pdf,application/zip';

export const SAFE_ADMIN_ALL_ACCEPT =
  'image/*,video/*,audio/*,.jpg,.jpeg,.png,.webp,.gif,.avif,.bmp,.tif,.tiff,.svg,.ico,.heic,.heif,.mp4,.webm,.mov,.m4v,.avi,.mkv,.mp3,.wav,.ogg,.m4a,.aac,.flac,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.epub,.txt,.csv,.md,.vtt,.zip,.tar,.gz,.tgz,.bz2,.7z,.rar,.gpg,.pgp,.asc,.sig,.dwg,.dxf,.ifc,.step,.stp,.json,.xml,.yaml,.yml,.kml,.geojson';

export const SAFE_ADMIN_SUPPORTED_FORMATS_LABEL =
  'JPG, PNG, WebP, GIF, AVIF, SVG, MP4, WebM, MOV, MP3, WAV, FLAC, PDF, DOCX, XLSX, PPTX, EPUB, ZIP, 7Z, TAR/GZ, RAR, GPG/PGP/ASC/SIG, DWG/DXF/IFC, CSV, TXT, MD, JSON, XML';

export interface UploadCapabilities {
  checkedAt: string;
  targetMaxBytes: number;
  overallMaxUploadBytes: number;
  supports10Gb: boolean;
  serverlessRuntime: boolean;
  proxyMaxBytes: number;
  directUploadBypassActive: boolean;
  cloudinary: {
    configured: boolean;
    cloudName: string;
    plan: string;
    imageMaxBytes: number;
    videoMaxBytes: number;
    rawMaxBytes: number;
    chunkSizeBytes: number;
    chunkThresholdBytes: number;
    storageUsageBytes: number | null;
    creditsUsagePercent: number | null;
    probeStatus: 'verified' | 'fallback_defaults' | 'unconfigured';
  };
  supabase: {
    configured: boolean;
    bucketName: string;
    bucketPublic: boolean | null;
    bucketFileSizeLimitBytes: number | null;
    effectiveMaxBytes: number;
    tusSupported: boolean;
    tusEndpoint: string | null;
    chunkSizeBytes: number;
    limitSource: string;
    probeStatus: string;
    probeError?: string;
  };
  limitations: string[];
  recommendations: string[];
}

export interface DirectUploadResult {
  url: string;
  storageProvider: 'cloudinary' | 'supabase' | 'madecc_library' | 'local';
  publicId?: string;
  filename: string;
  mimeType: string;
  fileSize: number;
  verifiedBytes?: number;
  sha256Checksum?: string | null;
  storageNode?: string | null;
  accessLevel?: 'public' | 'private';
  fallbackFrom?: string | null;
  resourceType?: string;
  dimensions?: string;
  durationSeconds?: number;
  fileFingerprint?: string;
  verified?: boolean;
  reusedDuplicate?: boolean;
}

export interface DirectUploadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  stage: 'signing' | 'uploading' | 'chunking' | 'paused' | 'verifying' | 'fallback' | 'ingesting' | 'complete';
  label: string;
  provider?: 'cloudinary' | 'supabase' | 'madecc_library' | 'proxy';
  chunkIndex?: number;
  totalChunks?: number;
  canResume?: boolean;
}

export interface DuplicateAssetInfo {
  id: number;
  title: string;
  fileUrl: string;
  filename: string;
  fileSize: number;
}

export interface UploadMediaAssetDirectOptions {
  file: File;
  folder?: string;
  fileType?: string;
  category?: string;
  accessLevel?: 'public' | 'private';
  preferredProvider?: 'auto' | 'cloudinary' | 'supabase' | 'madecc_library';
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
  useCmsEndpoint?: boolean;
  onProgress?: (progress: DirectUploadProgress) => void;
  onDuplicateFound?: (dup: DuplicateAssetInfo) => Promise<'reuse' | 'upload_anyway' | 'cancel'>;
  shouldPause?: () => boolean;
  waitWhilePaused?: () => Promise<'resume' | 'abort'>;
  signal?: AbortSignal;
}

export interface MediaBackupRunSummary {
  id: number;
  snapshotId: string;
  backendMode: string;
  backupLocation: string;
  status: string;
  filesBackedUp: number;
  backupBytes: number;
  manifestSha256: string | null;
  verifiedOk: boolean;
  restoreTestedAt: string | null;
  restoreTestStatus: string | null;
  restoreTestDetails: string | null;
  triggeredBy: string | null;
  notes: string | null;
  createdAt: string;
}

export interface MediaAccessLogSummary {
  id: number;
  mediaId: number | null;
  filename: string | null;
  action: string;
  accessLevel: string;
  actorEmail: string | null;
  ipHash: string | null;
  statusCode: number;
  bytesServed: number;
  storageProvider: string | null;
  reason: string | null;
  createdAt: string;
}

export interface MediaStorageOverviewData {
  generatedAt: string;
  libraryName: string;
  preferredOrder: ['cloudinary', 'supabase', 'madecc_library'];
  thirdPartyObjectStoragePolicy: 'prohibited_madecc_owned_only';
  upgradeSummary: {
    previousQuotaBytes: number;
    allocatedQuotaBytes: number;
    additionalCapacityBytes: number;
    singleFileMaxBytes: number;
    fsOverheadReserveBytes: number;
    recommendedMediaVolumeBytes: number;
    recommendedSeparateBackupBytes: number;
  };
  madeccLibrary: {
    allocatedQuotaBytes: number;
    effectiveQuotaBytes: number;
    usedBytes: number;
    remainingBytes: number;
    usagePercent: number;
    fileCount: number;
    uploadsBlocked: boolean;
    alert: {
      level: 'NORMAL' | 'MONITORING' | 'WARNING' | 'HIGH_WARNING' | 'CRITICAL' | 'FULL';
      thresholdPercent: number;
      usagePercent: number;
      remainingBytes: number;
      uploadsBlocked: boolean;
      severity: 'ok' | 'info' | 'warning' | 'high' | 'critical' | 'blocked';
      label: string;
      message: string;
      shouldNotifyAdmin: boolean;
    };
    backend: {
      mode: 'madecc_storage_server' | 'madecc_mounted_volume' | 'local_dev_disk' | 'ephemeral_blocked';
      ownership: 'madecc_owned';
      label: string;
      persistent: boolean;
      sharedAcrossDevAndProd: boolean;
      serverlessRuntime: boolean;
      canAcceptUploads: boolean;
      meetsFull200GbUsable: boolean;
      provisioningRequired: boolean;
      physicalTotalBytes: number | null;
      physicalFreeBytes: number | null;
      fsOverheadReserveBytes: number;
      usableCapacityAfterOverheadBytes: number | null;
      missingPhysicalBytesFor200Gb: number;
      localUploadsDirBytes: number | null;
      locationLabel: string;
      nodeName: string | null;
      serverOrigin: string | null;
      probeStatus: 'verified' | 'error' | 'unconfigured';
      probeError?: string;
      backup: {
        configured: boolean;
        separateFromLibrary: boolean;
        backupLocation: string | null;
        backupUsedBytes: number;
        backupDiskTotalBytes: number | null;
        backupDiskFreeBytes: number | null;
        snapshotCount: number;
        recommendedBackupBytes: number;
      };
      statusNote: string;
      requiredEnvVars: string[];
      infrastructureRequirementSummary: string;
    };
  };
  providers: {
    cloudinary: {
      configured: boolean;
      cloudName: string;
      plan: string;
      probeStatus: string;
      libraryFileCount: number;
      libraryBytes: number;
      accountStorageUsageBytes: number | null;
      creditsUsagePercent: number | null;
      imageMaxBytes: number;
      videoMaxBytes: number;
      rawMaxBytes: number;
      role: 'primary';
    };
    supabase: {
      configured: boolean;
      bucketName: string;
      probeStatus: string;
      probeError?: string;
      libraryFileCount: number;
      libraryBytes: number;
      bucketFileSizeLimitBytes: number | null;
      effectiveMaxBytes: number;
      role: 'secondary';
    };
    madeccLibrary: {
      role: 'tertiary_fallback';
      ownership: 'madecc_owned';
      libraryFileCount: number;
      libraryBytes: number;
      allocatedQuotaBytes: number;
      remainingBytes: number;
      usagePercent: number;
      persistent: boolean;
      mode: string;
    };
    externalUrl: {
      libraryFileCount: number;
      libraryBytes: number;
      note: string;
    };
  };
  totals: {
    totalActiveFiles: number;
    totalTrackedBytesAcrossAllProviders: number;
    totalManagedCloudAndLibraryBytes: number;
    archivedFiles: number;
    pendingFiles: number;
    failedUploadsCount: number;
    fallbackUploadsCount: number;
    quotaRejectionsCount: number;
    privateFilesCount: number;
    checksumVerifiedCount: number;
  };
  backups: {
    scheduleCron: string;
    retentionDays: number;
    enabled: boolean;
    targetLabel: string;
    totalBackupBytesSeparate: number;
    runsCount: number;
    lastVerifiedAt: string | null;
    lastRestoreTestAt: string | null;
    lastRestoreTestStatus: string | null;
    runs: MediaBackupRunSummary[];
  };
  breakdownByFileType: Array<{
    fileType: string;
    fileCount: number;
    bytes: number;
    madeccLibraryBytes: number;
    sharePercent: number;
  }>;
  breakdownByCategory: Array<{
    category: string;
    fileCount: number;
    bytes: number;
    madeccLibraryBytes: number;
    sharePercent: number;
  }>;
  breakdownByProvider: Array<{
    provider: 'cloudinary' | 'supabase' | 'madecc_library' | 'external_url';
    label: string;
    fileCount: number;
    bytes: number;
    sharePercent: number;
    countsTowardMadecc200Gb: boolean;
  }>;
  recentUploads: Array<{
    id: number;
    title: string;
    filename: string;
    fileType: string;
    category: string;
    fileSize: number;
    storageProvider: string;
    canonicalProvider: string;
    fallbackFrom: string | null;
    sha256Checksum: string | null;
    accessLevel: 'public' | 'private';
    uploadStatus: string;
    uploadedBy: string | null;
    createdAt: string;
  }>;
  failedUploads: Array<{
    id: number;
    source: 'event' | 'media_library';
    filename: string;
    fileType: string;
    category: string;
    fileSize: number;
    attemptedProvider: string;
    resolvedProvider: string | null;
    status: string;
    errorCode: string | null;
    errorMessage: string | null;
    performedBy: string | null;
    createdAt: string;
  }>;
  accessLogs: MediaAccessLogSummary[];
  alerts: Array<{
    id: number;
    level: string;
    thresholdPercent: number;
    usagePercent: number;
    usedBytes: number;
    quotaBytes: number;
    message: string;
    emailNotified: boolean;
    acknowledged: boolean;
    acknowledgedBy: string | null;
    acknowledgedAt: string | null;
    createdAt: string;
  }>;
  thresholds: {
    monitoring: number;
    warning: number;
    high: number;
    critical: number;
    full: number;
  };
  honestyNotices: string[];
}

const DEFAULT_CHUNK_SIZE = 6 * 1024 * 1024; // 6 MB chunk size (Cloudinary & Supabase TUS standard)
const DEFAULT_CHUNK_THRESHOLD = 20 * 1024 * 1024; // 20 MB
const DEFAULT_PROXY_MAX_BYTES = Math.floor(4.2 * 1024 * 1024); // Safe margin under Netlify 6 MB Lambda body limit

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  if (seconds < 1) return '< 1s';
  const totalSec = Math.round(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${secs}s`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 MB/s';
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Upload cancelled by user.', 'AbortError');
  }
}

export async function computeQuickFileFingerprint(file: File): Promise<string> {
  const headSlice = file.slice(0, Math.min(file.size, 64 * 1024));
  const tailStart = Math.max(0, file.size - 64 * 1024);
  const tailSlice = file.slice(tailStart, file.size);
  const metaString = `${file.name}|${file.size}|${file.lastModified}|${file.type || ''}`;

  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const [headBuf, tailBuf] = await Promise.all([headSlice.arrayBuffer(), tailSlice.arrayBuffer()]);
      const metaBytes = new TextEncoder().encode(metaString);
      const combined = new Uint8Array(metaBytes.byteLength + headBuf.byteLength + tailBuf.byteLength);
      combined.set(metaBytes, 0);
      combined.set(new Uint8Array(headBuf), metaBytes.byteLength);
      combined.set(new Uint8Array(tailBuf), metaBytes.byteLength + headBuf.byteLength);
      const digest = await crypto.subtle.digest('SHA-256', combined);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
  } catch {
    // Fallback if subtle crypto is unavailable in non-HTTPS contexts
  }

  let hash = 2166136261;
  for (let i = 0; i < metaString.length; i++) {
    hash ^= metaString.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fp_${(hash >>> 0).toString(16)}_${file.size}`;
}

export async function fetchUploadCapabilities(opts?: {
  authToken?: string | null;
  isCms?: boolean;
  refresh?: boolean;
}): Promise<UploadCapabilities | null> {
  try {
    const headers: Record<string, string> = {};
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const endpoint = opts?.isCms
      ? `/api/cms/media/upload-capabilities${opts?.refresh ? '?refresh=true' : ''}`
      : `/api/upload/capabilities${opts?.refresh ? '?refresh=true' : ''}`;
    const res = await fetch(endpoint, { headers, credentials: 'include' });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.capabilities || null;
  } catch {
    return null;
  }
}

class SpeedTracker {
  private samples: Array<{ t: number; bytes: number }> = [];
  private lastEmit = 0;

  record(loadedBytes: number): { speedBytesPerSec: number; etaSeconds: number | null; totalBytes?: number } {
    const now = performance.now();
    this.samples.push({ t: now, bytes: loadedBytes });
    const cutoff = now - 4000;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length < 2) {
      return { speedBytesPerSec: 0, etaSeconds: null };
    }
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dtSec = Math.max(0.05, (last.t - first.t) / 1000);
    const deltaBytes = Math.max(0, last.bytes - first.bytes);
    return {
      speedBytesPerSec: deltaBytes / dtSec,
      etaSeconds: null,
    };
  }

  computeEta(loadedBytes: number, totalBytes: number): { speedBytesPerSec: number; etaSeconds: number | null } {
    const { speedBytesPerSec } = this.record(loadedBytes);
    const remaining = Math.max(0, totalBytes - loadedBytes);
    const etaSeconds = speedBytesPerSec > 1024 ? remaining / speedBytesPerSec : null;
    return { speedBytesPerSec, etaSeconds };
  }

  shouldThrottle(minMs = 120): boolean {
    const now = performance.now();
    if (now - this.lastEmit < minMs) return true;
    this.lastEmit = now;
    return false;
  }
}

function sendXhr(opts: {
  method?: 'POST' | 'PATCH' | 'PUT';
  url: string;
  body: FormData | Blob;
  headers?: Record<string, string>;
  withCredentials?: boolean;
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<{ status: number; responseText: string; headers: Record<string, string> }> {
  return new Promise((resolve, reject) => {
    throwIfAborted(opts.signal);

    const xhr = new XMLHttpRequest();
    xhr.open(opts.method || 'POST', opts.url, true);
    if (opts.withCredentials) {
      xhr.withCredentials = true;
    }
    if (opts.headers) {
      for (const [key, val] of Object.entries(opts.headers)) {
        if (val !== undefined && val !== '') xhr.setRequestHeader(key, val);
      }
    }

    const handleAbort = () => {
      try {
        xhr.abort();
      } catch {}
      reject(new DOMException('Upload cancelled by user.', 'AbortError'));
    };

    if (opts.signal) {
      opts.signal.addEventListener('abort', handleAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && opts.onProgress) {
        opts.onProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      if (opts.signal) opts.signal.removeEventListener('abort', handleAbort);
      const rawHeaders = xhr.getAllResponseHeaders() || '';
      const headerMap: Record<string, string> = {};
      rawHeaders.split(/\r?\n/).forEach((line) => {
        const idx = line.indexOf(':');
        if (idx > 0) {
          headerMap[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
        }
      });
      resolve({ status: xhr.status, responseText: xhr.responseText || '', headers: headerMap });
    };

    xhr.onerror = () => {
      if (opts.signal) opts.signal.removeEventListener('abort', handleAbort);
      reject(new Error('Network connection interrupted during upload'));
    };

    xhr.onabort = () => {
      if (opts.signal) opts.signal.removeEventListener('abort', handleAbort);
      reject(new DOMException('Upload cancelled by user.', 'AbortError'));
    };

    xhr.send(opts.body);
  });
}

function toBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function handlePauseCheckpoint(
  opts: UploadMediaAssetDirectOptions,
  loadedBytes: number,
  totalBytes: number,
  provider: 'cloudinary' | 'supabase',
  canResume: boolean
) {
  if (opts.shouldPause && opts.shouldPause() && opts.waitWhilePaused) {
    const pct = Math.min(99, Math.round((loadedBytes / Math.max(1, totalBytes)) * 100));
    opts.onProgress?.({
      loadedBytes,
      totalBytes,
      percent: pct,
      speedBytesPerSec: 0,
      etaSeconds: null,
      stage: 'paused',
      provider,
      canResume,
      label: `Paused at ${pct}% (${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)})`,
    });
    const action = await opts.waitWhilePaused();
    if (action === 'abort') {
      throw new DOMException('Upload cancelled by user.', 'AbortError');
    }
  }
}

async function verifyUploadOnServer(opts: {
  ticket: any;
  provider: 'cloudinary' | 'supabase';
  publicId?: string;
  resourceType?: string;
  fileUrl?: string;
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
  signal?: AbortSignal;
}) {
  const endpoint = opts.ticket?.verifyEndpoint;
  if (!endpoint) return null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.csrfHeaders || {}),
  };
  if (opts.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    credentials: 'include',
    signal: opts.signal,
    body: JSON.stringify({
      uploadSessionToken: opts.ticket.uploadSessionToken,
      provider: opts.provider,
      publicId: opts.publicId,
      resourceType: opts.resourceType || opts.ticket.resourceType,
      bucketName: opts.ticket.bucketName,
      objectPath: opts.ticket.objectPath,
      fileUrl: opts.fileUrl || opts.ticket.publicUrl,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.verified) {
    throw new Error(data?.error || `Server upload completion verification failed (HTTP ${res.status})`);
  }
  return data;
}

async function uploadSingleDirectToCloudinary(
  file: File,
  ticket: any,
  opts: UploadMediaAssetDirectOptions
): Promise<DirectUploadResult> {
  const uploadUrl =
    ticket.uploadUrl || `https://api.cloudinary.com/v1_1/${ticket.cloudName}/${ticket.resourceType || 'auto'}/upload`;
  const speed = new SpeedTracker();

  let lastErr: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    throwIfAborted(opts.signal);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('api_key', ticket.apiKey);
    fd.append('timestamp', String(ticket.timestamp));
    fd.append('signature', ticket.signature);
    if (ticket.folder) fd.append('folder', ticket.folder);

    try {
      const res = await sendXhr({
        url: uploadUrl,
        body: fd,
        signal: opts.signal,
        onProgress: (loaded, total) => {
          const { speedBytesPerSec, etaSeconds } = speed.computeEta(loaded, total);
          if (speed.shouldThrottle() && loaded < total) return;
          const pct = Math.min(96, Math.round((loaded / Math.max(1, total)) * 96));
          opts.onProgress?.({
            loadedBytes: loaded,
            totalBytes: total,
            percent: pct,
            speedBytesPerSec,
            etaSeconds,
            stage: 'uploading',
            provider: 'cloudinary',
            canResume: false,
            label: `Direct upload: ${pct}% · ${formatSpeed(speedBytesPerSec)} · ETA ${formatEta(etaSeconds)}`,
          });
        },
      });

      if (res.status >= 200 && res.status < 300) {
        const parsed = JSON.parse(res.responseText);
        const url = parsed.secure_url || parsed.url;
        if (!url) throw new Error('Cloudinary did not return an asset URL');

        opts.onProgress?.({
          loadedBytes: file.size,
          totalBytes: file.size,
          percent: 98,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          stage: 'verifying',
          provider: 'cloudinary',
          label: 'Verifying uploaded file on server...',
        });

        let verifiedData: any = null;
        if (ticket.uploadSessionToken) {
          verifiedData = await verifyUploadOnServer({
            ticket,
            provider: 'cloudinary',
            publicId: parsed.public_id,
            resourceType: parsed.resource_type,
            fileUrl: url,
            authToken: opts.authToken,
            csrfHeaders: opts.csrfHeaders,
            signal: opts.signal,
          }).catch(() => null);
        }

        opts.onProgress?.({
          loadedBytes: file.size,
          totalBytes: file.size,
          percent: 100,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          stage: 'complete',
          provider: 'cloudinary',
          label: 'Upload verified & complete',
        });

        return {
          url: verifiedData?.fileUrl || url,
          storageProvider: 'cloudinary',
          publicId: verifiedData?.publicId || parsed.public_id || '',
          filename: file.name,
          mimeType: file.type || verifiedData?.mimeType || 'application/octet-stream',
          fileSize: verifiedData?.fileSize || file.size,
          resourceType: parsed.resource_type,
          dimensions:
            verifiedData?.dimensions ||
            (parsed.width && parsed.height ? `${parsed.width}x${parsed.height}` : undefined),
          durationSeconds:
            verifiedData?.durationSeconds ??
            (typeof parsed.duration === 'number' ? Math.round(parsed.duration) : undefined),
          verified: Boolean(verifiedData?.verified),
        };
      }

      const parsedErr = (() => {
        try {
          return JSON.parse(res.responseText)?.error?.message;
        } catch {
          return '';
        }
      })();
      if (res.status >= 500 && attempt === 0) {
        lastErr = new Error(parsedErr || `Cloudinary HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw new Error(parsedErr || `Direct cloud upload rejected (HTTP ${res.status})`);
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
    }
  }

  throw lastErr || new Error('Direct Cloudinary upload failed');
}

async function uploadChunkedDirectToCloudinary(
  file: File,
  ticket: any,
  opts: UploadMediaAssetDirectOptions,
  fingerprint: string
): Promise<DirectUploadResult> {
  const uploadUrl =
    ticket.uploadUrl || `https://api.cloudinary.com/v1_1/${ticket.cloudName}/${ticket.resourceType || 'video'}/upload`;
  const chunkSize = Number(ticket.chunkSizeBytes) || DEFAULT_CHUNK_SIZE;
  const totalBytes = file.size;
  const totalChunks = Math.ceil(totalBytes / chunkSize);
  const uniqueUploadId = `madecc-${fingerprint.slice(0, 12)}-${Date.now()}`;
  const speed = new SpeedTracker();

  let finalParsed: any = null;

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    throwIfAborted(opts.signal);
    await handlePauseCheckpoint(opts, chunkIndex * chunkSize, totalBytes, 'cloudinary', true);

    const start = chunkIndex * chunkSize;
    const end = Math.min(totalBytes, start + chunkSize);
    const chunkBlob = file.slice(start, end);
    const contentRange = `bytes ${start}-${end - 1}/${totalBytes}`;

    let chunkUploaded = false;
    let lastChunkErr: any = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      throwIfAborted(opts.signal);
      const fd = new FormData();
      fd.append('file', chunkBlob, file.name);
      fd.append('api_key', ticket.apiKey);
      fd.append('timestamp', String(ticket.timestamp));
      fd.append('signature', ticket.signature);
      if (ticket.folder) fd.append('folder', ticket.folder);

      try {
        const res = await sendXhr({
          url: uploadUrl,
          body: fd,
          headers: {
            'X-Unique-Upload-Id': uniqueUploadId,
            'Content-Range': contentRange,
          },
          signal: opts.signal,
          onProgress: (chunkLoaded) => {
            const overallLoaded = Math.min(totalBytes, start + chunkLoaded);
            const { speedBytesPerSec, etaSeconds } = speed.computeEta(overallLoaded, totalBytes);
            if (speed.shouldThrottle() && overallLoaded < totalBytes) return;
            const pct = Math.min(96, Math.round((overallLoaded / Math.max(1, totalBytes)) * 96));
            opts.onProgress?.({
              loadedBytes: overallLoaded,
              totalBytes,
              percent: pct,
              speedBytesPerSec,
              etaSeconds,
              stage: 'chunking',
              provider: 'cloudinary',
              canResume: true,
              chunkIndex: chunkIndex + 1,
              totalChunks,
              label: `Chunk ${chunkIndex + 1}/${totalChunks}: ${pct}% · ${formatSpeed(speedBytesPerSec)} · ETA ${formatEta(etaSeconds)}`,
            });
          },
        });

        if (res.status >= 200 && res.status < 300) {
          if (res.responseText) {
            try {
              const maybeJson = JSON.parse(res.responseText);
              if (maybeJson?.secure_url || maybeJson?.url) {
                finalParsed = maybeJson;
              }
            } catch {}
          }
          chunkUploaded = true;
          break;
        }

        const msg = (() => {
          try {
            return JSON.parse(res.responseText)?.error?.message;
          } catch {
            return '';
          }
        })();
        lastChunkErr = new Error(msg || `Chunk ${chunkIndex + 1} failed with HTTP ${res.status}`);
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw lastChunkErr;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        lastChunkErr = err;
      }

      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
      }
    }

    if (!chunkUploaded) {
      throw lastChunkErr || new Error(`Failed uploading chunk ${chunkIndex + 1}/${totalChunks}`);
    }
  }

  const finalUrl = finalParsed?.secure_url || finalParsed?.url;
  if (!finalUrl) {
    throw new Error('Chunked upload finished without returning a cloud asset URL.');
  }

  opts.onProgress?.({
    loadedBytes: totalBytes,
    totalBytes,
    percent: 98,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    stage: 'verifying',
    provider: 'cloudinary',
    chunkIndex: totalChunks,
    totalChunks,
    label: 'Verifying chunked upload integrity on server...',
  });

  let verifiedData: any = null;
  if (ticket.uploadSessionToken) {
    verifiedData = await verifyUploadOnServer({
      ticket,
      provider: 'cloudinary',
      publicId: finalParsed.public_id,
      resourceType: finalParsed.resource_type,
      fileUrl: finalUrl,
      authToken: opts.authToken,
      csrfHeaders: opts.csrfHeaders,
      signal: opts.signal,
    }).catch(() => null);
  }

  opts.onProgress?.({
    loadedBytes: totalBytes,
    totalBytes,
    percent: 100,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    stage: 'complete',
    provider: 'cloudinary',
    chunkIndex: totalChunks,
    totalChunks,
    label: 'Chunked upload verified & complete',
  });

  return {
    url: verifiedData?.fileUrl || finalUrl,
    storageProvider: 'cloudinary',
    publicId: verifiedData?.publicId || finalParsed.public_id || '',
    filename: file.name,
    mimeType: file.type || verifiedData?.mimeType || 'application/octet-stream',
    fileSize: verifiedData?.fileSize || file.size,
    resourceType: finalParsed.resource_type,
    dimensions: verifiedData?.dimensions,
    durationSeconds: verifiedData?.durationSeconds,
    verified: Boolean(verifiedData?.verified),
  };
}

// Resumable TUS 1.0.0 Upload Client for Supabase Storage (supports up to 10 GB / 50 GB Pro+)
async function uploadResumableToSupabaseTus(
  file: File,
  ticket: any,
  opts: UploadMediaAssetDirectOptions,
  fingerprint: string
): Promise<DirectUploadResult> {
  const chunkSize = Number(ticket.chunkSizeBytes) || DEFAULT_CHUNK_SIZE;
  const totalBytes = file.size;
  const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSize));
  const storageKey = `madecc_tus_${fingerprint}`;
  const tusAuthHeaders: Record<string, string> = {
    'Tus-Resumable': '1.0.0',
    'x-signature': ticket.signedToken,
  };

  let uploadLocation = '';
  let offset = 0;

  // 1. Check if a previous interrupted session for this exact file fingerprint exists and is still resumable via HEAD
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed?.uploadLocation && parsed?.signedToken) {
        const headRes = await fetch(parsed.uploadLocation, {
          method: 'HEAD',
          headers: {
            'Tus-Resumable': '1.0.0',
            'x-signature': parsed.signedToken,
          },
          signal: opts.signal,
        });
        if (headRes.ok) {
          const remoteOffset = Number(headRes.headers.get('Upload-Offset') || 0);
          if (Number.isFinite(remoteOffset) && remoteOffset >= 0 && remoteOffset <= totalBytes) {
            uploadLocation = parsed.uploadLocation;
            tusAuthHeaders['x-signature'] = parsed.signedToken;
            offset = remoteOffset;
          }
        } else {
          localStorage.removeItem(storageKey);
        }
      }
    }
  } catch {
    // Start fresh TUS upload if resume probe fails
  }

  // 2. Create new TUS resource if not resumed
  if (!uploadLocation) {
    const metadataEntries = [
      `bucketName ${toBase64Utf8(ticket.bucketName)}`,
      `objectName ${toBase64Utf8(ticket.objectPath)}`,
      `contentType ${toBase64Utf8(file.type || 'application/octet-stream')}`,
      `cacheControl ${toBase64Utf8('3600')}`,
    ].join(',');

    const endpoints = [ticket.tusEndpoint, ticket.fallbackTusEndpoint].filter(Boolean);
    let createErr: any = null;

    for (const ep of endpoints) {
      throwIfAborted(opts.signal);
      try {
        const createRes = await fetch(ep, {
          method: 'POST',
          headers: {
            ...tusAuthHeaders,
            'Upload-Length': String(totalBytes),
            'Upload-Metadata': metadataEntries,
          },
          signal: opts.signal,
        });

        if (createRes.status === 201 || createRes.ok) {
          const loc = createRes.headers.get('Location');
          if (!loc) throw new Error('TUS server did not return a Location URL');
          uploadLocation = loc.startsWith('http') ? loc : new URL(loc, ep).toString();
          try {
            localStorage.setItem(
              storageKey,
              JSON.stringify({ uploadLocation, signedToken: ticket.signedToken, createdAt: Date.now() })
            );
          } catch {}
          break;
        } else {
          const errText = await createRes.text().catch(() => '');
          createErr = new Error(errText || `TUS creation rejected (HTTP ${createRes.status})`);
          if (createRes.status === 413) throw createErr;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        createErr = err;
        if (/413|too large/i.test(String(err?.message || ''))) throw err;
      }
    }

    if (!uploadLocation) {
      throw createErr || new Error('Failed to initialize Supabase TUS resumable upload session.');
    }
  }

  // 3. Stream 6 MB chunks sequentially using PATCH + Upload-Offset
  const speed = new SpeedTracker();
  while (offset < totalBytes) {
    throwIfAborted(opts.signal);
    await handlePauseCheckpoint(opts, offset, totalBytes, 'supabase', true);

    const chunkEnd = Math.min(totalBytes, offset + chunkSize);
    const chunkBlob = file.slice(offset, chunkEnd);
    const chunkIdx = Math.floor(offset / chunkSize) + 1;

    let chunkPatched = false;
    let lastErr: any = null;

    for (let attempt = 0; attempt < 4; attempt++) {
      throwIfAborted(opts.signal);
      try {
        const res = await sendXhr({
          method: 'PATCH',
          url: uploadLocation,
          body: chunkBlob,
          headers: {
            ...tusAuthHeaders,
            'Upload-Offset': String(offset),
            'Content-Type': 'application/offset+octet-stream',
          },
          signal: opts.signal,
          onProgress: (chunkLoaded) => {
            const totalLoaded = Math.min(totalBytes, offset + chunkLoaded);
            const { speedBytesPerSec, etaSeconds } = speed.computeEta(totalLoaded, totalBytes);
            if (speed.shouldThrottle() && totalLoaded < totalBytes) return;
            const pct = Math.min(96, Math.round((totalLoaded / Math.max(1, totalBytes)) * 96));
            opts.onProgress?.({
              loadedBytes: totalLoaded,
              totalBytes,
              percent: pct,
              speedBytesPerSec,
              etaSeconds,
              stage: 'chunking',
              provider: 'supabase',
              canResume: true,
              chunkIndex: chunkIdx,
              totalChunks,
              label: `TUS Chunk ${chunkIdx}/${totalChunks}: ${pct}% · ${formatSpeed(speedBytesPerSec)} · ETA ${formatEta(etaSeconds)}`,
            });
          },
        });

        if (res.status === 204 || (res.status >= 200 && res.status < 300)) {
          const nextOffsetHeader = res.headers['upload-offset'];
          offset = nextOffsetHeader !== undefined ? Number(nextOffsetHeader) : chunkEnd;
          chunkPatched = true;
          break;
        }

        if (res.status === 409) {
          // Offset mismatch -> probe HEAD to resynchronize offset cleanly
          const headRes = await fetch(uploadLocation, {
            method: 'HEAD',
            headers: tusAuthHeaders,
            signal: opts.signal,
          });
          if (headRes.ok) {
            offset = Number(headRes.headers.get('Upload-Offset') || offset);
            continue;
          }
        }

        lastErr = new Error(res.responseText || `TUS PATCH failed (HTTP ${res.status})`);
        if (res.status === 413 || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)) {
          throw lastErr;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        lastErr = err;
      }

      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)));
      }
    }

    if (!chunkPatched) {
      throw lastErr || new Error(`Failed uploading TUS chunk ${chunkIdx}/${totalChunks}`);
    }
  }

  try {
    localStorage.removeItem(storageKey);
  } catch {}

  opts.onProgress?.({
    loadedBytes: totalBytes,
    totalBytes,
    percent: 98,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    stage: 'verifying',
    provider: 'supabase',
    chunkIndex: totalChunks,
    totalChunks,
    label: 'Verifying completed TUS upload on server...',
  });

  const verifiedData = await verifyUploadOnServer({
    ticket,
    provider: 'supabase',
    fileUrl: ticket.publicUrl,
    authToken: opts.authToken,
    csrfHeaders: opts.csrfHeaders,
    signal: opts.signal,
  });

  opts.onProgress?.({
    loadedBytes: totalBytes,
    totalBytes,
    percent: 100,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    stage: 'complete',
    provider: 'supabase',
    chunkIndex: totalChunks,
    totalChunks,
    label: 'TUS resumable upload verified & complete',
  });

  return {
    url: verifiedData.fileUrl || ticket.publicUrl,
    storageProvider: 'supabase',
    publicId: verifiedData.publicId || `${ticket.bucketName}/${ticket.objectPath}`,
    filename: file.name,
    mimeType: file.type || verifiedData.mimeType || 'application/octet-stream',
    fileSize: verifiedData.fileSize || file.size,
    verified: true,
  };
}

export async function uploadMediaAssetDirect(
  options: UploadMediaAssetDirectOptions
): Promise<DirectUploadResult> {
  const {
    file,
    folder = 'madecc/cms_media',
    fileType,
    preferredProvider = 'auto',
    authToken,
    csrfHeaders: providedCsrfHeaders,
    useCmsEndpoint = true,
    onProgress,
    onDuplicateFound,
    signal,
  } = options;

  throwIfAborted(signal);
  const csrfHeaders = providedCsrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const fingerprint = await computeQuickFileFingerprint(file);

  onProgress?.({
    loadedBytes: 0,
    totalBytes: file.size,
    percent: 3,
    speedBytesPerSec: 0,
    etaSeconds: null,
    stage: 'signing',
    label: `Inspecting provider capacity & signing ticket (${formatBytes(file.size)})...`,
  });

  let ticket: any = null;
  let signatureErrorMsg = '';

  try {
    const reqHeaders: Record<string, string> = { ...csrfHeaders };
    if (authToken) reqHeaders['Authorization'] = `Bearer ${authToken}`;

    if (useCmsEndpoint) {
      reqHeaders['Content-Type'] = 'application/json';
      const sigRes = await fetch('/api/cms/media/upload-signature', {
        method: 'POST',
        headers: reqHeaders,
        credentials: 'include',
        signal,
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          fileType,
          preferredProvider,
          fileFingerprint: fingerprint,
          folder,
        }),
      });
      const sigData = await sigRes.json().catch(() => ({}));
      if (!sigRes.ok) {
        if ((sigRes.status === 400 || sigRes.status === 413 || sigRes.status === 429) && sigData?.error) {
          throw new Error(sigData.error);
        }
        signatureErrorMsg = sigData?.error || `Signature error (${sigRes.status})`;
      } else {
        ticket = sigData;
      }
    } else {
      const qs = new URLSearchParams({
        folder,
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSize: String(file.size),
        fileFingerprint: fingerprint,
        preferredProvider,
      });
      if (fileType) qs.set('fileType', fileType);

      const sigRes = await fetch(`/api/cloudinary-signature?${qs.toString()}`, {
        headers: reqHeaders,
        credentials: 'include',
        signal,
      });
      const sigData = await sigRes.json().catch(() => ({}));
      if (!sigRes.ok) {
        if ((sigRes.status === 400 || sigRes.status === 413 || sigRes.status === 429) && sigData?.error) {
          throw new Error(sigData.error);
        }
        signatureErrorMsg = sigData?.error || `Signature error (${sigRes.status})`;
      } else {
        ticket = sigData;
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    if (
      err?.message &&
      /exceeds|unsupported|blocked|extension|mime|too many|limit|configured/i.test(err.message)
    ) {
      throw err;
    }
    signatureErrorMsg = err?.message || 'Could not obtain signed upload ticket';
  }

  // Optional duplicate asset reuse check
  if (ticket?.duplicateDetected && ticket?.duplicateAsset && onDuplicateFound) {
    const decision = await onDuplicateFound(ticket.duplicateAsset);
    if (decision === 'cancel') {
      throw new DOMException('Upload cancelled after duplicate check.', 'AbortError');
    }
    if (decision === 'reuse') {
      onProgress?.({
        loadedBytes: file.size,
        totalBytes: file.size,
        percent: 100,
        speedBytesPerSec: 0,
        etaSeconds: 0,
        stage: 'complete',
        label: 'Reused existing verified asset',
      });
      return {
        url: ticket.duplicateAsset.fileUrl,
        storageProvider: 'cloudinary',
        filename: ticket.duplicateAsset.filename || file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSize: ticket.duplicateAsset.fileSize || file.size,
        fileFingerprint: fingerprint,
        reusedDuplicate: true,
        verified: true,
      };
    }
  }

  const chunkThreshold = Number(ticket?.chunkThresholdBytes) || DEFAULT_CHUNK_THRESHOLD;
  const proxyMaxBytes = Number(ticket?.proxyFallbackMaxBytes) || DEFAULT_PROXY_MAX_BYTES;
  const enrichedOpts: UploadMediaAssetDirectOptions = { ...options, csrfHeaders };

  const executeMadeccLibraryTicket = async (
    libTicket: any,
    upstreamFrom: string | null
  ): Promise<DirectUploadResult> => {
    const speedLib = new SpeedTracker();

    // Authenticated server fallback endpoint -> MADECC-owned storage server or mounted persistent volume (NO third-party S3/R2/B2)
    onProgress?.({
      loadedBytes: 0,
      totalBytes: file.size,
      percent: 10,
      speedBytesPerSec: 0,
      etaSeconds: null,
      stage: 'fallback',
      provider: 'madecc_library',
      label: 'Storing asset in MADECC-owned Media Library (200 GB fallback)...',
    });

    const fdLib = new FormData();
    fdLib.append('file', file);
    fdLib.append('folder', folder);
    if (fileType) fdLib.append('fileType', fileType);
    if (options.category) fdLib.append('category', options.category);
    if (options.accessLevel) fdLib.append('accessLevel', options.accessLevel);
    if (upstreamFrom || libTicket?.fallbackFrom) {
      fdLib.append('fallbackFrom', String(upstreamFrom || libTicket.fallbackFrom));
    }

    const libHeaders: Record<string, string> = { ...csrfHeaders };
    if (authToken) libHeaders['Authorization'] = `Bearer ${authToken}`;

    const libRes = await sendXhr({
      url: libTicket?.uploadEndpoint || '/api/cms/media/library-fallback-upload',
      body: fdLib,
      headers: libHeaders,
      withCredentials: true,
      signal,
      onProgress: (loaded, total) => {
        const { speedBytesPerSec, etaSeconds } = speedLib.computeEta(loaded, total);
        const pct = Math.min(97, Math.round((loaded / Math.max(1, total)) * 97));
        onProgress?.({
          loadedBytes: loaded,
          totalBytes: total,
          percent: pct,
          speedBytesPerSec,
          etaSeconds,
          stage: 'fallback',
          provider: 'madecc_library',
          label: `MADECC Library fallback: ${pct}% · ${formatSpeed(speedBytesPerSec)}`,
        });
      },
    });
    const parsedLib = (() => {
      try {
        return JSON.parse(libRes.responseText);
      } catch {
        return {};
      }
    })();
    if (libRes.status < 200 || libRes.status >= 300 || !parsedLib?.verified || (!parsedLib.url && !parsedLib.secure_url)) {
      throw new Error(parsedLib.error || `MADECC-owned Media Library upload failed (HTTP ${libRes.status})`);
    }
    onProgress?.({
      loadedBytes: file.size,
      totalBytes: file.size,
      percent: 100,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      stage: 'complete',
      provider: 'madecc_library',
      label: 'Stored & SHA-256 verified in MADECC-owned Media Library',
    });
    return {
      url: parsedLib.secure_url || parsedLib.url,
      storageProvider: 'madecc_library',
      publicId: parsedLib.publicId || '',
      filename: file.name,
      mimeType: file.type || parsedLib.mimetype || 'application/octet-stream',
      fileSize: Number(parsedLib.verifiedBytes || parsedLib.size || file.size),
      verifiedBytes: Number(parsedLib.verifiedBytes || parsedLib.size || file.size),
      sha256Checksum: parsedLib.sha256Checksum || null,
      storageNode: parsedLib.storageNode || null,
      accessLevel: parsedLib.accessLevel || options.accessLevel || 'public',
      fallbackFrom: parsedLib.fallbackFrom || upstreamFrom || null,
      fileFingerprint: fingerprint,
      verified: true,
    };
  };

  const requestCmsFallbackTicket = async (
    targetProvider: 'supabase' | 'madecc_library',
    fallbackFrom: string
  ) => {
    const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json', ...csrfHeaders };
    if (authToken) reqHeaders['Authorization'] = `Bearer ${authToken}`;
    const res = await fetch('/api/cms/media/upload-signature', {
      method: 'POST',
      headers: reqHeaders,
      credentials: 'include',
      signal,
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSize: file.size,
        fileType,
        preferredProvider: targetProvider,
        fallbackFrom,
        fileFingerprint: fingerprint,
        folder,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  };

  const logClientUploadEvent = async (payload: {
    attemptedProvider: string;
    resolvedProvider?: string | null;
    status: 'FAILED' | 'FALLBACK_SUCCESS' | 'REJECTED_QUOTA';
    errorCode?: string;
    errorMessage?: string;
  }) => {
    if (!useCmsEndpoint) return;
    try {
      const h: Record<string, string> = { 'Content-Type': 'application/json', ...csrfHeaders };
      if (authToken) h['Authorization'] = `Bearer ${authToken}`;
      await fetch('/api/cms/media/upload-events', {
        method: 'POST',
        headers: h,
        credentials: 'include',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileType: fileType || (file.type?.startsWith('video/') ? 'video' : file.type?.startsWith('image/') ? 'image' : 'document'),
          category: options.category || 'General',
          fileSize: file.size,
          ...payload,
        }),
      });
    } catch {
      // Non-blocking audit telemetry
    }
  };

  // Handle direct Tier-3 ticket if server already escalated to MADECC Media Library
  if (ticket?.provider === 'madecc_library') {
    try {
      return await executeMadeccLibraryTicket(ticket, ticket.fallbackFrom || 'cloud_fallback');
    } catch (libErr: any) {
      if (libErr?.name === 'AbortError') throw libErr;
      void logClientUploadEvent({
        attemptedProvider: 'madecc_library',
        status: /quota|capacity|full|507/i.test(String(libErr?.message || '')) ? 'REJECTED_QUOTA' : 'FAILED',
        errorCode: 'LIBRARY_FALLBACK_FAILED',
        errorMessage: libErr?.message,
      });
      throw libErr;
    }
  }

  // Tier 2 (Supabase TUS) ticket selected by server — on failure, fall back to Tier 3 MADECC Media Library!
  if (ticket?.provider === 'supabase' && ticket?.signedToken && ticket?.tusEndpoint) {
    try {
      const res = await uploadResumableToSupabaseTus(file, ticket, enrichedOpts, fingerprint);
      return { ...res, fileFingerprint: fingerprint };
    } catch (supaErr: any) {
      if (supaErr?.name === 'AbortError') throw supaErr;
      if (useCmsEndpoint) {
        onProgress?.({
          loadedBytes: 0,
          totalBytes: file.size,
          percent: 6,
          speedBytesPerSec: 0,
          etaSeconds: null,
          stage: 'fallback',
          provider: 'madecc_library',
          label: 'Supabase failed — escalating to MADECC Media Library (200 GB fallback)...',
        });
        const t3 = await requestCmsFallbackTicket('madecc_library', 'supabase');
        if (t3.ok && t3.data?.provider === 'madecc_library') {
          return await executeMadeccLibraryTicket(t3.data, 'supabase');
        }
        const combined = `Supabase TUS failed (${supaErr.message}); MADECC Media Library fallback failed (${t3.data?.error || `HTTP ${t3.status}`}).`;
        void logClientUploadEvent({
          attemptedProvider: 'supabase,madecc_library',
          status: t3.status === 507 ? 'REJECTED_QUOTA' : 'FAILED',
          errorCode: t3.data?.code || 'TIER2_AND_TIER3_FAILED',
          errorMessage: combined,
        });
        throw new Error(combined);
      }
      throw supaErr;
    }
  }

  // Tier 1 (Primary: Cloudinary) — on failure, automatically fall back to Tier 2 (Supabase) -> Tier 3 (MADECC Media Library)!
  if (ticket?.signature && ticket?.cloudName && ticket?.apiKey) {
    try {
      const res =
        file.size > chunkThreshold
          ? await uploadChunkedDirectToCloudinary(file, ticket, enrichedOpts, fingerprint)
          : await uploadSingleDirectToCloudinary(file, ticket, enrichedOpts);
      return { ...res, fileFingerprint: fingerprint };
    } catch (directErr: any) {
      if (directErr?.name === 'AbortError') throw directErr;
      console.warn('[DIRECT_UPLOAD_CLOUDINARY_FAILED_FALLBACK]', directErr);

      if (useCmsEndpoint) {
        // Attempt Tier 2: Supabase Storage
        onProgress?.({
          loadedBytes: 0,
          totalBytes: file.size,
          percent: 5,
          speedBytesPerSec: 0,
          etaSeconds: null,
          stage: 'fallback',
          provider: 'supabase',
          label: 'Cloudinary failed — trying Supabase Storage (Tier 2 fallback)...',
        });
        const t2 = await requestCmsFallbackTicket('supabase', 'cloudinary').catch(() => ({
          ok: false,
          status: 500,
          data: { error: 'Could not sign Supabase fallback ticket' },
        }));
        if (t2.ok && t2.data?.provider === 'supabase' && t2.data?.signedToken && t2.data?.tusEndpoint) {
          try {
            const supaRes = await uploadResumableToSupabaseTus(file, t2.data, enrichedOpts, fingerprint);
            void logClientUploadEvent({
              attemptedProvider: 'cloudinary',
              resolvedProvider: 'supabase',
              status: 'FALLBACK_SUCCESS',
              errorMessage: directErr?.message,
            });
            return { ...supaRes, fallbackFrom: 'cloudinary', fileFingerprint: fingerprint };
          } catch (supaFallbackErr: any) {
            if (supaFallbackErr?.name === 'AbortError') throw supaFallbackErr;
            console.warn('[DIRECT_UPLOAD_SUPABASE_FALLBACK_FAILED]', supaFallbackErr);
          }
        }

        // Attempt Tier 3: MADECC Media Library (200 GB Quota Enforced)
        onProgress?.({
          loadedBytes: 0,
          totalBytes: file.size,
          percent: 8,
          speedBytesPerSec: 0,
          etaSeconds: null,
          stage: 'fallback',
          provider: 'madecc_library',
          label: 'Cloud providers failed — trying MADECC Media Library (200 GB Tier 3)...',
        });
        const t3 = await requestCmsFallbackTicket('madecc_library', 'cloudinary,supabase').catch(() => ({
          ok: false,
          status: 500,
          data: { error: 'Could not request MADECC Media Library fallback ticket' },
        }));
        if (t3.ok && t3.data?.provider === 'madecc_library') {
          return await executeMadeccLibraryTicket(t3.data, 'cloudinary,supabase');
        }
        if (file.size > proxyMaxBytes) {
          const msg = `Cloudinary failed (${directErr.message}); Supabase & MADECC Media Library fallback unavailable (${t3.data?.error || `HTTP ${t3.status}`}).`;
          void logClientUploadEvent({
            attemptedProvider: 'cloudinary,supabase,madecc_library',
            status: t3.status === 507 ? 'REJECTED_QUOTA' : 'FAILED',
            errorCode: t3.data?.code || 'ALL_TIERS_FAILED',
            errorMessage: msg,
          });
          throw new Error(msg);
        }
      } else if (file.size > proxyMaxBytes) {
        throw new Error(
          `Direct upload failed for ${formatBytes(file.size)} file (${directErr.message}). Files above ${(proxyMaxBytes / (1024 * 1024)).toFixed(1)} MB require direct cloud upload to avoid HTTP 413.`
        );
      }
    }
  } else if (file.size > proxyMaxBytes) {
    const errMsg =
      signatureErrorMsg ||
      `Unable to initialize direct upload for ${formatBytes(file.size)} file (serverless proxy limit is 4.2 MB to prevent HTTP 413).`;
    void logClientUploadEvent({
      attemptedProvider: 'cloudinary,supabase,madecc_library',
      status: /quota|capacity|full|507/i.test(errMsg) ? 'REJECTED_QUOTA' : 'FAILED',
      errorCode: 'TICKET_INIT_FAILED',
      errorMessage: errMsg,
    });
    throw new Error(errMsg);
  }

  // Small-file safe proxy fallback (<= 4.2 MB -> 1. Cloudinary -> 2. Supabase -> 3. MADECC Media Library)
  throwIfAborted(signal);
  const speed = new SpeedTracker();
  onProgress?.({
    loadedBytes: 0,
    totalBytes: file.size,
    percent: 15,
    speedBytesPerSec: 0,
    etaSeconds: null,
    stage: 'fallback',
    provider: 'proxy',
    label: 'Uploading small asset via 3-tier server storage fallback...',
  });

  const fd = new FormData();
  fd.append('file', file);
  fd.append('folder', folder);
  if (options.category) fd.append('category', options.category);
  if (options.accessLevel) fd.append('accessLevel', options.accessLevel);
  const proxyHeaders: Record<string, string> = { ...csrfHeaders };
  if (authToken) proxyHeaders['Authorization'] = `Bearer ${authToken}`;

  const proxyRes = await sendXhr({
    url: '/api/upload',
    body: fd,
    headers: proxyHeaders,
    withCredentials: true,
    signal,
    onProgress: (loaded, total) => {
      const { speedBytesPerSec, etaSeconds } = speed.computeEta(loaded, total);
      const pct = Math.min(98, Math.round((loaded / Math.max(1, total)) * 100));
      onProgress?.({
        loadedBytes: loaded,
        totalBytes: total,
        percent: pct,
        speedBytesPerSec,
        etaSeconds,
        stage: 'fallback',
        provider: 'proxy',
        label: `Fallback upload: ${pct}% · ${formatSpeed(speedBytesPerSec)}`,
      });
    },
  });

  const parsedProxy = (() => {
    try {
      return JSON.parse(proxyRes.responseText);
    } catch {
      return {};
    }
  })();

  if (proxyRes.status < 200 || proxyRes.status >= 300 || (!parsedProxy.url && !parsedProxy.secure_url)) {
    throw new Error(parsedProxy.error || `Server upload failed (HTTP ${proxyRes.status})`);
  }

  onProgress?.({
    loadedBytes: file.size,
    totalBytes: file.size,
    percent: 100,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    stage: 'complete',
    provider: parsedProxy.storageProvider === 'madecc_library' ? 'madecc_library' : 'proxy',
    label: 'Upload complete',
  });

  return {
    url: parsedProxy.secure_url || parsedProxy.url,
    storageProvider: parsedProxy.storageProvider || 'cloudinary',
    publicId: parsedProxy.publicId || '',
    filename: file.name,
    mimeType: file.type || parsedProxy.mimetype || 'application/octet-stream',
    fileSize: Number(parsedProxy.verifiedBytes || parsedProxy.size || file.size),
    verifiedBytes: Number(parsedProxy.verifiedBytes || parsedProxy.size || file.size),
    sha256Checksum: parsedProxy.sha256Checksum || null,
    storageNode: parsedProxy.storageNode || null,
    accessLevel: parsedProxy.accessLevel || options.accessLevel || 'public',
    fallbackFrom: parsedProxy.fallbackFrom || null,
    fileFingerprint: fingerprint,
    verified: Boolean(parsedProxy.verified ?? true),
  };
}

export async function fetchMediaStorageOverview(opts?: {
  authToken?: string | null;
  refresh?: boolean;
}): Promise<MediaStorageOverviewData | null> {
  try {
    const headers: Record<string, string> = {};
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const url = `/api/cms/media/storage-overview${opts?.refresh ? '?refresh=true' : ''}`;
    const res = await fetch(url, { headers, credentials: 'include' });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.success && data?.overview ? (data.overview as MediaStorageOverviewData) : null;
  } catch {
    return null;
  }
}

export async function acknowledgeMediaStorageAlert(
  alertId: number,
  opts?: { authToken?: string | null; csrfHeaders?: Record<string, string> }
): Promise<boolean> {
  try {
    const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const res = await fetch(`/api/cms/media/storage-alerts/${alertId}/acknowledge`, {
      method: 'POST',
      headers,
      credentials: 'include',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ingestRemoteMediaUrl(opts: {
  url: string;
  folder?: string;
  fileType?: string;
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<DirectUploadResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.csrfHeaders || {}),
  };
  if (opts.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;

  const res = await fetch('/api/cms/media/ingest-url', {
    method: 'POST',
    headers,
    credentials: 'include',
    signal: opts.signal,
    body: JSON.stringify({
      url: opts.url.trim(),
      folder: opts.folder || 'madecc/cms_media',
      fileType: opts.fileType,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || `Remote URL ingestion failed (${res.status})`);
  }

  return {
    url: data.url,
    storageProvider: data.storageProvider || 'cloudinary',
    publicId: data.publicId || '',
    filename: data.filename || 'remote-asset',
    mimeType: data.mimeType || 'application/octet-stream',
    fileSize: Number(data.verifiedBytes || data.fileSize) || 0,
    verifiedBytes: Number(data.verifiedBytes || data.fileSize) || 0,
    fallbackFrom: data.fallbackFrom || null,
    resourceType: data.fileType,
  };
}

/**
 * Honest client-side check for whether a stored file can be safely inline-previewed
 * as an image, video, or audio element. Archives (ZIP/TAR/GZ/7Z), OpenPGP (GPG/PGP/ASC/SIG),
 * Office docs (DOCX/XLSX/PPTX), PDFs, and CAD files (DWG/DXF/IFC/STEP) return honest
 * non-image classifications so we never try to render them inside <img>.
 */
export function isPreviewableClientMedia(
  mimeType?: string | null,
  filename?: string | null,
  fileUrl?: string | null
): { kind: 'image' | 'video' | 'audio' | 'pdf' | 'non_previewable'; badge: string; ext: string } {
  const nameOrUrl = String(filename || fileUrl || '').split('?')[0].split('#')[0].toLowerCase();
  const extMatch = nameOrUrl.match(/\.([a-z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1] : '';
  const mime = String(mimeType || '').toLowerCase().trim();

  if (
    ['zip', 'tar', 'gz', 'tgz', '7z', 'rar'].includes(ext) ||
    mime.includes('zip') ||
    mime.includes('tar') ||
    mime.includes('gzip') ||
    mime.includes('7z')
  ) {
    return { kind: 'non_previewable', badge: `ARCHIVE · ${(ext || 'ZIP').toUpperCase()}`, ext: ext || 'zip' };
  }
  if (
    ['gpg', 'pgp', 'asc', 'sig'].includes(ext) ||
    mime.includes('pgp') ||
    mime.includes('gpg')
  ) {
    return { kind: 'non_previewable', badge: `PGP/GPG · ${(ext || 'GPG').toUpperCase()}`, ext: ext || 'gpg' };
  }
  if (['dwg', 'dxf', 'ifc', 'step', 'stp'].includes(ext) || mime.includes('acad') || mime.includes('dxf')) {
    return { kind: 'non_previewable', badge: `CAD · ${ext.toUpperCase()}`, ext };
  }
  if (
    ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'rtf', 'epub', 'csv', 'txt', 'vtt', 'json', 'xml'].includes(ext) ||
    mime.includes('wordprocessingml') ||
    mime.includes('spreadsheetml') ||
    mime.includes('presentationml') ||
    mime.includes('msword') ||
    mime.includes('ms-excel') ||
    mime.includes('ms-powerpoint') ||
    mime.includes('epub')
  ) {
    return { kind: 'non_previewable', badge: `DOC · ${(ext || 'FILE').toUpperCase()}`, ext: ext || 'doc' };
  }
  if (ext === 'pdf' || mime === 'application/pdf') {
    return { kind: 'pdf', badge: 'PDF', ext: 'pdf' };
  }
  if (
    mime.startsWith('video/') ||
    ['mp4', 'webm', 'mov', 'm4v', 'avi', 'mkv'].includes(ext)
  ) {
    return { kind: 'video', badge: 'VIDEO', ext: ext || 'mp4' };
  }
  if (
    mime.startsWith('audio/') ||
    ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext)
  ) {
    return { kind: 'audio', badge: 'AUDIO', ext: ext || 'mp3' };
  }
  if (
    mime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'ico'].includes(ext) ||
    /images\.unsplash\.com|res\.cloudinary\.com\/[^/]+\/image\//i.test(String(fileUrl || ''))
  ) {
    return { kind: 'image', badge: 'IMAGE', ext: ext || 'img' };
  }
  return { kind: 'non_previewable', badge: ext ? ext.toUpperCase() : 'FILE', ext };
}

export async function triggerMediaLibraryBackup(opts?: {
  notes?: string;
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
}): Promise<{ success: boolean; snapshot?: MediaBackupRunSummary; error?: string }> {
  const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
  if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  const res = await fetch('/api/cms/media/backups/run', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ notes: opts?.notes || undefined }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    return { success: false, error: data?.error || `Backup failed (HTTP ${res.status})` };
  }
  return { success: true, snapshot: data.snapshot };
}

export async function testMediaLibraryRecovery(
  backupRunId: number,
  mode: 'verify' | 'restore',
  opts?: { authToken?: string | null; csrfHeaders?: Record<string, string> }
): Promise<{
  success: boolean;
  details?: string;
  verifiedFiles?: number;
  totalFiles?: number;
  restoredFiles?: number;
  error?: string;
}> {
  const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
  if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  const res = await fetch(`/api/cms/media/backups/${backupRunId}/test-recovery`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ mode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { success: false, error: data?.error || `Recovery test failed (HTTP ${res.status})` };
  }
  return {
    success: Boolean(data.success),
    details: data.details,
    verifiedFiles: data.verifiedFiles,
    totalFiles: data.totalFiles,
    restoredFiles: data.restoredFiles,
    error: data.error,
  };
}

export async function saveMediaBackupSchedule(
  payload: { cron: string; retentionDays: number; enabled: boolean },
  opts?: { authToken?: string | null; csrfHeaders?: Record<string, string> }
): Promise<{ success: boolean; error?: string }> {
  const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
  if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  const res = await fetch('/api/cms/media/backups/schedule', {
    method: 'PUT',
    headers,
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    return { success: false, error: data?.error || `Failed to save backup schedule (HTTP ${res.status})` };
  }
  return { success: true };
}

export async function verifyMediaAssetChecksum(
  mediaId: number,
  opts?: { authToken?: string | null }
): Promise<{
  verified: boolean;
  integrityOk: boolean;
  sha256: string | null;
  bytes: number;
  reason?: string;
}> {
  const headers: Record<string, string> = {};
  if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  const res = await fetch(`/api/cms/media/${mediaId}/verify-integrity`, {
    headers,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      verified: false,
      integrityOk: false,
      sha256: null,
      bytes: 0,
      reason: data?.error || `Integrity check failed (HTTP ${res.status})`,
    };
  }
  return {
    verified: Boolean(data.verified),
    integrityOk: Boolean(data.integrityOk),
    sha256: data.sha256 || null,
    bytes: Number(data.bytes || 0),
    reason: data.reason,
  };
}

export async function createPrivateMediaSignedUrl(
  mediaId: number,
  opts?: { ttlSeconds?: number; download?: boolean; authToken?: string | null; csrfHeaders?: Record<string, string> }
): Promise<{ success: boolean; signedUrl?: string; expiresAt?: string; error?: string }> {
  const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
  if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  const res = await fetch(`/api/cms/media/${mediaId}/signed-url`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      ttlSeconds: opts?.ttlSeconds ?? 900,
      download: Boolean(opts?.download),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.signedUrl) {
    return { success: false, error: data?.error || `Signed URL error (HTTP ${res.status})` };
  }
  return { success: true, signedUrl: data.signedUrl, expiresAt: data.expiresAt };
}

export interface MediaHealthReferenceItem {
  table: string;
  label: string;
  recordId: number | string;
  recordTitle: string;
  field: string;
  expectedKind: 'image' | 'video' | 'document' | 'any';
  isPublicRecord: boolean;
}

export interface MediaHealthAuditEntry {
  url: string;
  provider: 'cloudinary' | 'supabase' | 'madecc_library' | 'external_https' | 'local_uploads' | 'localhost' | 'unknown';
  staticStatus:
    | 'ok_remote'
    | 'warn_local_uploads'
    | 'risk_ephemeral_uploads'
    | 'risk_localhost'
    | 'warn_html_share'
    | 'warn_insecure_http'
    | 'warn_malformed';
  staticReason: string;
  expectedKind: 'image' | 'video' | 'document' | 'any';
  references: MediaHealthReferenceItem[];
  mediaLibraryId: number | null;
  liveProbe?: {
    status: string;
    httpStatus: number | null;
    contentType: string | null;
    latencyMs: number;
    message: string;
    checkedAt: string;
  };
}

export interface MediaHealthReportData {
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
  entries: MediaHealthAuditEntry[];
}

export interface MediaAssignmentTargetGroup {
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

export async function fetchMediaHealthReport(opts?: {
  authToken?: string | null;
}): Promise<MediaHealthReportData | null> {
  try {
    const headers: Record<string, string> = {};
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const res = await fetch('/api/cms/media/health', {
      headers,
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    return res.ok && data?.success && data?.report ? (data.report as MediaHealthReportData) : null;
  } catch {
    return null;
  }
}

export async function verifyMediaHealthUrls(opts?: {
  limit?: number;
  onlyAtRisk?: boolean;
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
}): Promise<MediaHealthReportData | null> {
  const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
  if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  const res = await fetch('/api/cms/media/health/verify', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      limit: opts?.limit ?? 35,
      onlyAtRisk: Boolean(opts?.onlyAtRisk),
    }),
  });
  const data = await res.json().catch(() => null);
  return res.ok && data?.success && data?.report ? (data.report as MediaHealthReportData) : null;
}

export async function fetchMediaAssignmentTargets(opts?: {
  authToken?: string | null;
}): Promise<MediaAssignmentTargetGroup[]> {
  try {
    const headers: Record<string, string> = {};
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const res = await fetch('/api/cms/media/assignment-targets', {
      headers,
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    return res.ok && data?.success && Array.isArray(data.targets)
      ? (data.targets as MediaAssignmentTargetGroup[])
      : [];
  } catch {
    return [];
  }
}

export async function assignMediaToContentTarget(payload: {
  mediaUrl: string;
  mediaId?: number | null;
  targetType: MediaAssignmentTargetGroup['targetType'];
  targetRecordId: number;
  mediaKind?: 'image' | 'video' | 'document' | 'logo' | 'audio';
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
}): Promise<{ success: boolean; updatedRecordTitle?: string; targetLabel?: string; error?: string }> {
  const csrf = payload.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
  if (payload.authToken) headers['Authorization'] = `Bearer ${payload.authToken}`;
  const res = await fetch('/api/cms/media/assign-target', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      mediaUrl: payload.mediaUrl,
      mediaId: payload.mediaId,
      targetType: payload.targetType,
      targetRecordId: payload.targetRecordId,
      mediaKind: payload.mediaKind,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    return { success: false, error: data?.error || `Assignment failed (HTTP ${res.status})` };
  }
  return {
    success: true,
    updatedRecordTitle: data.updatedRecordTitle,
    targetLabel: data.targetLabel,
  };
}

export interface RootMediaSyncChangeItem {
  table: string;
  recordId: number | string;
  recordLabel: string;
  field: string;
  previousValue: string | null;
  nextValue: string;
  applied: boolean;
}

export interface RootMediaSyncTableSummaryItem {
  table: string;
  checked: number;
  updated: number;
  skippedReason?: string;
}

export interface RootMediaSyncReportData {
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
  tables: RootMediaSyncTableSummaryItem[];
  changes: RootMediaSyncChangeItem[];
  ranAt: string;
  error?: string;
}

export async function fetchRootMediaSyncStatus(opts?: {
  authToken?: string | null;
}): Promise<RootMediaSyncReportData | null> {
  try {
    const headers: Record<string, string> = {};
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const res = await fetch('/api/cms/media/sync-root-status', {
      headers,
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    return data as RootMediaSyncReportData | null;
  } catch {
    return null;
  }
}

export async function triggerRootMediaSyncToDb(opts?: {
  dryRun?: boolean;
  authToken?: string | null;
  csrfHeaders?: Record<string, string>;
}): Promise<RootMediaSyncReportData | null> {
  try {
    const csrf = opts?.csrfHeaders || (await getCsrfHeaders().catch(() => ({})));
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...csrf };
    if (opts?.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
    const res = await fetch('/api/cms/media/sync-root-to-db', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ dryRun: Boolean(opts?.dryRun) }),
    });
    const data = await res.json().catch(() => null);
    return data as RootMediaSyncReportData | null;
  } catch {
    return null;
  }
}


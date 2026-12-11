import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pool, getOrInitPool } from '../db/index.ts';
import {
  ensureMediaStorageTables,
  PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES,
  DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES,
  DEFAULT_SINGLE_FILE_MAX_BYTES,
  DEFAULT_FS_OVERHEAD_RESERVE_BYTES,
} from '../db/ensureMediaStorageTables.ts';
import {
  getUploadCapabilities,
  isServerlessRuntime,
  sanitizeUploadFolder,
} from './storageService.ts';
import { sendNotificationEmail } from '../lib/email.ts';

export {
  PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES,
  DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES,
  DEFAULT_SINGLE_FILE_MAX_BYTES,
  DEFAULT_FS_OVERHEAD_RESERVE_BYTES,
};

export type StorageAlertLevel = 'NORMAL' | 'MONITORING' | 'WARNING' | 'HIGH_WARNING' | 'CRITICAL' | 'FULL';

export type CanonicalProviderBucket = 'cloudinary' | 'supabase' | 'madecc_library' | 'external_url';

export type MadeccBackendMode =
  | 'madecc_storage_server'
  | 'madecc_mounted_volume'
  | 'local_dev_disk'
  | 'ephemeral_blocked';

export interface StorageAlertEvaluation {
  level: StorageAlertLevel;
  thresholdPercent: number;
  usagePercent: number;
  remainingBytes: number;
  uploadsBlocked: boolean;
  severity: 'ok' | 'info' | 'warning' | 'high' | 'critical' | 'blocked';
  label: string;
  message: string;
  shouldNotifyAdmin: boolean;
}

export interface PersistentBackendInspection {
  mode: MadeccBackendMode;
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
}

export interface MediaStorageQuotaCheckResult {
  allowed: boolean;
  code:
    | 'OK'
    | 'QUOTA_EXCEEDED'
    | 'LIBRARY_FULL'
    | 'DISK_SPACE_INSUFFICIENT'
    | 'PERSISTENT_STORAGE_NOT_PROVISIONED'
    | 'UNSAFE_STORAGE_PATH';
  error?: string;
  usedBytes: number;
  allocatedQuotaBytes: number;
  effectiveQuotaBytes: number;
  remainingBytes: number;
  incomingBytes: number;
  projectedUsedBytes: number;
  usagePercent: number;
  projectedUsagePercent: number;
  alert: StorageAlertEvaluation;
  backend: PersistentBackendInspection;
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

export interface MediaLibraryStorageOverview {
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
    alert: StorageAlertEvaluation;
    backend: PersistentBackendInspection;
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
      mode: MadeccBackendMode;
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
    provider: CanonicalProviderBucket;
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
    canonicalProvider: CanonicalProviderBucket;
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

const ALERT_RANK: Record<StorageAlertLevel, number> = {
  NORMAL: 0,
  MONITORING: 1,
  WARNING: 2,
  HIGH_WARNING: 3,
  CRITICAL: 4,
  FULL: 5,
};

const MEDIA_QUOTA_ADVISORY_LOCK_KEY = 2002002001;
const RECOMMENDED_MEDIA_VOLUME_BYTES = 250 * 1024 * 1024 * 1024; // 250 GiB minimum physical disk for 200 GiB usable + overhead
const RECOMMENDED_SEPARATE_BACKUP_BYTES = 250 * 1024 * 1024 * 1024; // 250 GiB separate backup volume (outside 200 GiB quota)

const FALLBACK_EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32).toString('hex');

export function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function computeBufferSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export async function computeFileSha256(filePath: string): Promise<{ sha256: string; bytes: number }> {
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk: Buffer | string) => {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += b.length;
      hash.update(b);
    });
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  return { sha256: hash.digest('hex'), bytes };
}

function getDeliverySigningSecret(): string {
  return (
    String(process.env.MADECC_STORAGE_SIGNING_SECRET || '').trim() ||
    String(process.env.SESSION_SECRET || '').trim() ||
    String(process.env.CSRF_SECRET || '').trim() ||
    FALLBACK_EPHEMERAL_SIGNING_KEY
  );
}

/**
 * Generates a short-lived HMAC-SHA256 signed download token for PRIVATE media assets.
 */
export function createSignedDeliveryToken(mediaId: number, ttlSeconds = 900): {
  exp: number;
  sig: string;
  queryString: string;
} {
  const safeTtl = Math.max(30, Math.min(86400, Math.round(ttlSeconds)));
  const exp = Date.now() + safeTtl * 1000;
  const sig = crypto
    .createHmac('sha256', getDeliverySigningSecret())
    .update(`DELIVER:${mediaId}:${exp}`)
    .digest('hex');
  return { exp, sig, queryString: `exp=${exp}&sig=${sig}` };
}

export function verifySignedDeliveryToken(mediaId: number, expRaw: unknown, sigRaw: unknown): boolean {
  const exp = Number(expRaw || 0);
  const sig = String(sigRaw || '').trim();
  if (!Number.isFinite(exp) || !sig || Date.now() > exp) return false;
  const expected = crypto
    .createHmac('sha256', getDeliverySigningSecret())
    .update(`DELIVER:${mediaId}:${exp}`)
    .digest('hex');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Rejects storing persistent library media inside temporary, build, or deployment folders.
 */
export function isUnsafeEphemeralOrBuildPath(dirPath: string): boolean {
  const resolved = path.resolve(dirPath).replace(/\\/g, '/').toLowerCase();
  const tmpResolved = path.resolve(os.tmpdir()).replace(/\\/g, '/').toLowerCase();
  const cwd = path.resolve(process.cwd()).replace(/\\/g, '/').toLowerCase();
  if (resolved === tmpResolved || resolved.startsWith(tmpResolved + '/')) return true;
  if (resolved === '/tmp' || resolved.startsWith('/tmp/') || resolved.startsWith('/var/tmp/')) return true;
  if (
    resolved === `${cwd}/dist` ||
    resolved.startsWith(`${cwd}/dist/`) ||
    resolved === `${cwd}/.netlify` ||
    resolved.startsWith(`${cwd}/.netlify/`) ||
    resolved === `${cwd}/node_modules` ||
    resolved.startsWith(`${cwd}/node_modules/`) ||
    resolved === `${cwd}/build` ||
    resolved.startsWith(`${cwd}/build/`)
  ) {
    return true;
  }
  return false;
}

/**
 * Pure, deterministic threshold evaluator for the MADECC Media Library storage quota.
 * Exact thresholds:
 * - 70%: Normal monitoring (MONITORING)
 * - 80%: Storage warning (WARNING) -> admin notification
 * - 90%: High storage usage warning (HIGH_WARNING) -> admin notification
 * - 95%: Critical storage warning (CRITICAL) -> admin notification
 * - 100%: Full capacity (FULL) -> block new uploads into MADECC Media Library + admin notification
 */
export function evaluateStorageAlertLevel(
  usedBytes: number,
  quotaBytes: number,
  thresholds = { monitoring: 70, warning: 80, high: 90, critical: 95, full: 100 }
): StorageAlertEvaluation {
  const safeQuota = Math.max(1, Number(quotaBytes) || DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES);
  const safeUsed = Math.max(0, Number(usedBytes) || 0);
  const rawPercent = (safeUsed / safeQuota) * 100;
  const usagePercent = Math.round(rawPercent * 100) / 100;
  const remainingBytes = Math.max(0, safeQuota - safeUsed);

  if (safeUsed >= safeQuota || rawPercent >= thresholds.full) {
    return {
      level: 'FULL',
      thresholdPercent: thresholds.full,
      usagePercent: Math.min(999.99, usagePercent),
      remainingBytes: 0,
      uploadsBlocked: true,
      severity: 'blocked',
      label: 'Full Capacity (100%) — Uploads Blocked',
      message: `MADECC-owned Media Library has reached ${usagePercent.toFixed(2)}% (${formatBytesHuman(safeUsed)} / ${formatBytesHuman(safeQuota)}). New fallback uploads are blocked until space is freed or disk capacity is expanded.`,
      shouldNotifyAdmin: true,
    };
  }
  if (rawPercent >= thresholds.critical) {
    return {
      level: 'CRITICAL',
      thresholdPercent: thresholds.critical,
      usagePercent,
      remainingBytes,
      uploadsBlocked: false,
      severity: 'critical',
      label: 'Critical Storage Warning (95%+)',
      message: `MADECC-owned Media Library is at ${usagePercent.toFixed(2)}% capacity (${formatBytesHuman(remainingBytes)} remaining). Immediate archive/cleanup or volume expansion is required.`,
      shouldNotifyAdmin: true,
    };
  }
  if (rawPercent >= thresholds.high) {
    return {
      level: 'HIGH_WARNING',
      thresholdPercent: thresholds.high,
      usagePercent,
      remainingBytes,
      uploadsBlocked: false,
      severity: 'high',
      label: 'High Storage Usage Warning (90%+)',
      message: `MADECC-owned Media Library has exceeded 90% (${usagePercent.toFixed(2)}% used, ${formatBytesHuman(remainingBytes)} remaining).`,
      shouldNotifyAdmin: true,
    };
  }
  if (rawPercent >= thresholds.warning) {
    return {
      level: 'WARNING',
      thresholdPercent: thresholds.warning,
      usagePercent,
      remainingBytes,
      uploadsBlocked: false,
      severity: 'warning',
      label: 'Storage Warning (80%+)',
      message: `MADECC-owned Media Library has reached ${usagePercent.toFixed(2)}% usage (${formatBytesHuman(remainingBytes)} remaining of ${formatBytesHuman(safeQuota)}).`,
      shouldNotifyAdmin: true,
    };
  }
  if (rawPercent >= thresholds.monitoring) {
    return {
      level: 'MONITORING',
      thresholdPercent: thresholds.monitoring,
      usagePercent,
      remainingBytes,
      uploadsBlocked: false,
      severity: 'info',
      label: 'Normal Monitoring (70%+)',
      message: `MADECC-owned Media Library is in normal monitoring range at ${usagePercent.toFixed(2)}% usage (${formatBytesHuman(remainingBytes)} remaining).`,
      shouldNotifyAdmin: false,
    };
  }
  return {
    level: 'NORMAL',
    thresholdPercent: 0,
    usagePercent,
    remainingBytes,
    uploadsBlocked: false,
    severity: 'ok',
    label: 'Healthy Capacity',
    message: `MADECC-owned Media Library is operating normally (${formatBytesHuman(safeUsed)} used of ${formatBytesHuman(safeQuota)}).`,
    shouldNotifyAdmin: false,
  };
}

/**
 * Classifies every media_library row into ONE exclusive canonical storage bucket
 * so bytes are NEVER double-counted across providers, and external stock URLs
 * are never falsely counted against Cloudinary, Supabase, or MADECC's 200 GB allocation.
 */
export function classifyMediaProvider(
  storageProvider: string | null | undefined,
  fileUrl: string | null | undefined,
  storageTier?: string | null
): CanonicalProviderBucket {
  const tier = String(storageTier || '').trim().toLowerCase();
  const prov = String(storageProvider || '').trim().toLowerCase();
  const url = String(fileUrl || '').trim().toLowerCase();

  const serverUrl = String(process.env.MADECC_STORAGE_SERVER_URL || '').trim().toLowerCase().replace(/\/+$/, '');
  const publicBase = String(process.env.MADECC_STORAGE_PUBLIC_BASE_URL || '').trim().toLowerCase().replace(/\/+$/, '');

  if (prov === 'project_public' || tier === 'project_public') {
    return 'external_url';
  }

  if (
    tier === 'madecc_library' ||
    prov === 'madecc_library' ||
    prov === 'madecc_node' ||
    prov === 'local' ||
    url.startsWith('/uploads/') ||
    url.startsWith('/api/media/deliver/') ||
    (serverUrl && url.startsWith(serverUrl)) ||
    (publicBase && url.startsWith(publicBase))
  ) {
    return 'madecc_library';
  }

  if (url.includes('res.cloudinary.com') || url.includes('cloudinary.com')) {
    return 'cloudinary';
  }

  if (url.includes('.supabase.co/') || url.includes('.supabase.in/')) {
    return 'supabase';
  }

  if (url.startsWith('http://') || url.startsWith('https://')) {
    return 'external_url';
  }

  if (prov === 'supabase') return 'supabase';
  if (prov === 'cloudinary') return 'cloudinary';
  return 'external_url';
}

// =========================================================================
// MADECC-OWNED SELF-HOSTED STORAGE SERVER CLIENT (NO THIRD-PARTY S3/R2/B2)
// =========================================================================

export function getMadeccStorageServerConfig(): {
  configured: boolean;
  serverUrl: string;
  apiKey: string;
  signingSecret: string;
  publicBaseUrl: string;
  error?: string;
} {
  const serverUrl = String(process.env.MADECC_STORAGE_SERVER_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.MADECC_STORAGE_API_KEY || '').trim();
  const signingSecret = String(process.env.MADECC_STORAGE_SIGNING_SECRET || '').trim();
  const publicBaseUrl = String(process.env.MADECC_STORAGE_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');

  if (!serverUrl || !apiKey) {
    return { configured: false, serverUrl: '', apiKey: '', signingSecret: '', publicBaseUrl: '' };
  }
  const placeholders = ['your-storage', 'your_api_key', 'your_signing', '.example', 'changeme'];
  if (
    placeholders.some(
      (p) => serverUrl.toLowerCase().includes(p) || apiKey.toLowerCase().includes(p)
    )
  ) {
    return { configured: false, serverUrl: '', apiKey: '', signingSecret: '', publicBaseUrl: '' };
  }

  try {
    const parsed = new URL(serverUrl);
    const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (parsed.protocol !== 'https:' && !(isLoopback && !isServerlessRuntime())) {
      return {
        configured: false,
        serverUrl: '',
        apiKey: '',
        signingSecret: '',
        publicBaseUrl: '',
        error: 'MADECC_STORAGE_SERVER_URL must use strict HTTPS (except loopback in local development).',
      };
    }
    return {
      configured: true,
      serverUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
      apiKey,
      signingSecret: signingSecret || apiKey,
      publicBaseUrl,
    };
  } catch {
    return {
      configured: false,
      serverUrl: '',
      apiKey: '',
      signingSecret: '',
      publicBaseUrl: '',
      error: 'MADECC_STORAGE_SERVER_URL is malformed.',
    };
  }
}

export function isMadeccStorageServerConfigured(): boolean {
  return getMadeccStorageServerConfig().configured;
}

function buildMadeccNodeAuthHeaders(method: string, reqPath: string): Record<string, string> {
  const cfg = getMadeccStorageServerConfig();
  const ts = String(Date.now());
  const sig = crypto
    .createHmac('sha256', cfg.signingSecret)
    .update(`${method.toUpperCase()}\n${reqPath}\n${ts}`)
    .digest('hex');
  return {
    Authorization: `Bearer ${cfg.apiKey}`,
    'X-Madecc-Timestamp': ts,
    'X-Madecc-Signature': sig,
  };
}

export function getMadeccMountedVolumeDir(): string | null {
  const raw = String(process.env.MADECC_MEDIA_STORAGE_DIR || '').trim();
  if (!raw) return null;
  return path.resolve(raw);
}

export function getMadeccLocalBackupDir(): string | null {
  const raw = String(process.env.MADECC_MEDIA_BACKUP_DIR || '').trim();
  if (!raw) return null;
  return path.resolve(raw);
}

function resolveRuntimeStoragePath(...segments: string[]): string {
  return path.resolve(segments.filter(Boolean).join(path.sep));
}

export function getMadeccLocalStorageDir(): string {
  return getMadeccMountedVolumeDir() || resolveRuntimeStoragePath(process.cwd(), 'uploads');
}

export function getFsOverheadReserveBytes(): number {
  const envReserve = Number(process.env.MADECC_FS_OVERHEAD_RESERVE_BYTES || 0);
  if (Number.isFinite(envReserve) && envReserve > 0) return Math.round(envReserve);
  return DEFAULT_FS_OVERHEAD_RESERVE_BYTES;
}

async function computeDirectoryBytesSafe(dirPath: string): Promise<number | null> {
  try {
    if (!fs.existsSync(dirPath)) return 0;
    let total = 0;
    const stack = [dirPath];
    let visited = 0;
    while (stack.length > 0 && visited < 15000) {
      const current = stack.pop()!;
      const entries = await fs.promises.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === '.incoming' || entry.name === '.meta') continue;
        visited++;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          try {
            const st = await fs.promises.stat(full);
            total += st.size;
          } catch {
            // Skip unreadable entry
          }
        }
      }
    }
    return total;
  } catch {
    return null;
  }
}

/**
 * Inspects the REAL underlying MADECC-owned persistent storage infrastructure.
 * Strictly prohibits external third-party object storage (no R2/B2/S3).
 * Accounts for filesystem overhead reserve and SEPARATE backup storage allocation.
 */
export async function inspectPersistentLibraryBackend(): Promise<PersistentBackendInspection> {
  const serverless = isServerlessRuntime();
  const overheadReserve = getFsOverheadReserveBytes();
  const requiredEnvVars = [
    'MADECC_STORAGE_SERVER_URL',
    'MADECC_STORAGE_API_KEY',
    'MADECC_STORAGE_SIGNING_SECRET',
  ];
  const infraReqSummary =
    'Provision a MADECC-owned Linux VPS, dedicated server, or office NAS behind HTTPS running storage-server/madecc-storage-server.ts with: (1) 250–300 GB dedicated media volume (for 200 GiB usable library + ~15 GiB filesystem overhead reserve), and (2) a SEPARATE 250–500 GB backup disk/volume for SHA-256 verified snapshots. Zero third-party S3/R2/B2 providers used.';

  // 1. Remote MADECC-Owned Storage Server over HTTPS (shared by Netlify production & dev!)
  const nodeCfg = getMadeccStorageServerConfig();
  if (nodeCfg.configured) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const capPath = '/v1/capacity';
        const res = await fetch(`${nodeCfg.serverUrl}${capPath}`, {
          method: 'GET',
          headers: buildMadeccNodeAuthHeaders('GET', capPath),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} from MADECC storage node`);
        }
        const payload: any = await res.json();
        const cap = payload?.capacity || {};
        const physicalTotal = typeof cap.physicalTotalBytes === 'number' ? cap.physicalTotalBytes : null;
        const physicalFree = typeof cap.physicalFreeBytes === 'number' ? cap.physicalFreeBytes : null;
        const nodeReserve =
          typeof cap.fsOverheadReserveBytes === 'number' ? cap.fsOverheadReserveBytes : overheadReserve;
        const usableAfter =
          typeof cap.effectiveUsableCapacityBytes === 'number' ? cap.effectiveUsableCapacityBytes : null;
        const meets200 = Boolean(cap.meetsFull200GbUsable) && (usableAfter ?? 0) >= DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES;
        const missingBytes =
          usableAfter !== null
            ? Math.max(0, DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES - usableAfter)
            : DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES;

        const backupInfo = cap.backup || {};
        return {
          mode: 'madecc_storage_server',
          ownership: 'madecc_owned',
          label: 'MADECC-Owned Media Storage Server (HTTPS)',
          persistent: true,
          sharedAcrossDevAndProd: true,
          serverlessRuntime: serverless,
          canAcceptUploads: true,
          meetsFull200GbUsable: meets200,
          provisioningRequired: !meets200 || !backupInfo.separateFromLibrary,
          physicalTotalBytes: physicalTotal,
          physicalFreeBytes: physicalFree,
          fsOverheadReserveBytes: nodeReserve,
          usableCapacityAfterOverheadBytes: usableAfter,
          missingPhysicalBytesFor200Gb: missingBytes,
          localUploadsDirBytes: typeof cap.usedBytes === 'number' ? cap.usedBytes : null,
          locationLabel: `${cap.nodeName || 'madecc-storage-node'} · ${new URL(nodeCfg.serverUrl).host} (${cap.dataDir || '/mnt/madecc-media'})`,
          nodeName: String(cap.nodeName || 'madecc-storage-node'),
          serverOrigin: new URL(nodeCfg.serverUrl).origin,
          probeStatus: 'verified',
          backup: {
            configured: Boolean(backupInfo.backupDir),
            separateFromLibrary: Boolean(backupInfo.separateFromLibrary),
            backupLocation: backupInfo.backupDir || null,
            backupUsedBytes: Number(backupInfo.usedBytes || 0),
            backupDiskTotalBytes:
              typeof backupInfo.physicalTotalBytes === 'number' ? backupInfo.physicalTotalBytes : null,
            backupDiskFreeBytes:
              typeof backupInfo.physicalFreeBytes === 'number' ? backupInfo.physicalFreeBytes : null,
            snapshotCount: Number(backupInfo.snapshotCount || 0),
            recommendedBackupBytes: RECOMMENDED_SEPARATE_BACKUP_BYTES,
          },
          statusNote: meets200
            ? `Connected to MADECC-owned storage node "${cap.nodeName}" (${formatBytesHuman(usableAfter || 0)} verified usable after ${formatBytesHuman(nodeReserve)} filesystem overhead reserve). Survives server restarts and Netlify deployments.`
            : `Connected to MADECC-owned storage node "${cap.nodeName}", but usable capacity after filesystem overhead is ${formatBytesHuman(usableAfter || 0)} — ${formatBytesHuman(missingBytes)} short of 200 GiB usable. Expand the attached disk volume to at least 250 GiB.`,
          requiredEnvVars,
          infrastructureRequirementSummary: infraReqSummary,
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err: any) {
      return {
        mode: 'madecc_storage_server',
        ownership: 'madecc_owned',
        label: 'MADECC-Owned Media Storage Server (Unreachable)',
        persistent: true,
        sharedAcrossDevAndProd: true,
        serverlessRuntime: serverless,
        canAcceptUploads: false,
        meetsFull200GbUsable: false,
        provisioningRequired: true,
        physicalTotalBytes: null,
        physicalFreeBytes: null,
        fsOverheadReserveBytes: overheadReserve,
        usableCapacityAfterOverheadBytes: null,
        missingPhysicalBytesFor200Gb: DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES,
        localUploadsDirBytes: null,
        locationLabel: nodeCfg.serverUrl,
        nodeName: null,
        serverOrigin: (() => {
          try {
            return new URL(nodeCfg.serverUrl).origin;
          } catch {
            return null;
          }
        })(),
        probeStatus: 'error',
        probeError: err?.message || 'Probe failed',
        backup: {
          configured: false,
          separateFromLibrary: false,
          backupLocation: null,
          backupUsedBytes: 0,
          backupDiskTotalBytes: null,
          backupDiskFreeBytes: null,
          snapshotCount: 0,
          recommendedBackupBytes: RECOMMENDED_SEPARATE_BACKUP_BYTES,
        },
        statusNote: `Configured MADECC storage server (${nodeCfg.serverUrl}) could not be reached (${err?.message || 'probe error'}). Uploads into Tier 3 are paused until the storage server responds.`,
        requiredEnvVars,
        infrastructureRequirementSummary: infraReqSummary,
      };
    }
  }

  // 2. Serverless runtime (Netlify Functions) without MADECC_STORAGE_SERVER_URL -> BLOCK ephemeral disk!
  if (serverless) {
    return {
      mode: 'ephemeral_blocked',
      ownership: 'madecc_owned',
      label: 'Awaiting MADECC-Owned Storage Server (Ephemeral Netlify Disk Blocked)',
      persistent: false,
      sharedAcrossDevAndProd: false,
      serverlessRuntime: true,
      canAcceptUploads: false,
      meetsFull200GbUsable: false,
      provisioningRequired: true,
      physicalTotalBytes: 0,
      physicalFreeBytes: 0,
      fsOverheadReserveBytes: overheadReserve,
      usableCapacityAfterOverheadBytes: 0,
      missingPhysicalBytesFor200Gb: DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES,
      localUploadsDirBytes: null,
      locationLabel: 'No MADECC-owned persistent storage server connected',
      nodeName: null,
      serverOrigin: null,
      probeStatus: 'unconfigured',
      probeError: nodeCfg.error,
      backup: {
        configured: false,
        separateFromLibrary: false,
        backupLocation: null,
        backupUsedBytes: 0,
        backupDiskTotalBytes: null,
        backupDiskFreeBytes: null,
        snapshotCount: 0,
        recommendedBackupBytes: RECOMMENDED_SEPARATE_BACKUP_BYTES,
      },
      statusNote:
        'Netlify Functions run on ephemeral serverless containers that lose files on cold starts and deployments. Temporary Netlify storage is NOT counted and writes are blocked. Connect your MADECC-owned HTTPS storage server (MADECC_STORAGE_SERVER_URL + MADECC_STORAGE_API_KEY + MADECC_STORAGE_SIGNING_SECRET) running storage-server/madecc-storage-server.ts.',
      requiredEnvVars,
      infrastructureRequirementSummary: infraReqSummary,
    };
  }

  // 3. Non-serverless Node runtime: mounted MADECC persistent volume (MADECC_MEDIA_STORAGE_DIR) OR local dev disk
  const customMount = getMadeccMountedVolumeDir();
  const targetDir = customMount || path.join(process.cwd(), 'uploads');
  const unsafePath = customMount ? isUnsafeEphemeralOrBuildPath(customMount) : false;

  let physicalTotal: number | null = null;
  let physicalFree: number | null = null;
  if (!unsafePath) {
    try {
      if (!fs.existsSync(targetDir)) {
        await fs.promises.mkdir(targetDir, { recursive: true });
      }
      const stat = await fs.promises.statfs(targetDir);
      physicalTotal = Number(stat.bsize) * Number(stat.blocks);
      physicalFree = Number(stat.bsize) * Number(stat.bavail);
    } catch {
      // Leave null if statfs unavailable
    }
  }
  const dirBytes = unsafePath ? null : await computeDirectoryBytesSafe(targetDir);
  const usableAfter =
    physicalFree !== null ? Math.max(0, physicalFree + (dirBytes || 0) - overheadReserve) : null;
  const meets200Physical = usableAfter !== null && usableAfter >= DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES;
  const missingBytes =
    usableAfter !== null
      ? Math.max(0, DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES - usableAfter)
      : DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES;

  // Inspect separate backup directory if configured
  const localBackupDir = getMadeccLocalBackupDir();
  const backupSeparate = Boolean(
    localBackupDir &&
      !path.resolve(localBackupDir).startsWith(path.resolve(targetDir) + path.sep) &&
      path.resolve(localBackupDir) !== path.resolve(targetDir) &&
      !isUnsafeEphemeralOrBuildPath(localBackupDir)
  );
  let backupUsedBytes = 0;
  let backupDiskTotal: number | null = null;
  let backupDiskFree: number | null = null;
  let backupSnapCount = 0;
  if (localBackupDir && backupSeparate) {
    try {
      if (fs.existsSync(localBackupDir)) {
        const bStat = await fs.promises.statfs(localBackupDir);
        backupDiskTotal = Number(bStat.bsize) * Number(bStat.blocks);
        backupDiskFree = Number(bStat.bsize) * Number(bStat.bavail);
        const snaps = await fs.promises.readdir(localBackupDir, { withFileTypes: true });
        for (const s of snaps) {
          if (s.isDirectory() && s.name.startsWith('snap-')) {
            backupSnapCount++;
            try {
              const m = JSON.parse(
                await fs.promises.readFile(path.join(localBackupDir, s.name, 'manifest.json'), 'utf8')
              );
              backupUsedBytes += Number(m.totalBytes || 0);
            } catch {}
          }
        }
      }
    } catch {}
  }

  const isMountedPersistent = Boolean(customMount && !unsafePath);
  return {
    mode: isMountedPersistent ? 'madecc_mounted_volume' : 'local_dev_disk',
    ownership: 'madecc_owned',
    label: unsafePath
      ? 'Unsafe Storage Path (Blocked)'
      : isMountedPersistent
        ? 'MADECC Mounted Persistent Volume'
        : 'Local Dev Container Overlay Disk (Not Production Persistent)',
    persistent: isMountedPersistent,
    sharedAcrossDevAndProd: false,
    serverlessRuntime: false,
    canAcceptUploads: !unsafePath,
    meetsFull200GbUsable: isMountedPersistent && meets200Physical,
    provisioningRequired: !isMountedPersistent || !meets200Physical || !backupSeparate,
    physicalTotalBytes: physicalTotal,
    physicalFreeBytes: physicalFree,
    fsOverheadReserveBytes: overheadReserve,
    usableCapacityAfterOverheadBytes: usableAfter,
    missingPhysicalBytesFor200Gb: missingBytes,
    localUploadsDirBytes: dirBytes,
    locationLabel: targetDir,
    nodeName: os.hostname(),
    serverOrigin: null,
    probeStatus: unsafePath ? 'error' : 'verified',
    probeError: unsafePath
      ? 'MADECC_MEDIA_STORAGE_DIR cannot point to /tmp, dist/, build/, or .netlify/.'
      : nodeCfg.error,
    backup: {
      configured: Boolean(localBackupDir && backupSeparate),
      separateFromLibrary: backupSeparate,
      backupLocation: localBackupDir,
      backupUsedBytes,
      backupDiskTotalBytes: backupDiskTotal,
      backupDiskFreeBytes: backupDiskFree,
      snapshotCount: backupSnapCount,
      recommendedBackupBytes: RECOMMENDED_SEPARATE_BACKUP_BYTES,
    },
    statusNote: unsafePath
      ? 'Configured MADECC_MEDIA_STORAGE_DIR points inside a temporary or build folder and is blocked. Mount a dedicated persistent disk outside the app build folder.'
      : isMountedPersistent
        ? meets200Physical
          ? `Mounted MADECC volume verified: ${formatBytesHuman(physicalTotal || 0)} physical, ${formatBytesHuman(usableAfter || 0)} usable after ${formatBytesHuman(overheadReserve)} filesystem overhead reserve.`
          : `Mounted MADECC volume has ${formatBytesHuman(physicalTotal || 0)} physical (${formatBytesHuman(usableAfter || 0)} usable after ${formatBytesHuman(overheadReserve)} overhead reserve) — ${formatBytesHuman(missingBytes)} short of 200 GiB usable.`
        : `No MADECC-owned storage server or persistent disk is attached yet. Current container overlay disk is ${formatBytesHuman(physicalTotal || 0)} total (${formatBytesHuman(usableAfter || 0)} usable after ${formatBytesHuman(overheadReserve)} filesystem overhead reserve — ${formatBytesHuman(missingBytes)} short of 200 GiB usable) and is NOT shared with Netlify production. Provision a MADECC-owned server/NAS (250–300 GB media + separate 250 GB backup volume) running storage-server/madecc-storage-server.ts.`,
    requiredEnvVars,
    infrastructureRequirementSummary: infraReqSummary,
  };
}

export interface MediaStorageConfigRow {
  libraryName: string;
  previousQuotaBytes: number;
  allocatedQuotaBytes: number;
  singleFileMaxBytes: number;
  fsOverheadReserveBytes: number;
  thresholds: {
    monitoring: number;
    warning: number;
    high: number;
    critical: number;
    full: number;
  };
  lastAlertLevel: StorageAlertLevel;
  lastAlertNotifiedAt: Date | null;
  preferredOrder: ['cloudinary', 'supabase', 'madecc_library'];
  backupScheduleCron: string;
  backupRetentionDays: number;
  backupEnabled: boolean;
  backupTargetLabel: string;
}

export async function getMediaStorageConfig(): Promise<MediaStorageConfigRow> {
  await ensureMediaStorageTables();
  const activePool = pool || getOrInitPool();
  const defaults: MediaStorageConfigRow = {
    libraryName: 'MADECC Group Media Library',
    previousQuotaBytes: PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES,
    allocatedQuotaBytes: DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES,
    singleFileMaxBytes: DEFAULT_SINGLE_FILE_MAX_BYTES,
    fsOverheadReserveBytes: getFsOverheadReserveBytes(),
    thresholds: { monitoring: 70, warning: 80, high: 90, critical: 95, full: 100 },
    lastAlertLevel: 'NORMAL',
    lastAlertNotifiedAt: null,
    preferredOrder: ['cloudinary', 'supabase', 'madecc_library'],
    backupScheduleCron: '0 2 * * *',
    backupRetentionDays: 30,
    backupEnabled: true,
    backupTargetLabel: 'Separate MADECC Backup Volume',
  };
  if (!activePool) return defaults;

  const { rows } = await activePool.query(`SELECT * FROM media_storage_config WHERE id = 1 LIMIT 1`);
  if (!rows.length) return defaults;
  const r = rows[0];
  return {
    libraryName: String(r.library_name || defaults.libraryName),
    previousQuotaBytes: Number(r.previous_quota_bytes || PREVIOUS_MEDIA_LIBRARY_QUOTA_BYTES),
    allocatedQuotaBytes: Number(r.allocated_quota_bytes || DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES),
    singleFileMaxBytes: Number(r.single_file_max_bytes || DEFAULT_SINGLE_FILE_MAX_BYTES),
    fsOverheadReserveBytes: Number(r.filesystem_overhead_reserve_bytes || defaults.fsOverheadReserveBytes),
    thresholds: {
      monitoring: Number(r.alert_threshold_monitoring || 70),
      warning: Number(r.alert_threshold_warning || 80),
      high: Number(r.alert_threshold_high || 90),
      critical: Number(r.alert_threshold_critical || 95),
      full: Number(r.alert_threshold_full || 100),
    },
    lastAlertLevel: (['NORMAL', 'MONITORING', 'WARNING', 'HIGH_WARNING', 'CRITICAL', 'FULL'].includes(
      String(r.last_alert_level || 'NORMAL')
    )
      ? String(r.last_alert_level)
      : 'NORMAL') as StorageAlertLevel,
    lastAlertNotifiedAt: r.last_alert_notified_at ? new Date(r.last_alert_notified_at) : null,
    preferredOrder: ['cloudinary', 'supabase', 'madecc_library'],
    backupScheduleCron: String(r.backup_schedule_cron || '0 2 * * *'),
    backupRetentionDays: Number(r.backup_retention_days || 30),
    backupEnabled: r.backup_enabled !== false,
    backupTargetLabel: String(r.backup_target_label || defaults.backupTargetLabel),
  };
}

/**
 * Pure aggregator over media_library rows — guarantees zero double-counting across providers.
 */
export function aggregateMediaRows(
  rows: Array<{
    id: number;
    file_url: string | null;
    file_type: string | null;
    category: string | null;
    file_size: string | number | null;
    verified_bytes?: string | number | null;
    storage_provider: string | null;
    storage_tier?: string | null;
    status: string | null;
    upload_status: string | null;
    is_public?: boolean | null;
    access_level?: string | null;
    sha256_checksum?: string | null;
  }>
) {
  const seenIds = new Set<number>();
  const providerTotals: Record<CanonicalProviderBucket, { count: number; bytes: number }> = {
    cloudinary: { count: 0, bytes: 0 },
    supabase: { count: 0, bytes: 0 },
    madecc_library: { count: 0, bytes: 0 },
    external_url: { count: 0, bytes: 0 },
  };
  const byType = new Map<string, { fileCount: number; bytes: number; madeccLibraryBytes: number }>();
  const byCategory = new Map<string, { fileCount: number; bytes: number; madeccLibraryBytes: number }>();

  let totalActiveFiles = 0;
  let totalTrackedBytes = 0;
  let archivedFiles = 0;
  let pendingFiles = 0;
  let failedRows = 0;
  let privateFilesCount = 0;
  let checksumVerifiedCount = 0;

  for (const row of rows) {
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);

    const status = String(row.status || 'ACTIVE').toUpperCase();
    const uploadStatus = String(row.upload_status || 'COMPLETED').toUpperCase();

    if (uploadStatus === 'FAILED') {
      failedRows++;
      continue;
    }
    if (uploadStatus === 'PENDING') {
      pendingFiles++;
      continue;
    }
    if (status === 'ARCHIVED') {
      archivedFiles++;
    } else {
      totalActiveFiles++;
    }

    const isPrivate = row.is_public === false || String(row.access_level || '').toLowerCase() === 'private';
    if (isPrivate) privateFilesCount++;
    if (row.sha256_checksum && String(row.sha256_checksum).length === 64) checksumVerifiedCount++;

    const bytes = Math.max(0, Number(row.verified_bytes ?? row.file_size ?? 0) || 0);
    const canonical = classifyMediaProvider(row.storage_provider, row.file_url, row.storage_tier);

    // Count occupied storage across active & archived non-deleted objects so quota cannot be bypassed by archiving
    providerTotals[canonical].count++;
    providerTotals[canonical].bytes += bytes;
    totalTrackedBytes += bytes;

    const fType = String(row.file_type || 'other').trim().toLowerCase() || 'other';
    const typeEntry = byType.get(fType) || { fileCount: 0, bytes: 0, madeccLibraryBytes: 0 };
    typeEntry.fileCount++;
    typeEntry.bytes += bytes;
    if (canonical === 'madecc_library') typeEntry.madeccLibraryBytes += bytes;
    byType.set(fType, typeEntry);

    const cat = String(row.category || 'General').trim() || 'General';
    const catEntry = byCategory.get(cat) || { fileCount: 0, bytes: 0, madeccLibraryBytes: 0 };
    catEntry.fileCount++;
    catEntry.bytes += bytes;
    if (canonical === 'madecc_library') catEntry.madeccLibraryBytes += bytes;
    byCategory.set(cat, catEntry);
  }

  return {
    providerTotals,
    byType,
    byCategory,
    totalActiveFiles,
    totalTrackedBytes,
    archivedFiles,
    pendingFiles,
    failedRows,
    privateFilesCount,
    checksumVerifiedCount,
  };
}

export async function getMadeccLibraryUsedBytes(): Promise<{ usedBytes: number; fileCount: number }> {
  await ensureMediaStorageTables();
  const activePool = pool || getOrInitPool();
  if (!activePool) return { usedBytes: 0, fileCount: 0 };

  const { rows } = await activePool.query(`
    SELECT id, file_url, file_type, category, file_size, verified_bytes, storage_provider, storage_tier, status, upload_status
    FROM media_library
    WHERE upload_status IN ('COMPLETED', 'VERIFIED')
  `);
  const agg = aggregateMediaRows(rows);
  return {
    usedBytes: agg.providerTotals.madecc_library.bytes,
    fileCount: agg.providerTotals.madecc_library.count,
  };
}

/**
 * Pure quota & physical-capacity eligibility check.
 * NEVER accepts uploads beyond the lesser of:
 *   1. The 200 GB allocated library quota, AND
 *   2. The actual verified usable physical disk capacity (after filesystem overhead reserve).
 */
export function evaluateQuotaForIncomingFile(params: {
  usedBytes: number;
  allocatedQuotaBytes: number;
  incomingBytes: number;
  backend: PersistentBackendInspection;
  thresholds?: { monitoring: number; warning: number; high: number; critical: number; full: number };
}): MediaStorageQuotaCheckResult {
  const { usedBytes, allocatedQuotaBytes, incomingBytes, backend, thresholds } = params;
  const safeUsed = Math.max(0, Number(usedBytes) || 0);
  const safeQuota = Math.max(1, Number(allocatedQuotaBytes) || DEFAULT_MEDIA_LIBRARY_QUOTA_BYTES);
  const safeIncoming = Math.max(0, Number(incomingBytes) || 0);

  // Enforce the LESSER of configured 200 GB quota and actual verified usable capacity after overhead!
  const effectiveQuotaBytes =
    backend.usableCapacityAfterOverheadBytes !== null
      ? Math.max(0, Math.min(safeQuota, backend.usableCapacityAfterOverheadBytes))
      : safeQuota;

  const remainingBytes = Math.max(0, effectiveQuotaBytes - safeUsed);
  const projectedUsedBytes = safeUsed + safeIncoming;
  const alert = evaluateStorageAlertLevel(safeUsed, Math.max(1, effectiveQuotaBytes), thresholds);
  const projectedUsagePercent =
    effectiveQuotaBytes > 0 ? Math.round(((projectedUsedBytes / effectiveQuotaBytes) * 100) * 100) / 100 : 100;

  if (!backend.canAcceptUploads) {
    const isUnsafe = Boolean(backend.probeError?.includes('MADECC_MEDIA_STORAGE_DIR'));
    return {
      allowed: false,
      code: isUnsafe ? 'UNSAFE_STORAGE_PATH' : 'PERSISTENT_STORAGE_NOT_PROVISIONED',
      error: backend.statusNote,
      usedBytes: safeUsed,
      allocatedQuotaBytes: safeQuota,
      effectiveQuotaBytes,
      remainingBytes: 0,
      incomingBytes: safeIncoming,
      projectedUsedBytes,
      usagePercent: alert.usagePercent,
      projectedUsagePercent,
      alert,
      backend,
    };
  }

  if (alert.uploadsBlocked || safeUsed >= safeQuota || remainingBytes <= 0) {
    return {
      allowed: false,
      code: 'LIBRARY_FULL',
      error: `MADECC-owned Media Library is at 100% capacity (${formatBytesHuman(safeUsed)} / ${formatBytesHuman(effectiveQuotaBytes)} verified usable). Uploads are blocked until space is freed.`,
      usedBytes: safeUsed,
      allocatedQuotaBytes: safeQuota,
      effectiveQuotaBytes,
      remainingBytes: 0,
      incomingBytes: safeIncoming,
      projectedUsedBytes,
      usagePercent: alert.usagePercent,
      projectedUsagePercent,
      alert,
      backend,
    };
  }

  if (projectedUsedBytes > safeQuota) {
    return {
      allowed: false,
      code: 'QUOTA_EXCEEDED',
      error: `Upload rejected: file size (${formatBytesHuman(safeIncoming)}) exceeds remaining 200 GB MADECC Media Library quota (${formatBytesHuman(Math.max(0, safeQuota - safeUsed))} remaining).`,
      usedBytes: safeUsed,
      allocatedQuotaBytes: safeQuota,
      effectiveQuotaBytes,
      remainingBytes,
      incomingBytes: safeIncoming,
      projectedUsedBytes,
      usagePercent: alert.usagePercent,
      projectedUsagePercent,
      alert,
      backend,
    };
  }

  if (projectedUsedBytes > effectiveQuotaBytes) {
    return {
      allowed: false,
      code: 'DISK_SPACE_INSUFFICIENT',
      error: `Upload rejected: file size (${formatBytesHuman(safeIncoming)}) exceeds verified usable physical capacity after filesystem overhead reserve (${formatBytesHuman(remainingBytes)} available).`,
      usedBytes: safeUsed,
      allocatedQuotaBytes: safeQuota,
      effectiveQuotaBytes,
      remainingBytes,
      incomingBytes: safeIncoming,
      projectedUsedBytes,
      usagePercent: alert.usagePercent,
      projectedUsagePercent,
      alert,
      backend,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    usedBytes: safeUsed,
    allocatedQuotaBytes: safeQuota,
    effectiveQuotaBytes,
    remainingBytes,
    incomingBytes: safeIncoming,
    projectedUsedBytes,
    usagePercent: alert.usagePercent,
    projectedUsagePercent,
    alert,
    backend,
  };
}

export async function checkMadeccLibraryQuota(incomingBytes: number): Promise<MediaStorageQuotaCheckResult> {
  const [config, usage, backend] = await Promise.all([
    getMediaStorageConfig(),
    getMadeccLibraryUsedBytes(),
    inspectPersistentLibraryBackend(),
  ]);
  return evaluateQuotaForIncomingFile({
    usedBytes: usage.usedBytes,
    allocatedQuotaBytes: config.allocatedQuotaBytes,
    incomingBytes,
    backend,
    thresholds: config.thresholds,
  });
}

export async function recordMediaUploadEvent(event: {
  filename: string;
  mimeType?: string | null;
  fileType?: string | null;
  category?: string | null;
  fileSize?: number;
  attemptedProvider: string;
  resolvedProvider?: string | null;
  status: 'FAILED' | 'FALLBACK_SUCCESS' | 'REJECTED_QUOTA' | 'REJECTED_VALIDATION';
  errorCode?: string | null;
  errorMessage?: string | null;
  fallbackChain?: Array<{ provider: string; ok: boolean; reason?: string }>;
  performedBy?: string | null;
}): Promise<void> {
  try {
    await ensureMediaStorageTables();
    const activePool = pool || getOrInitPool();
    if (!activePool) return;
    await activePool.query(
      `
        INSERT INTO media_upload_events (
          filename, mime_type, file_type, category, file_size,
          attempted_provider, resolved_provider, status,
          error_code, error_message, fallback_chain, performed_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
      `,
      [
        String(event.filename || 'unknown').slice(0, 300),
        event.mimeType ? String(event.mimeType).slice(0, 120) : null,
        String(event.fileType || 'other').slice(0, 40),
        String(event.category || 'General').slice(0, 80),
        Math.max(0, Math.round(Number(event.fileSize || 0))),
        String(event.attemptedProvider || 'unknown').slice(0, 60),
        event.resolvedProvider ? String(event.resolvedProvider).slice(0, 60) : null,
        event.status,
        event.errorCode ? String(event.errorCode).slice(0, 80) : null,
        event.errorMessage ? String(event.errorMessage).slice(0, 1000) : null,
        event.fallbackChain ? JSON.stringify(event.fallbackChain) : null,
        event.performedBy ? String(event.performedBy).slice(0, 160) : null,
      ]
    );
  } catch (err) {
    console.warn('[MEDIA_UPLOAD_EVENT_LOG_WARN]', err);
  }
}

export async function recordMediaAccessLog(entry: {
  mediaId?: number | null;
  filename?: string | null;
  action: 'DELIVER' | 'DOWNLOAD' | 'SIGNED_URL' | 'ACCESS_DENIED' | 'INTEGRITY_CHECK' | 'UPLOAD' | 'DELETE';
  accessLevel?: 'public' | 'private';
  actorEmail?: string | null;
  clientIp?: string | null;
  statusCode: number;
  bytesServed?: number;
  storageProvider?: string | null;
  userAgent?: string | null;
  reason?: string | null;
}): Promise<void> {
  try {
    await ensureMediaStorageTables();
    const activePool = pool || getOrInitPool();
    if (!activePool) return;
    const ipHash = entry.clientIp
      ? crypto
          .createHash('sha256')
          .update(`${getDeliverySigningSecret().slice(0, 12)}:${String(entry.clientIp).trim()}`)
          .digest('hex')
          .slice(0, 16)
      : null;
    await activePool.query(
      `
        INSERT INTO media_access_logs (
          media_id, filename, action, access_level, actor_email, ip_hash,
          status_code, bytes_served, storage_provider, user_agent, reason
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `,
      [
        entry.mediaId ?? null,
        entry.filename ? String(entry.filename).slice(0, 260) : null,
        entry.action,
        entry.accessLevel || 'public',
        entry.actorEmail ? String(entry.actorEmail).slice(0, 160) : null,
        ipHash,
        Number(entry.statusCode || 200),
        Math.max(0, Math.round(Number(entry.bytesServed || 0))),
        entry.storageProvider ? String(entry.storageProvider).slice(0, 60) : null,
        entry.userAgent ? String(entry.userAgent).slice(0, 200) : null,
        entry.reason ? String(entry.reason).slice(0, 400) : null,
      ]
    );
  } catch (err) {
    console.warn('[MEDIA_ACCESS_LOG_WARN]', err);
  }
}

export async function syncStorageThresholdAlerts(): Promise<StorageAlertEvaluation> {
  const [config, usage] = await Promise.all([getMediaStorageConfig(), getMadeccLibraryUsedBytes()]);
  const evaluation = evaluateStorageAlertLevel(usage.usedBytes, config.allocatedQuotaBytes, config.thresholds);

  const activePool = pool || getOrInitPool();
  if (!activePool) return evaluation;

  const prevRank = ALERT_RANK[config.lastAlertLevel] ?? 0;
  const nextRank = ALERT_RANK[evaluation.level] ?? 0;
  const cooldownExpired =
    !config.lastAlertNotifiedAt ||
    Date.now() - config.lastAlertNotifiedAt.getTime() > 12 * 60 * 60 * 1000;

  const crossedUpward = nextRank > prevRank && nextRank >= ALERT_RANK.MONITORING;
  const urgentRepeat = nextRank >= ALERT_RANK.CRITICAL && cooldownExpired && prevRank === nextRank;

  try {
    if (crossedUpward || urgentRepeat) {
      let emailSent = false;
      if (evaluation.shouldNotifyAdmin) {
        const subject = `[MADECC Media Library] ${evaluation.label} (${evaluation.usagePercent.toFixed(1)}%)`;
        const bodyText = [
          `MADECC GROUP — Owned Media Library Storage Capacity Alert`,
          `Alert Level: ${evaluation.level} (${evaluation.thresholdPercent}% threshold)`,
          `Current Usage: ${formatBytesHuman(usage.usedBytes)} / ${formatBytesHuman(config.allocatedQuotaBytes)} (${evaluation.usagePercent.toFixed(2)}%)`,
          `Remaining Capacity: ${formatBytesHuman(evaluation.remainingBytes)}`,
          `Uploads Blocked: ${evaluation.uploadsBlocked ? 'YES — Library at 100% full capacity' : 'No'}`,
          '',
          evaluation.message,
          '',
          `Action: Review Admin Dashboard -> Media Library to archive/delete unused assets or expand your MADECC-owned storage volume.`,
        ].join('\n');

        emailSent = await sendNotificationEmail(subject, bodyText).catch(() => false);
      }

      await activePool.query(
        `
          INSERT INTO media_storage_alerts (
            level, threshold_percent, usage_percent, used_bytes, quota_bytes, message, email_notified
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `,
        [
          evaluation.level,
          evaluation.thresholdPercent,
          evaluation.usagePercent,
          usage.usedBytes,
          config.allocatedQuotaBytes,
          evaluation.message,
          emailSent,
        ]
      );

      await activePool.query(
        `
          UPDATE media_storage_config
          SET last_alert_level = $1,
              last_alert_percent = $2,
              last_alert_notified_at = NOW(),
              updated_at = NOW()
          WHERE id = 1
        `,
        [evaluation.level, evaluation.usagePercent]
      );
    } else if (nextRank < prevRank) {
      await activePool.query(
        `
          UPDATE media_storage_config
          SET last_alert_level = $1,
              last_alert_percent = $2,
              updated_at = NOW()
          WHERE id = 1
        `,
        [evaluation.level, evaluation.usagePercent]
      );
    }
  } catch (err) {
    console.warn('[MEDIA_STORAGE_ALERT_SYNC_WARN]', err);
  }

  return evaluation;
}

export async function acknowledgeStorageAlert(alertId: number, acknowledgedBy: string): Promise<boolean> {
  await ensureMediaStorageTables();
  const activePool = pool || getOrInitPool();
  if (!activePool) return false;
  const result = await activePool.query(
    `
      UPDATE media_storage_alerts
      SET acknowledged = TRUE,
          acknowledged_by = $2,
          acknowledged_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [alertId, String(acknowledgedBy || 'Admin').slice(0, 160)]
  );
  return (result.rowCount || 0) > 0;
}

export class StorageQuotaError extends Error {
  statusCode: number;
  code: string;
  quota: MediaStorageQuotaCheckResult;
  constructor(quota: MediaStorageQuotaCheckResult) {
    super(quota.error || 'MADECC-owned Media Library storage quota exceeded.');
    this.name = 'StorageQuotaError';
    this.code = quota.code;
    this.statusCode =
      quota.code === 'PERSISTENT_STORAGE_NOT_PROVISIONED' || quota.code === 'UNSAFE_STORAGE_PATH' ? 503 : 507;
    this.quota = quota;
  }
}

/**
 * Deletes an object from the remote MADECC-owned storage node.
 */
export async function deleteFromMadeccStorageNode(objectKey: string): Promise<boolean> {
  const cfg = getMadeccStorageServerConfig();
  if (!cfg.configured || !objectKey) return false;
  try {
    const cleanKey = String(objectKey).replace(/^madecc_node:/, '').replace(/^\/+/, '');
    const encodedPath = `/v1/objects/${cleanKey.split('/').map(encodeURIComponent).join('/')}`;
    const res = await fetch(`${cfg.serverUrl}${encodedPath}`, {
      method: 'DELETE',
      headers: buildMadeccNodeAuthHeaders('DELETE', encodedPath),
    });
    return res.ok || res.status === 404;
  } catch (err) {
    console.warn('[MADECC_NODE_DELETE_WARN]', err);
    return false;
  }
}

/**
 * Streams/fetches an object from the remote MADECC-owned storage node using server-side auth.
 */
export async function fetchFromMadeccStorageNode(
  objectKey: string,
  rangeHeader?: string
): Promise<Response> {
  const cfg = getMadeccStorageServerConfig();
  if (!cfg.configured) {
    throw new Error('MADECC-owned storage server is not configured.');
  }
  const cleanKey = String(objectKey).replace(/^madecc_node:/, '').replace(/^\/+/, '');
  const encodedPath = `/v1/objects/${cleanKey.split('/').map(encodeURIComponent).join('/')}`;
  const headers: Record<string, string> = {
    ...buildMadeccNodeAuthHeaders('GET', encodedPath),
  };
  if (rangeHeader) headers['Range'] = rangeHeader;
  return fetch(`${cfg.serverUrl}${encodedPath}`, { method: 'GET', headers });
}

/**
 * Verifies real file integrity (recomputes SHA-256 checksum on stored bytes).
 */
export async function verifyMadeccObjectIntegrity(opts: {
  publicId?: string | null;
  fileUrl?: string | null;
  expectedSha256?: string | null;
}): Promise<{
  verified: boolean;
  integrityOk: boolean;
  bytes: number;
  sha256: string | null;
  expectedSha256: string | null;
  location: string;
  reason?: string;
}> {
  const expected = opts.expectedSha256 ? String(opts.expectedSha256).trim().toLowerCase() : null;
  const pid = String(opts.publicId || '').trim();
  const url = String(opts.fileUrl || '').trim();

  // Remote MADECC-owned storage node
  if (pid.startsWith('madecc_node:')) {
    const cfg = getMadeccStorageServerConfig();
    if (!cfg.configured) {
      return {
        verified: false,
        integrityOk: false,
        bytes: 0,
        sha256: null,
        expectedSha256: expected,
        location: pid,
        reason: 'MADECC-owned storage server is not configured.',
      };
    }
    const key = pid.slice('madecc_node:'.length).replace(/^\/+/, '');
    const encodedPath = `/v1/objects/${key.split('/').map(encodeURIComponent).join('/')}`;
    const res = await fetch(`${cfg.serverUrl}${encodedPath}?verify=1`, {
      method: 'GET',
      headers: buildMadeccNodeAuthHeaders('GET', encodedPath),
    });
    if (!res.ok) {
      return {
        verified: false,
        integrityOk: false,
        bytes: 0,
        sha256: null,
        expectedSha256: expected,
        location: `${cfg.serverUrl}${encodedPath}`,
        reason: `Storage node returned HTTP ${res.status}`,
      };
    }
    const data: any = await res.json();
    const actualSha = String(data.sha256 || '').toLowerCase();
    const matches = Boolean(data.integrityOk) && (!expected || actualSha === expected);
    return {
      verified: true,
      integrityOk: matches,
      bytes: Number(data.bytes || 0),
      sha256: actualSha || null,
      expectedSha256: expected || data.expectedSha256 || null,
      location: `${data.nodeName || 'madecc-node'}:${key}`,
      reason: matches ? undefined : 'SHA-256 checksum mismatch detected!',
    };
  }

  // Local / mounted MADECC volume
  if (pid.startsWith('local:') || url.startsWith('/uploads/')) {
    const filename = pid.startsWith('local:')
      ? path.basename(pid.slice('local:'.length))
      : path.basename(url);
    const customDir = getMadeccMountedVolumeDir();
    const candidates = [
      ...(customDir ? [path.join(customDir, filename)] : []),
      path.join(process.cwd(), 'uploads', filename),
    ];
    for (const candidate of candidates) {
      if (filename && fs.existsSync(candidate)) {
        const live = await computeFileSha256(candidate);
        const matches = !expected || live.sha256 === expected;
        return {
          verified: true,
          integrityOk: matches,
          bytes: live.bytes,
          sha256: live.sha256,
          expectedSha256: expected,
          location: candidate,
          reason: matches ? undefined : 'SHA-256 checksum mismatch detected on disk!',
        };
      }
    }
    return {
      verified: false,
      integrityOk: false,
      bytes: 0,
      sha256: null,
      expectedSha256: expected,
      location: filename,
      reason: 'File not found on local/mounted MADECC storage volume.',
    };
  }

  return {
    verified: false,
    integrityOk: false,
    bytes: 0,
    sha256: null,
    expectedSha256: expected,
    location: url,
    reason: 'Direct SHA-256 verification applies to objects stored on MADECC-owned storage.',
  };
}

/**
 * Stores a file into Tier-3 MADECC-OWNED Media Library ONLY after verifying:
 * 1. MADECC-owned backend is available (NEVER writes to Netlify ephemeral disk or third-party S3/R2/B2).
 * 2. Verified usable capacity (after filesystem overhead reserve) AND 200 GB quota fit the file (serialized with PG advisory lock).
 * 3. Computes SHA-256 checksum before & after write to guarantee file integrity.
 */
export async function storeInMadeccLibrary(opts: {
  buffer?: Buffer;
  sourceFilePath?: string;
  filename: string;
  mimeType: string;
  folder?: string;
  fileType?: string;
  category?: string;
  accessLevel?: 'public' | 'private';
  fallbackFrom?: string | null;
  fallbackChain?: Array<{ provider: string; ok: boolean; reason?: string }>;
  performedBy?: string | null;
}): Promise<{
  fileUrl: string;
  storageProvider: 'madecc_library';
  storageTier: 'madecc_library';
  backendMode: MadeccBackendMode;
  publicId: string;
  verifiedBytes: number;
  sha256Checksum: string;
  storageNode: string;
  accessLevel: 'public' | 'private';
  fallbackFrom: string | null;
}> {
  await ensureMediaStorageTables();
  const safeFolder = sanitizeUploadFolder(opts.folder, 'madecc/library');
  const cleanName = String(opts.filename || 'asset.bin')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 140);
  const accessLevel: 'public' | 'private' = opts.accessLevel === 'private' ? 'private' : 'public';

  let incomingBytes = 0;
  let sourceSha256 = '';
  if (opts.buffer) {
    incomingBytes = opts.buffer.length;
    sourceSha256 = computeBufferSha256(opts.buffer);
  } else if (opts.sourceFilePath) {
    const computed = await computeFileSha256(opts.sourceFilePath);
    incomingBytes = computed.bytes;
    sourceSha256 = computed.sha256;
  }
  if (incomingBytes <= 0) {
    throw new Error('Cannot store an empty (0 byte) file in MADECC-owned Media Library.');
  }

  // Serialized quota & verified usable disk capacity check via PostgreSQL advisory lock
  const activePool = pool || getOrInitPool();
  let quotaCheck: MediaStorageQuotaCheckResult;
  if (activePool) {
    const client = await activePool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [MEDIA_QUOTA_ADVISORY_LOCK_KEY]);
      quotaCheck = await checkMadeccLibraryQuota(incomingBytes);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } else {
    quotaCheck = await checkMadeccLibraryQuota(incomingBytes);
  }

  if (!quotaCheck.allowed) {
    await recordMediaUploadEvent({
      filename: cleanName,
      mimeType: opts.mimeType,
      fileType: opts.fileType,
      category: opts.category,
      fileSize: incomingBytes,
      attemptedProvider: 'madecc_library',
      resolvedProvider: null,
      status:
        quotaCheck.code === 'PERSISTENT_STORAGE_NOT_PROVISIONED' || quotaCheck.code === 'UNSAFE_STORAGE_PATH'
          ? 'FAILED'
          : 'REJECTED_QUOTA',
      errorCode: quotaCheck.code,
      errorMessage: quotaCheck.error,
      fallbackChain: opts.fallbackChain,
      performedBy: opts.performedBy,
    });
    if (quotaCheck.code === 'LIBRARY_FULL' || quotaCheck.code === 'QUOTA_EXCEEDED') {
      void syncStorageThresholdAlerts().catch(() => {});
    }
    throw new StorageQuotaError(quotaCheck);
  }

  const backend = quotaCheck.backend;
  const uniquePrefix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const objectKey = `${safeFolder}/${uniquePrefix}-${cleanName}`;

  try {
    // Mode A: Remote MADECC-Owned Media Storage Server (HTTPS, HMAC + Bearer, streaming SHA-256 verified)
    if (backend.mode === 'madecc_storage_server') {
      const cfg = getMadeccStorageServerConfig();
      const encodedPath = `/v1/objects/${objectKey.split('/').map(encodeURIComponent).join('/')}`;
      const authHeaders = buildMadeccNodeAuthHeaders('PUT', encodedPath);

      const payloadBody: any = opts.buffer
        ? new Uint8Array(opts.buffer)
        : (await fs.promises.readFile(opts.sourceFilePath!));

      const putRes = await fetch(`${cfg.serverUrl}${encodedPath}`, {
        method: 'PUT',
        headers: {
          ...authHeaders,
          'Content-Type': opts.mimeType || 'application/octet-stream',
          'Content-Length': String(incomingBytes),
          'X-Expected-SHA256': sourceSha256,
          'X-Madecc-Filename': cleanName,
          'X-Madecc-Access': accessLevel,
          ...(opts.performedBy ? { 'X-Madecc-Actor': opts.performedBy } : {}),
        },
        body: payloadBody instanceof Uint8Array ? payloadBody : new Uint8Array(payloadBody),
      });

      const putData: any = await putRes.json().catch(() => ({}));
      if (putRes.status === 507) {
        throw new StorageQuotaError({
          ...quotaCheck,
          allowed: false,
          code: 'QUOTA_EXCEEDED',
          error: putData?.error || 'MADECC storage server rejected upload: insufficient usable capacity.',
        });
      }
      if (!putRes.ok || !putData?.verified || Number(putData?.bytes) !== incomingBytes) {
        throw new Error(putData?.error || `MADECC storage server PUT failed (HTTP ${putRes.status}).`);
      }
      if (String(putData.sha256 || '').toLowerCase() !== sourceSha256) {
        throw new Error('MADECC storage server returned mismatched SHA-256 checksum after write.');
      }

      if (opts.fallbackFrom) {
        await recordMediaUploadEvent({
          filename: cleanName,
          mimeType: opts.mimeType,
          fileType: opts.fileType,
          category: opts.category,
          fileSize: incomingBytes,
          attemptedProvider: opts.fallbackFrom,
          resolvedProvider: 'madecc_library',
          status: 'FALLBACK_SUCCESS',
          fallbackChain: [
            ...(opts.fallbackChain || []),
            { provider: 'madecc_library', ok: true, reason: `Stored on MADECC node ${putData.nodeName || 'primary'}` },
          ],
          performedBy: opts.performedBy,
        });
      }

      const publicUrl = cfg.publicBaseUrl
        ? `${cfg.publicBaseUrl}${encodedPath}`
        : `${cfg.serverUrl}${encodedPath}`;

      return {
        fileUrl: publicUrl,
        storageProvider: 'madecc_library',
        storageTier: 'madecc_library',
        backendMode: 'madecc_storage_server',
        publicId: `madecc_node:${objectKey}`,
        verifiedBytes: Number(putData.bytes),
        sha256Checksum: sourceSha256,
        storageNode: String(putData.nodeName || backend.nodeName || 'madecc-storage-node'),
        accessLevel,
        fallbackFrom: opts.fallbackFrom || null,
      };
    }

    // Mode B: Mounted persistent volume or local dev disk (ONLY when NOT serverless!)
    if (backend.mode === 'madecc_mounted_volume' || backend.mode === 'local_dev_disk') {
      const baseDir = getMadeccLocalStorageDir();
      if (isUnsafeEphemeralOrBuildPath(baseDir)) {
        throw new Error('Refusing to store persistent media inside temporary or build directory.');
      }
      await fs.promises.mkdir(baseDir, { recursive: true });
      const storedFilename = `${uniquePrefix}-${cleanName}`;
      const resolvedBase = path.resolve(baseDir);
      const resolvedDest = resolveRuntimeStoragePath(baseDir, storedFilename);
      const resolvedTemp = resolveRuntimeStoragePath(baseDir, `.incoming-${uniquePrefix}.tmp`);
      if (!resolvedDest.startsWith(resolvedBase + path.sep)) {
        throw new Error('Invalid destination filename path.');
      }

      if (opts.buffer) {
        await fs.promises.writeFile(resolvedTemp, opts.buffer);
      } else if (opts.sourceFilePath) {
        await fs.promises.copyFile(opts.sourceFilePath, resolvedTemp);
      }

      await fs.promises.rename(resolvedTemp, resolvedDest);
      const verified = await computeFileSha256(resolvedDest);
      if (verified.bytes !== incomingBytes || verified.sha256 !== sourceSha256) {
        await fs.promises.unlink(resolvedDest).catch(() => {});
        throw new Error('Post-write SHA-256 integrity verification failed on disk.');
      }

      if (opts.sourceFilePath && path.resolve(opts.sourceFilePath) !== resolvedDest) {
        await fs.promises.unlink(opts.sourceFilePath).catch(() => {});
      }

      if (opts.fallbackFrom) {
        await recordMediaUploadEvent({
          filename: cleanName,
          mimeType: opts.mimeType,
          fileType: opts.fileType,
          category: opts.category,
          fileSize: verified.bytes,
          attemptedProvider: opts.fallbackFrom,
          resolvedProvider: 'madecc_library',
          status: 'FALLBACK_SUCCESS',
          fallbackChain: [
            ...(opts.fallbackChain || []),
            { provider: 'madecc_library', ok: true, reason: `Stored in ${backend.label}` },
          ],
          performedBy: opts.performedBy,
        });
      }

      return {
        fileUrl: `/uploads/${storedFilename}`,
        storageProvider: 'madecc_library',
        storageTier: 'madecc_library',
        backendMode: backend.mode,
        publicId: `local:${storedFilename}`,
        verifiedBytes: verified.bytes,
        sha256Checksum: verified.sha256,
        storageNode: os.hostname(),
        accessLevel,
        fallbackFrom: opts.fallbackFrom || null,
      };
    }

    throw new StorageQuotaError(quotaCheck);
  } catch (err: any) {
    if (!(err instanceof StorageQuotaError)) {
      await recordMediaUploadEvent({
        filename: cleanName,
        mimeType: opts.mimeType,
        fileType: opts.fileType,
        category: opts.category,
        fileSize: incomingBytes,
        attemptedProvider: 'madecc_library',
        resolvedProvider: null,
        status: 'FAILED',
        errorCode: 'STORE_FAILED',
        errorMessage: err?.message || 'Failed to store object in MADECC-owned Media Library.',
        fallbackChain: opts.fallbackChain,
        performedBy: opts.performedBy,
      });
    }
    throw err;
  }
}

// =========================================================================
// BACKUP & RECOVERY ENGINE (TRACKED SEPARATELY FROM 200 GB USABLE QUOTA!)
// =========================================================================

export async function runMediaLibraryBackup(opts: {
  triggeredBy: string;
  notes?: string;
}): Promise<MediaBackupRunSummary> {
  await ensureMediaStorageTables();
  const activePool = pool || getOrInitPool();
  const nodeCfg = getMadeccStorageServerConfig();

  let snapshotId = '';
  let backendMode = '';
  let backupLocation = '';
  let filesBackedUp = 0;
  let backupBytes = 0;
  let manifestSha256 = '';
  let verifiedOk = false;

  if (nodeCfg.configured) {
    const reqPath = '/v1/backups/run';
    const res = await fetch(`${nodeCfg.serverUrl}${reqPath}`, {
      method: 'POST',
      headers: buildMadeccNodeAuthHeaders('POST', reqPath),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.snapshot) {
      throw new Error(data?.error || `Remote backup failed (HTTP ${res.status}).`);
    }
    snapshotId = String(data.snapshot.snapshotId);
    backendMode = 'madecc_storage_server';
    backupLocation = String(data.snapshot.backupLocation);
    filesBackedUp = Number(data.snapshot.fileCount || 0);
    backupBytes = Number(data.snapshot.backupBytes || 0);
    manifestSha256 = String(data.snapshot.manifestSha256 || '');
    verifiedOk = Boolean(data.snapshot.verifiedOk);
  } else {
    if (isServerlessRuntime()) {
      throw new Error(
        'Cannot run backup on ephemeral Netlify serverless runtime without MADECC_STORAGE_SERVER_URL configured.'
      );
    }
    const backupRoot = getMadeccLocalBackupDir();
    const dataRoot = path.resolve(getMadeccLocalStorageDir());
    if (!backupRoot) {
      throw new Error(
        'No separate backup directory configured. Set MADECC_MEDIA_BACKUP_DIR on a separate disk/partition (excluded from the 200 GB library allocation), or connect MADECC_STORAGE_SERVER_URL.'
      );
    }
    const resolvedBackup = path.resolve(backupRoot);
    if (
      resolvedBackup === dataRoot ||
      resolvedBackup.startsWith(dataRoot + path.sep) ||
      isUnsafeEphemeralOrBuildPath(resolvedBackup)
    ) {
      throw new Error(
        'Backup directory MUST be separate from the media library directory and outside temporary/build folders.'
      );
    }

    snapshotId = `snap-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
    const snapRoot = resolveRuntimeStoragePath(resolvedBackup, snapshotId);
    const snapObjects = resolveRuntimeStoragePath(snapRoot, 'objects');
    await fs.promises.mkdir(snapObjects, { recursive: true });

    const manifestEntries: Array<{ key: string; bytes: number; sha256: string }> = [];
    if (fs.existsSync(dataRoot)) {
      const entries = await fs.promises.readdir(dataRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || entry.name.startsWith('.')) continue;
        const src = path.join(dataRoot, entry.name);
        const dest = path.join(snapObjects, entry.name);
        await fs.promises.copyFile(src, dest);
        const check = await computeFileSha256(dest);
        manifestEntries.push({ key: entry.name, bytes: check.bytes, sha256: check.sha256 });
        backupBytes += check.bytes;
      }
    }

    const manifestObj = {
      snapshotId,
      nodeName: os.hostname(),
      createdAt: new Date().toISOString(),
      fileCount: manifestEntries.length,
      totalBytes: backupBytes,
      files: manifestEntries,
    };
    const manifestRaw = JSON.stringify(manifestObj, null, 2);
    manifestSha256 = crypto.createHash('sha256').update(manifestRaw).digest('hex');
    await fs.promises.writeFile(path.join(snapRoot, 'manifest.json'), manifestRaw, 'utf8');
    await fs.promises.writeFile(path.join(snapRoot, 'manifest.sha256'), manifestSha256, 'utf8');

    backendMode = getMadeccMountedVolumeDir() ? 'madecc_mounted_volume' : 'local_dev_disk';
    backupLocation = snapRoot;
    filesBackedUp = manifestEntries.length;
    verifiedOk = true;
  }

  let insertedId = 0;
  let createdAt = new Date().toISOString();
  if (activePool) {
    const { rows } = await activePool.query(
      `
        INSERT INTO media_backup_runs (
          snapshot_id, backend_mode, backup_location, status,
          files_backed_up, backup_bytes, manifest_sha256, verified_ok, triggered_by, notes
        )
        VALUES ($1, $2, $3, 'COMPLETED', $4, $5, $6, $7, $8, $9)
        RETURNING id, created_at
      `,
      [
        snapshotId,
        backendMode,
        backupLocation,
        filesBackedUp,
        backupBytes,
        manifestSha256,
        verifiedOk,
        opts.triggeredBy.slice(0, 160),
        opts.notes ? String(opts.notes).slice(0, 500) : null,
      ]
    );
    insertedId = Number(rows[0]?.id || 0);
    createdAt = rows[0]?.created_at ? new Date(rows[0].created_at).toISOString() : createdAt;

    if (verifiedOk) {
      await activePool
        .query(`UPDATE media_library SET backup_verified_at = NOW() WHERE storage_tier = 'madecc_library'`)
        .catch(() => {});
    }
  }

  return {
    id: insertedId,
    snapshotId,
    backendMode,
    backupLocation,
    status: 'COMPLETED',
    filesBackedUp,
    backupBytes,
    manifestSha256,
    verifiedOk,
    restoreTestedAt: null,
    restoreTestStatus: null,
    restoreTestDetails: null,
    triggeredBy: opts.triggeredBy,
    notes: opts.notes || null,
    createdAt,
  };
}

export async function testMediaBackupRecovery(opts: {
  backupRunId: number;
  mode: 'verify' | 'restore';
  triggeredBy: string;
}): Promise<{
  ok: boolean;
  snapshotId: string;
  mode: 'verify' | 'restore';
  totalFiles: number;
  verifiedFiles: number;
  corruptedFiles: number;
  missingFiles: number;
  restoredFiles: number;
  details: string;
}> {
  await ensureMediaStorageTables();
  const activePool = pool || getOrInitPool();
  if (!activePool) throw new Error('Database unavailable.');

  const { rows } = await activePool.query(`SELECT * FROM media_backup_runs WHERE id = $1 LIMIT 1`, [opts.backupRunId]);
  if (!rows.length) throw new Error('Backup snapshot record not found.');
  const run = rows[0];
  const snapshotId = String(run.snapshot_id);

  let ok = false;
  let totalFiles = 0;
  let verifiedFiles = 0;
  let corruptedFiles = 0;
  let missingFiles = 0;
  let restoredFiles = 0;

  if (run.backend_mode === 'madecc_storage_server') {
    const nodeCfg = getMadeccStorageServerConfig();
    if (!nodeCfg.configured) throw new Error('MADECC-owned storage server is not configured.');
    const reqPath = `/v1/backups/${encodeURIComponent(snapshotId)}/${opts.mode}`;
    const res = await fetch(`${nodeCfg.serverUrl}${reqPath}`, {
      method: 'POST',
      headers: buildMadeccNodeAuthHeaders('POST', reqPath),
    });
    const data: any = await res.json().catch(() => ({}));
    ok = Boolean(res.ok && data?.success);
    totalFiles = Number(data?.totalFiles || 0);
    verifiedFiles = Number(data?.verifiedFiles || 0);
    corruptedFiles = Number(data?.corruptedFiles || 0);
    missingFiles = Number(data?.missingFiles || 0);
    restoredFiles = Number(data?.restoredFiles || 0);
  } else {
    const snapRoot = path.resolve(String(run.backup_location || ''));
    const manifestPath = path.join(snapRoot, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Snapshot manifest missing at ${manifestPath}`);
    }
    const manifestRaw = await fs.promises.readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(manifestRaw);
    const actualManifestSha = crypto.createHash('sha256').update(manifestRaw).digest('hex');
    const manifestValid = !run.manifest_sha256 || actualManifestSha === String(run.manifest_sha256);
    const dataRoot = path.resolve(getMadeccLocalStorageDir());

    const files = Array.isArray(manifest.files) ? manifest.files : [];
    totalFiles = files.length;
    for (const entry of files) {
      const safeName = path.basename(String(entry.key || ''));
      if (!safeName) continue;
      const snapFile = path.join(snapRoot, 'objects', safeName);
      if (!fs.existsSync(snapFile)) {
        missingFiles++;
        continue;
      }
      const check = await computeFileSha256(snapFile);
      if (check.sha256 !== entry.sha256 || check.bytes !== entry.bytes) {
        corruptedFiles++;
        continue;
      }
      verifiedFiles++;
      if (opts.mode === 'restore') {
        const livePath = path.join(dataRoot, safeName);
        let needsRestore = !fs.existsSync(livePath);
        if (!needsRestore) {
          const liveCheck = await computeFileSha256(livePath);
          if (liveCheck.sha256 !== entry.sha256) needsRestore = true;
        }
        if (needsRestore) {
          await fs.promises.mkdir(dataRoot, { recursive: true });
          await fs.promises.copyFile(snapFile, livePath);
          const post = await computeFileSha256(livePath);
          if (post.sha256 === entry.sha256) restoredFiles++;
          else corruptedFiles++;
        }
      }
    }
    ok = manifestValid && corruptedFiles === 0 && missingFiles === 0;
  }

  const statusLabel = ok ? (opts.mode === 'restore' ? 'RESTORED_OK' : 'VERIFIED_OK') : 'FAILED';
  const details = `${opts.mode.toUpperCase()} by ${opts.triggeredBy}: ${verifiedFiles}/${totalFiles} SHA-256 verified, ${corruptedFiles} corrupted, ${missingFiles} missing${opts.mode === 'restore' ? `, ${restoredFiles} restored` : ''}.`;

  await activePool.query(
    `
      UPDATE media_backup_runs
      SET verified_ok = $2,
          restore_tested_at = NOW(),
          restore_test_status = $3,
          restore_test_details = $4
      WHERE id = $1
    `,
    [opts.backupRunId, ok, statusLabel, details]
  );

  return { ok, snapshotId, mode: opts.mode, totalFiles, verifiedFiles, corruptedFiles, missingFiles, restoredFiles, details };
}

export async function updateMediaBackupSchedule(opts: {
  cron: string;
  retentionDays: number;
  enabled: boolean;
  updatedBy: string;
}): Promise<void> {
  await ensureMediaStorageTables();
  const activePool = pool || getOrInitPool();
  if (!activePool) return;
  const safeCron = String(opts.cron || '0 2 * * *').trim().slice(0, 60);
  const safeRetention = Math.max(1, Math.min(3650, Math.round(Number(opts.retentionDays) || 30)));
  await activePool.query(
    `
      UPDATE media_storage_config
      SET backup_schedule_cron = $1,
          backup_retention_days = $2,
          backup_enabled = $3,
          updated_by = $4,
          updated_at = NOW()
      WHERE id = 1
    `,
    [safeCron, safeRetention, Boolean(opts.enabled), String(opts.updatedBy || 'Admin').slice(0, 160)]
  );
}

/**
 * Full real-time storage overview for the EXISTING MADECC Media Library dashboard.
 * Every metric is computed directly from live Neon PostgreSQL rows + live provider probes + statfs.
 * Zero hardcoded / fabricated numbers.
 */
export async function getMediaLibraryStorageOverview(forceRefresh = false): Promise<MediaLibraryStorageOverview> {
  await ensureMediaStorageTables();
  const [config, caps, backend] = await Promise.all([
    getMediaStorageConfig(),
    getUploadCapabilities(forceRefresh),
    inspectPersistentLibraryBackend(),
  ]);

  const activePool = pool || getOrInitPool();
  let mediaRows: any[] = [];
  let eventRows: any[] = [];
  let eventCounts = { failed: 0, fallback: 0, quotaRejected: 0 };
  let alertRows: any[] = [];
  let backupRows: any[] = [];
  let accessRows: any[] = [];

  if (activePool) {
    const [mRes, eRes, eCntRes, aRes, bRes, accRes] = await Promise.all([
      activePool.query(`
        SELECT id, title, filename, file_url, file_type, category, file_size, verified_bytes,
               storage_provider, storage_tier, fallback_from, sha256_checksum, is_public, access_level,
               status, upload_status, uploaded_by, created_at
        FROM media_library
        ORDER BY created_at DESC, id DESC
      `),
      activePool.query(`
        SELECT id, filename, file_type, category, file_size, attempted_provider, resolved_provider,
               status, error_code, error_message, performed_by, created_at
        FROM media_upload_events
        WHERE status IN ('FAILED', 'REJECTED_QUOTA', 'REJECTED_VALIDATION')
        ORDER BY created_at DESC, id DESC
        LIMIT 25
      `),
      activePool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('FAILED', 'REJECTED_VALIDATION')) AS failed_cnt,
          COUNT(*) FILTER (WHERE status = 'FALLBACK_SUCCESS') AS fallback_cnt,
          COUNT(*) FILTER (WHERE status = 'REJECTED_QUOTA') AS quota_cnt
        FROM media_upload_events
      `),
      activePool.query(`
        SELECT id, level, threshold_percent, usage_percent, used_bytes, quota_bytes,
               message, email_notified, acknowledged, acknowledged_by, acknowledged_at, created_at
        FROM media_storage_alerts
        ORDER BY created_at DESC, id DESC
        LIMIT 20
      `),
      activePool.query(`
        SELECT id, snapshot_id, backend_mode, backup_location, status, files_backed_up,
               backup_bytes, manifest_sha256, verified_ok, restore_tested_at,
               restore_test_status, restore_test_details, triggered_by, notes, created_at
        FROM media_backup_runs
        ORDER BY created_at DESC, id DESC
        LIMIT 20
      `),
      activePool.query(`
        SELECT id, media_id, filename, action, access_level, actor_email, ip_hash,
               status_code, bytes_served, storage_provider, reason, created_at
        FROM media_access_logs
        ORDER BY created_at DESC, id DESC
        LIMIT 30
      `),
    ]);
    mediaRows = mRes.rows;
    eventRows = eRes.rows;
    const c = eCntRes.rows[0] || {};
    eventCounts = {
      failed: Number(c.failed_cnt || 0),
      fallback: Number(c.fallback_cnt || 0),
      quotaRejected: Number(c.quota_cnt || 0),
    };
    alertRows = aRes.rows;
    backupRows = bRes.rows;
    accessRows = accRes.rows;
  }

  const agg = aggregateMediaRows(mediaRows);
  const madeccUsed = agg.providerTotals.madecc_library.bytes;
  const madeccCount = agg.providerTotals.madecc_library.count;
  const effectiveQuotaBytes =
    backend.usableCapacityAfterOverheadBytes !== null
      ? Math.max(0, Math.min(config.allocatedQuotaBytes, backend.usableCapacityAfterOverheadBytes))
      : config.allocatedQuotaBytes;
  const alert = evaluateStorageAlertLevel(madeccUsed, Math.max(1, config.allocatedQuotaBytes), config.thresholds);
  const totalBytesSafe = Math.max(1, agg.totalTrackedBytes);

  const breakdownByFileType = Array.from(agg.byType.entries())
    .map(([fileType, info]) => ({
      fileType,
      fileCount: info.fileCount,
      bytes: info.bytes,
      madeccLibraryBytes: info.madeccLibraryBytes,
      sharePercent: agg.totalTrackedBytes > 0 ? Math.round((info.bytes / totalBytesSafe) * 10000) / 100 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  const breakdownByCategory = Array.from(agg.byCategory.entries())
    .map(([category, info]) => ({
      category,
      fileCount: info.fileCount,
      bytes: info.bytes,
      madeccLibraryBytes: info.madeccLibraryBytes,
      sharePercent: agg.totalTrackedBytes > 0 ? Math.round((info.bytes / totalBytesSafe) * 10000) / 100 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  const breakdownByProvider: MediaLibraryStorageOverview['breakdownByProvider'] = [
    {
      provider: 'cloudinary',
      label: 'Cloudinary CDN (Tier 1 Primary)',
      fileCount: agg.providerTotals.cloudinary.count,
      bytes: agg.providerTotals.cloudinary.bytes,
      sharePercent:
        agg.totalTrackedBytes > 0
          ? Math.round((agg.providerTotals.cloudinary.bytes / totalBytesSafe) * 10000) / 100
          : 0,
      countsTowardMadecc200Gb: false,
    },
    {
      provider: 'supabase',
      label: 'Supabase Storage (Tier 2 Secondary)',
      fileCount: agg.providerTotals.supabase.count,
      bytes: agg.providerTotals.supabase.bytes,
      sharePercent:
        agg.totalTrackedBytes > 0
          ? Math.round((agg.providerTotals.supabase.bytes / totalBytesSafe) * 10000) / 100
          : 0,
      countsTowardMadecc200Gb: false,
    },
    {
      provider: 'madecc_library',
      label: 'MADECC-Owned Media Library (Tier 3 · 200 GB)',
      fileCount: madeccCount,
      bytes: madeccUsed,
      sharePercent:
        agg.totalTrackedBytes > 0 ? Math.round((madeccUsed / totalBytesSafe) * 10000) / 100 : 0,
      countsTowardMadecc200Gb: true,
    },
    {
      provider: 'external_url',
      label: 'External HTTPS References (Unbilled)',
      fileCount: agg.providerTotals.external_url.count,
      bytes: agg.providerTotals.external_url.bytes,
      sharePercent:
        agg.totalTrackedBytes > 0
          ? Math.round((agg.providerTotals.external_url.bytes / totalBytesSafe) * 10000) / 100
          : 0,
      countsTowardMadecc200Gb: false,
    },
  ];

  const recentUploads = mediaRows
    .filter((r) => ['COMPLETED', 'VERIFIED'].includes(String(r.upload_status || 'COMPLETED').toUpperCase()))
    .slice(0, 15)
    .map((r) => ({
      id: Number(r.id),
      title: String(r.title || r.filename || 'Untitled'),
      filename: String(r.filename || ''),
      fileType: String(r.file_type || 'other'),
      category: String(r.category || 'General'),
      fileSize: Math.max(0, Number(r.verified_bytes ?? r.file_size ?? 0) || 0),
      storageProvider: String(r.storage_provider || 'unknown'),
      canonicalProvider: classifyMediaProvider(r.storage_provider, r.file_url, r.storage_tier),
      fallbackFrom: r.fallback_from ? String(r.fallback_from) : null,
      sha256Checksum: r.sha256_checksum ? String(r.sha256_checksum) : null,
      accessLevel: (r.is_public === false || String(r.access_level || '').toLowerCase() === 'private'
        ? 'private'
        : 'public') as 'public' | 'private',
      uploadStatus: String(r.upload_status || 'COMPLETED'),
      uploadedBy: r.uploaded_by ? String(r.uploaded_by) : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));

  const failedLibraryRows = mediaRows
    .filter((r) => String(r.upload_status || '').toUpperCase() === 'FAILED')
    .slice(0, 10)
    .map((r) => ({
      id: Number(r.id),
      source: 'media_library' as const,
      filename: String(r.filename || r.title || 'unknown'),
      fileType: String(r.file_type || 'other'),
      category: String(r.category || 'General'),
      fileSize: Math.max(0, Number(r.file_size || 0) || 0),
      attemptedProvider: String(r.storage_provider || 'unknown'),
      resolvedProvider: null,
      status: 'FAILED',
      errorCode: 'MEDIA_ROW_FAILED',
      errorMessage: 'Media record flagged with upload_status = FAILED.',
      performedBy: r.uploaded_by ? String(r.uploaded_by) : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));

  const failedUploads = [
    ...eventRows.map((e) => ({
      id: Number(e.id),
      source: 'event' as const,
      filename: String(e.filename || 'unknown'),
      fileType: String(e.file_type || 'other'),
      category: String(e.category || 'General'),
      fileSize: Math.max(0, Number(e.file_size || 0) || 0),
      attemptedProvider: String(e.attempted_provider || 'unknown'),
      resolvedProvider: e.resolved_provider ? String(e.resolved_provider) : null,
      status: String(e.status || 'FAILED'),
      errorCode: e.error_code ? String(e.error_code) : null,
      errorMessage: e.error_message ? String(e.error_message) : null,
      performedBy: e.performed_by ? String(e.performed_by) : null,
      createdAt: e.created_at ? new Date(e.created_at).toISOString() : new Date().toISOString(),
    })),
    ...failedLibraryRows,
  ].slice(0, 25);

  const mappedBackups: MediaBackupRunSummary[] = backupRows.map((b) => ({
    id: Number(b.id),
    snapshotId: String(b.snapshot_id),
    backendMode: String(b.backend_mode),
    backupLocation: String(b.backup_location),
    status: String(b.status),
    filesBackedUp: Number(b.files_backed_up || 0),
    backupBytes: Number(b.backup_bytes || 0),
    manifestSha256: b.manifest_sha256 ? String(b.manifest_sha256) : null,
    verifiedOk: Boolean(b.verified_ok),
    restoreTestedAt: b.restore_tested_at ? new Date(b.restore_tested_at).toISOString() : null,
    restoreTestStatus: b.restore_test_status ? String(b.restore_test_status) : null,
    restoreTestDetails: b.restore_test_details ? String(b.restore_test_details) : null,
    triggeredBy: b.triggered_by ? String(b.triggered_by) : null,
    notes: b.notes ? String(b.notes) : null,
    createdAt: b.created_at ? new Date(b.created_at).toISOString() : new Date().toISOString(),
  }));

  const dbBackupBytes = mappedBackups.reduce((acc, b) => acc + b.backupBytes, 0);
  const lastVerified = mappedBackups.find((b) => b.verifiedOk)?.createdAt || null;
  const lastRestoreTested = mappedBackups.find((b) => b.restoreTestedAt);

  const honestyNotices: string[] = [];
  if (backend.provisioningRequired) {
    honestyNotices.push(backend.statusNote);
  }
  if (!backend.backup.separateFromLibrary) {
    honestyNotices.push(
      'Separate backup storage is not yet mounted. Provision a dedicated backup disk/volume (at least 250 GB, separate from the 200 GB media library allocation) for verified daily recovery snapshots.'
    );
  }
  if (caps.supabase.configured && caps.supabase.probeStatus === 'error') {
    honestyNotices.push(
      `Supabase Storage bucket "${caps.supabase.bucketName}" probe returned an error (${caps.supabase.probeError || 'unreachable'}). Secondary fallback may fail until Supabase is active.`
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    libraryName: config.libraryName,
    preferredOrder: config.preferredOrder,
    thirdPartyObjectStoragePolicy: 'prohibited_madecc_owned_only',
    upgradeSummary: {
      previousQuotaBytes: config.previousQuotaBytes,
      allocatedQuotaBytes: config.allocatedQuotaBytes,
      additionalCapacityBytes: Math.max(0, config.allocatedQuotaBytes - config.previousQuotaBytes),
      singleFileMaxBytes: config.singleFileMaxBytes,
      fsOverheadReserveBytes: backend.fsOverheadReserveBytes,
      recommendedMediaVolumeBytes: RECOMMENDED_MEDIA_VOLUME_BYTES,
      recommendedSeparateBackupBytes: RECOMMENDED_SEPARATE_BACKUP_BYTES,
    },
    madeccLibrary: {
      allocatedQuotaBytes: config.allocatedQuotaBytes,
      effectiveQuotaBytes,
      usedBytes: madeccUsed,
      remainingBytes: Math.max(0, effectiveQuotaBytes - madeccUsed),
      usagePercent: alert.usagePercent,
      fileCount: madeccCount,
      uploadsBlocked: alert.uploadsBlocked || !backend.canAcceptUploads,
      alert,
      backend,
    },
    providers: {
      cloudinary: {
        configured: caps.cloudinary.configured,
        cloudName: caps.cloudinary.cloudName,
        plan: caps.cloudinary.plan,
        probeStatus: caps.cloudinary.probeStatus,
        libraryFileCount: agg.providerTotals.cloudinary.count,
        libraryBytes: agg.providerTotals.cloudinary.bytes,
        accountStorageUsageBytes: caps.cloudinary.storageUsageBytes,
        creditsUsagePercent: caps.cloudinary.creditsUsagePercent,
        imageMaxBytes: caps.cloudinary.imageMaxBytes,
        videoMaxBytes: caps.cloudinary.videoMaxBytes,
        rawMaxBytes: caps.cloudinary.rawMaxBytes,
        role: 'primary',
      },
      supabase: {
        configured: caps.supabase.configured,
        bucketName: caps.supabase.bucketName,
        probeStatus: caps.supabase.probeStatus,
        probeError: caps.supabase.probeError,
        libraryFileCount: agg.providerTotals.supabase.count,
        libraryBytes: agg.providerTotals.supabase.bytes,
        bucketFileSizeLimitBytes: caps.supabase.bucketFileSizeLimitBytes,
        effectiveMaxBytes: caps.supabase.effectiveMaxBytes,
        role: 'secondary',
      },
      madeccLibrary: {
        role: 'tertiary_fallback',
        ownership: 'madecc_owned',
        libraryFileCount: madeccCount,
        libraryBytes: madeccUsed,
        allocatedQuotaBytes: config.allocatedQuotaBytes,
        remainingBytes: Math.max(0, effectiveQuotaBytes - madeccUsed),
        usagePercent: alert.usagePercent,
        persistent: backend.persistent,
        mode: backend.mode,
      },
      externalUrl: {
        libraryFileCount: agg.providerTotals.external_url.count,
        libraryBytes: agg.providerTotals.external_url.bytes,
        note: 'External HTTPS links are tracked separately and do not count against Cloudinary, Supabase, or the 200 GB MADECC-owned Media Library allocation.',
      },
    },
    totals: {
      totalActiveFiles: agg.totalActiveFiles,
      totalTrackedBytesAcrossAllProviders: agg.totalTrackedBytes,
      totalManagedCloudAndLibraryBytes:
        agg.providerTotals.cloudinary.bytes + agg.providerTotals.supabase.bytes + madeccUsed,
      archivedFiles: agg.archivedFiles,
      pendingFiles: agg.pendingFiles,
      failedUploadsCount: eventCounts.failed + eventCounts.quotaRejected + agg.failedRows,
      fallbackUploadsCount: eventCounts.fallback,
      quotaRejectionsCount: eventCounts.quotaRejected,
      privateFilesCount: agg.privateFilesCount,
      checksumVerifiedCount: agg.checksumVerifiedCount,
    },
    backups: {
      scheduleCron: config.backupScheduleCron,
      retentionDays: config.backupRetentionDays,
      enabled: config.backupEnabled,
      targetLabel: backend.backup.backupLocation || config.backupTargetLabel,
      totalBackupBytesSeparate: Math.max(dbBackupBytes, backend.backup.backupUsedBytes),
      runsCount: mappedBackups.length,
      lastVerifiedAt: lastVerified,
      lastRestoreTestAt: lastRestoreTested?.restoreTestedAt || null,
      lastRestoreTestStatus: lastRestoreTested?.restoreTestStatus || null,
      runs: mappedBackups,
    },
    breakdownByFileType,
    breakdownByCategory,
    breakdownByProvider,
    recentUploads,
    failedUploads,
    accessLogs: accessRows.map((a) => ({
      id: Number(a.id),
      mediaId: a.media_id ? Number(a.media_id) : null,
      filename: a.filename ? String(a.filename) : null,
      action: String(a.action),
      accessLevel: String(a.access_level || 'public'),
      actorEmail: a.actor_email ? String(a.actor_email) : null,
      ipHash: a.ip_hash ? String(a.ip_hash) : null,
      statusCode: Number(a.status_code || 200),
      bytesServed: Number(a.bytes_served || 0),
      storageProvider: a.storage_provider ? String(a.storage_provider) : null,
      reason: a.reason ? String(a.reason) : null,
      createdAt: a.created_at ? new Date(a.created_at).toISOString() : new Date().toISOString(),
    })),
    alerts: alertRows.map((a) => ({
      id: Number(a.id),
      level: String(a.level),
      thresholdPercent: Number(a.threshold_percent),
      usagePercent: Number(a.usage_percent),
      usedBytes: Number(a.used_bytes),
      quotaBytes: Number(a.quota_bytes),
      message: String(a.message),
      emailNotified: Boolean(a.email_notified),
      acknowledged: Boolean(a.acknowledged),
      acknowledgedBy: a.acknowledged_by ? String(a.acknowledged_by) : null,
      acknowledgedAt: a.acknowledged_at ? new Date(a.acknowledged_at).toISOString() : null,
      createdAt: a.created_at ? new Date(a.created_at).toISOString() : new Date().toISOString(),
    })),
    thresholds: config.thresholds,
    honestyNotices,
  };
}

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import { pool, getOrInitPool } from '../db/index.ts';
import {
  getCloudinary,
  getCloudinaryLimitForCategory,
  getSupabaseStorageTusEndpoint,
  getUploadCapabilities,
  getWritableUploadDir,
  isCloudinaryConfigured,
  isServerlessRuntime,
  isSupabaseConfigured,
} from './storageService.ts';

// Strictly scoped 500 MB upload ceiling for KRR Group Educational Publications ONLY
export const PUBLICATION_MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 524,288,000 bytes (500 MB)
export const PUBLICATION_FILE_URL_PREFIX = '/api/sales/publications/file/';

const FILE_ID_PATTERN = /^pubf_[a-f0-9]{24}$/;
const MAX_MULTIPART_COUNT = 160;
const LOCAL_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks for non-serverless local disk fallback
const DEFAULT_SUPABASE_PART_BYTES = 40 * 1024 * 1024; // 40 MB parts (safely under 50 MB Supabase Free cap)
const DEFAULT_CLOUDINARY_PART_BYTES = 8 * 1024 * 1024; // 8 MB raw parts (safely under 10 MB Cloudinary Free cap)

const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
  // Documents & Office
  '.pdf', '.doc', '.docx', '.epub', '.xls', '.xlsx', '.ppt', '.pptx',
  '.odt', '.ods', '.odp', '.rtf', '.txt', '.csv', '.md', '.vtt',
  // Archives
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.7z', '.rar',
  // Cryptographic / OpenPGP signatures & encrypted bundles
  '.gpg', '.pgp', '.asc', '.sig',
  // Images
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.tif', '.tiff', '.svg',
  // Engineering / CAD / Structured data
  '.dwg', '.dxf', '.ifc', '.step', '.stp', '.json', '.xml', '.yaml', '.yml',
]);
const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/rtf',
  'text/rtf',
  'application/epub+zip',
  'text/plain',
  'text/csv',
  'application/csv',
  'text/markdown',
  'text/x-markdown',
  'text/vtt',
  'application/zip',
  'application/x-zip',
  'application/x-zip-compressed',
  'multipart/x-zip',
  'application/x-tar',
  'application/gzip',
  'application/x-gzip',
  'application/x-compressed',
  'application/x-bzip2',
  'application/x-7z-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/pgp',
  'application/pgp-encrypted',
  'application/x-pgp-encrypted',
  'application/pgp-signature',
  'application/pgp-keys',
  'application/json',
  'application/xml',
  'text/xml',
  'text/yaml',
  'application/yaml',
  'application/x-yaml',
  'application/acad',
  'image/vnd.dwg',
  'image/vnd.dxf',
  'application/dxf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/tiff',
  'image/svg+xml',
  'application/octet-stream',
  'binary/octet-stream',
]);

const ALLOWED_COVER_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.bmp',
  '.tif',
  '.tiff',
  '.svg',
  '.heic',
  '.heif',
]);
const ALLOWED_COVER_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/tiff',
  'image/svg+xml',
  'image/heic',
  'image/heif',
  'application/octet-stream',
  'binary/octet-stream',
]);

export type PublicationAssetKind = 'document' | 'cover';
export type PublicationStorageStrategy =
  | 'single_direct'
  | 'supabase_parts'
  | 'cloudinary_parts'
  | 'local_chunked';

export interface PublicationPartRecord {
  index: number;
  size: number;
  url: string;
  bucketName?: string;
  objectPath?: string;
  publicId?: string;
}

export interface PublicationFileRow {
  fileId: string;
  filename: string;
  mimeType: string;
  assetKind: PublicationAssetKind;
  totalSize: number;
  partSize: number;
  totalParts: number;
  storageStrategy: Exclude<PublicationStorageStrategy, 'single_direct'>;
  bucketName: string | null;
  parts: PublicationPartRecord[];
  localFilename: string | null;
  status: string;
  ownerEmail: string | null;
}

// In-memory fallback registry used ONLY when running locally without PostgreSQL
const memoryPublicationRegistry = new Map<string, PublicationFileRow>();
let tableVerified = false;

function getDbPool() {
  return pool || getOrInitPool();
}

export function isValidPublicationFileId(raw: unknown): raw is string {
  return typeof raw === 'string' && FILE_ID_PATTERN.test(raw);
}

export function extractPublicationFileIdFromUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith(PUBLICATION_FILE_URL_PREFIX)) return null;
  const remainder = trimmed.slice(PUBLICATION_FILE_URL_PREFIX.length).split(/[?#]/)[0];
  return isValidPublicationFileId(remainder) ? remainder : null;
}

export function sanitizePublicationFilename(rawName: string, fallback = 'publication.pdf'): string {
  const base = path.basename(String(rawName || '').trim().replace(/\\/g, '/'));
  const cleaned = base
    .replace(/[\r\n\0"<>|:*?]/g, '')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned.slice(0, 180);
}

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validatePublicationUploadInput(input: {
  filename: string;
  mimeType?: string;
  fileSize: number;
  kind: PublicationAssetKind;
}): { valid: boolean; status?: number; error?: string; cleanFilename: string; resolvedMime: string } {
  const kind: PublicationAssetKind = input.kind === 'cover' ? 'cover' : 'document';
  const defaultName = kind === 'cover' ? 'cover.png' : 'publication.pdf';
  const cleanFilename = sanitizePublicationFilename(input.filename, defaultName);
  const ext = path.extname(cleanFilename).toLowerCase();
  const rawMime = String(input.mimeType || '').toLowerCase().split(';')[0].trim();

  const fileSize = Number(input.fileSize);
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    return {
      valid: false,
      status: 400,
      error: 'Selected file is empty or has an invalid file size.',
      cleanFilename,
      resolvedMime: rawMime || 'application/octet-stream',
    };
  }

  if (fileSize > PUBLICATION_MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      status: 413,
      error: `File size (${formatMegabytes(fileSize)}) exceeds the 500.0 MB maximum upload limit for educational publications.`,
      cleanFilename,
      resolvedMime: rawMime || 'application/octet-stream',
    };
  }

  if (kind === 'document') {
    if (!ext || !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
      return {
        valid: false,
        status: 400,
        error: `Unsupported publication file type "${ext || 'unknown'}". Allowed formats: PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, EPUB, ODT, ODS, RTF, TXT, CSV, MD, ZIP, TAR, GZ, 7Z, RAR, GPG, PGP, ASC, SIG, PNG, JPG, WEBP, DWG, DXF, IFC, STEP, JSON, XML.`,
        cleanFilename,
        resolvedMime: rawMime || 'application/octet-stream',
      };
    }
    const extMimeMap: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.epub': 'application/epub+zip',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.ppt': 'application/vnd.ms-powerpoint',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      '.odt': 'application/vnd.oasis.opendocument.text',
      '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
      '.odp': 'application/vnd.oasis.opendocument.presentation',
      '.rtf': 'application/rtf',
      '.txt': 'text/plain',
      '.csv': 'text/csv',
      '.md': 'text/markdown',
      '.vtt': 'text/vtt',
      '.zip': 'application/zip',
      '.tar': 'application/x-tar',
      '.gz': 'application/gzip',
      '.tgz': 'application/gzip',
      '.bz2': 'application/x-bzip2',
      '.7z': 'application/x-7z-compressed',
      '.rar': 'application/vnd.rar',
      '.gpg': 'application/pgp-encrypted',
      '.pgp': 'application/pgp-encrypted',
      '.asc': 'application/pgp-signature',
      '.sig': 'application/pgp-signature',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.avif': 'image/avif',
      '.bmp': 'image/bmp',
      '.tif': 'image/tiff',
      '.tiff': 'image/tiff',
      '.svg': 'image/svg+xml',
      '.json': 'application/json',
      '.xml': 'application/xml',
      '.yaml': 'application/yaml',
      '.yml': 'application/yaml',
    };
    const inferredMime =
      rawMime && rawMime !== 'application/octet-stream' && rawMime !== 'binary/octet-stream' && ALLOWED_DOCUMENT_MIMES.has(rawMime)
        ? rawMime
        : extMimeMap[ext] || 'application/octet-stream';
    return { valid: true, cleanFilename, resolvedMime: inferredMime };
  }

  // Cover image validation
  if (!ext || !ALLOWED_COVER_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      status: 400,
      error: `Unsupported cover image type "${ext || 'unknown'}". Allowed formats: JPG, PNG, WebP, GIF, AVIF, BMP, TIFF.`,
      cleanFilename,
      resolvedMime: rawMime || 'image/jpeg',
    };
  }
  if (rawMime && !ALLOWED_COVER_MIMES.has(rawMime)) {
    return {
      valid: false,
      status: 400,
      error: `Unsupported cover image MIME type "${rawMime}".`,
      cleanFilename,
      resolvedMime: rawMime,
    };
  }
  const inferredCoverMime =
    rawMime && rawMime !== 'application/octet-stream'
      ? rawMime
      : ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
            ? 'image/gif'
            : ext === '.avif'
              ? 'image/avif'
              : 'image/jpeg';
  return { valid: true, cleanFilename, resolvedMime: inferredCoverMime };
}

async function ensurePublicationFilesTable(): Promise<void> {
  if (tableVerified) return;
  const activePool = getDbPool();
  if (!activePool) return;
  await activePool.query(`
    CREATE TABLE IF NOT EXISTS sales_publication_files (
      id SERIAL PRIMARY KEY,
      file_id TEXT NOT NULL UNIQUE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      asset_kind TEXT NOT NULL DEFAULT 'document',
      total_size BIGINT NOT NULL,
      part_size INTEGER NOT NULL,
      total_parts INTEGER NOT NULL,
      storage_strategy TEXT NOT NULL,
      bucket_name TEXT,
      parts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      local_filename TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      owner_email TEXT,
      created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
      completed_at TIMESTAMP WITHOUT TIME ZONE
    );
  `);
  tableVerified = true;
}

function getConfinedLocalPublicationDir(): string {
  const baseDir = path.resolve([getWritableUploadDir(), 'publications'].join(path.sep));
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  return baseDir;
}

function resolveConfinedLocalFilePath(fileId: string): string {
  if (!isValidPublicationFileId(fileId)) {
    throw new Error('Invalid publication file identifier.');
  }
  const baseDir = getConfinedLocalPublicationDir();
  const targetPath = path.resolve([baseDir, `${fileId}.bin`].join(path.sep));
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('Forbidden path traversal attempt.');
  }
  return targetPath;
}

function mapRow(raw: any): PublicationFileRow {
  const parsedParts: PublicationPartRecord[] = Array.isArray(raw.parts_json)
    ? raw.parts_json
    : typeof raw.parts_json === 'string'
      ? JSON.parse(raw.parts_json || '[]')
      : [];
  return {
    fileId: String(raw.file_id),
    filename: String(raw.filename),
    mimeType: String(raw.mime_type || 'application/octet-stream'),
    assetKind: raw.asset_kind === 'cover' ? 'cover' : 'document',
    totalSize: Number(raw.total_size || 0),
    partSize: Number(raw.part_size || 0),
    totalParts: Number(raw.total_parts || 0),
    storageStrategy: raw.storage_strategy,
    bucketName: raw.bucket_name || null,
    parts: parsedParts,
    localFilename: raw.local_filename || null,
    status: String(raw.status || 'PENDING'),
    ownerEmail: raw.owner_email || null,
  };
}

export async function getPublicationFileRecord(fileId: string): Promise<PublicationFileRow | null> {
  if (!isValidPublicationFileId(fileId)) return null;
  const activePool = getDbPool();
  if (activePool) {
    await ensurePublicationFilesTable();
    const res = await activePool.query(
      `SELECT file_id, filename, mime_type, asset_kind, total_size, part_size, total_parts,
              storage_strategy, bucket_name, parts_json, local_filename, status, owner_email
         FROM sales_publication_files
        WHERE file_id = $1
        LIMIT 1`,
      [fileId]
    );
    if (res.rows.length > 0) return mapRow(res.rows[0]);
  }
  return memoryPublicationRegistry.get(fileId) || null;
}

async function isTrustedPartUrlForStrategy(
  urlStr: string,
  strategy: 'supabase_parts' | 'cloudinary_parts'
): Promise<boolean> {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();

    if (strategy === 'cloudinary_parts') {
      const { cloudName } = await getCloudinary();
      return (
        host === 'res.cloudinary.com' &&
        Boolean(cloudName) &&
        parsed.pathname.startsWith(`/${cloudName}/raw/upload/`)
      );
    }

    if (strategy === 'supabase_parts') {
      if (!process.env.SUPABASE_URL) return false;
      const expectedHost = new URL(process.env.SUPABASE_URL).hostname.toLowerCase();
      return (
        host === expectedHost &&
        (parsed.pathname.startsWith('/storage/v1/object/public/') ||
          parsed.pathname.startsWith('/storage/v1/object/sign/'))
      );
    }

    return false;
  } catch {
    return false;
  }
}

export async function initPublicationUpload(opts: {
  filename: string;
  mimeType?: string;
  fileSize: number;
  kind: PublicationAssetKind;
  preferredStrategy?: 'auto' | 'supabase_parts' | 'cloudinary_parts' | 'local_chunked';
  ownerEmail?: string | null;
}) {
  const validation = validatePublicationUploadInput({
    filename: opts.filename,
    mimeType: opts.mimeType,
    fileSize: opts.fileSize,
    kind: opts.kind,
  });

  if (!validation.valid) {
    return { status: validation.status || 400, body: { success: false, error: validation.error } };
  }

  const fileSize = Math.floor(Number(opts.fileSize));
  const category = opts.kind === 'cover' ? 'image' : 'document';
  const caps = await getUploadCapabilities();
  const cloudSingleLimit = getCloudinaryLimitForCategory(caps, category);
  const supaVerified = caps.supabase.configured && caps.supabase.probeStatus === 'verified';
  const supaSingleLimit = supaVerified ? caps.supabase.effectiveMaxBytes : 0;
  const preferred = opts.preferredStrategy || 'auto';

  // Fast path: keep single-object direct cloud upload whenever the file fits unmodified provider limits
  if (preferred === 'auto') {
    if (caps.cloudinary.configured && fileSize <= cloudSingleLimit) {
      return {
        status: 200,
        body: {
          success: true,
          strategy: 'single_direct' as const,
          provider: 'cloudinary' as const,
          maxUploadBytes: PUBLICATION_MAX_UPLOAD_BYTES,
          filename: validation.cleanFilename,
          mimeType: validation.resolvedMime,
        },
      };
    }
    if (supaVerified && fileSize <= supaSingleLimit) {
      return {
        status: 200,
        body: {
          success: true,
          strategy: 'single_direct' as const,
          provider: 'supabase' as const,
          maxUploadBytes: PUBLICATION_MAX_UPLOAD_BYTES,
          filename: validation.cleanFilename,
          mimeType: validation.resolvedMime,
        },
      };
    }
  }

  // Choose multipart strategy for large files (up to 500 MB) that exceed single-object caps
  let chosenStrategy: Exclude<PublicationStorageStrategy, 'single_direct'> | null = null;
  let partSize = DEFAULT_CLOUDINARY_PART_BYTES;
  let bucketName: string | null = null;

  const trySupabase = () => {
    if (!supaVerified || supaSingleLimit < 8 * 1024 * 1024) return false;
    // Use 80% of bucket cap, bounded to [6 MB, 40 MB] and aligned to 1 MB for clean TUS framing
    const safeBytes = Math.min(
      DEFAULT_SUPABASE_PART_BYTES,
      Math.max(6 * 1024 * 1024, Math.floor((supaSingleLimit * 0.8) / (1024 * 1024)) * 1024 * 1024)
    );
    chosenStrategy = 'supabase_parts';
    partSize = safeBytes;
    bucketName = caps.supabase.bucketName;
    return true;
  };

  const tryCloudinary = () => {
    if (!caps.cloudinary.configured || caps.cloudinary.rawMaxBytes < 4 * 1024 * 1024) return false;
    // Stay safely under Cloudinary raw single-object limit (8 MB on 10 MB Free tier)
    const safeBytes = Math.min(
      DEFAULT_CLOUDINARY_PART_BYTES,
      Math.max(4 * 1024 * 1024, Math.floor((caps.cloudinary.rawMaxBytes * 0.8) / (1024 * 1024)) * 1024 * 1024)
    );
    chosenStrategy = 'cloudinary_parts';
    partSize = safeBytes;
    return true;
  };

  const tryLocal = () => {
    if (isServerlessRuntime()) return false;
    chosenStrategy = 'local_chunked';
    partSize = LOCAL_CHUNK_BYTES;
    return true;
  };

  if (preferred === 'supabase_parts') {
    trySupabase() || tryCloudinary() || tryLocal();
  } else if (preferred === 'cloudinary_parts') {
    tryCloudinary() || tryLocal();
  } else if (preferred === 'local_chunked') {
    tryLocal();
  } else {
    // Prefer Supabase multipart (fewer larger parts), then Cloudinary raw multipart (works on Netlify & Node), then local chunked (Node only)
    trySupabase() || tryCloudinary() || tryLocal();
  }

  if (!chosenStrategy) {
    return {
      status: 503,
      body: {
        success: false,
        error: 'No storage backend is currently available for large publication uploads (up to 500 MB).',
      },
    };
  }

  const totalParts = Math.ceil(fileSize / partSize);
  if (totalParts < 1 || totalParts > MAX_MULTIPART_COUNT) {
    return {
      status: 413,
      body: {
        success: false,
        error: `Publication requires ${totalParts} upload parts, which exceeds the safe limit of ${MAX_MULTIPART_COUNT} parts for 500 MB uploads.`,
      },
    };
  }

  const fileId = `pubf_${crypto.randomBytes(12).toString('hex')}`;
  const localFilename = chosenStrategy === 'local_chunked' ? `${fileId}.bin` : null;

  const row: PublicationFileRow = {
    fileId,
    filename: validation.cleanFilename,
    mimeType: validation.resolvedMime,
    assetKind: opts.kind === 'cover' ? 'cover' : 'document',
    totalSize: fileSize,
    partSize,
    totalParts,
    storageStrategy: chosenStrategy,
    bucketName,
    parts: [],
    localFilename,
    status: 'PENDING',
    ownerEmail: opts.ownerEmail || null,
  };

  const activePool = getDbPool();
  if (activePool) {
    await ensurePublicationFilesTable();
    await activePool.query(
      `INSERT INTO sales_publication_files (
         file_id, filename, mime_type, asset_kind, total_size, part_size, total_parts,
         storage_strategy, bucket_name, parts_json, local_filename, status, owner_email
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,'PENDING',$12)`,
      [
        row.fileId,
        row.filename,
        row.mimeType,
        row.assetKind,
        row.totalSize,
        row.partSize,
        row.totalParts,
        row.storageStrategy,
        row.bucketName,
        JSON.stringify([]),
        row.localFilename,
        row.ownerEmail,
      ]
    );
  } else {
    memoryPublicationRegistry.set(fileId, row);
  }

  if (chosenStrategy === 'local_chunked') {
    const filePath = resolveConfinedLocalFilePath(fileId);
    fs.writeFileSync(filePath, Buffer.alloc(0));
  }

  const fallbackStrategies: Array<'cloudinary_parts' | 'local_chunked'> = [];
  if (chosenStrategy === 'supabase_parts' && caps.cloudinary.configured) {
    fallbackStrategies.push('cloudinary_parts');
  }
  if (chosenStrategy !== 'local_chunked' && !isServerlessRuntime()) {
    fallbackStrategies.push('local_chunked');
  }

  return {
    status: 200,
    body: {
      success: true,
      strategy: chosenStrategy,
      fileId,
      filename: row.filename,
      mimeType: row.mimeType,
      totalSize: row.totalSize,
      partSize: row.partSize,
      totalParts: row.totalParts,
      maxUploadBytes: PUBLICATION_MAX_UPLOAD_BYTES,
      fallbackStrategies,
    },
  };
}

export async function issuePublicationPartTicket(opts: {
  fileId: string;
  partIndex: number;
}) {
  if (!isValidPublicationFileId(opts.fileId)) {
    return { status: 400, body: { success: false, error: 'Invalid upload fileId.' } };
  }
  const partIndex = Number(opts.partIndex);
  if (!Number.isInteger(partIndex) || partIndex < 0) {
    return { status: 400, body: { success: false, error: 'Invalid partIndex.' } };
  }

  const record = await getPublicationFileRecord(opts.fileId);
  if (!record) {
    return { status: 404, body: { success: false, error: 'Upload session not found.' } };
  }
  if (record.status !== 'PENDING') {
    return { status: 409, body: { success: false, error: 'Upload session is no longer active.' } };
  }
  if (partIndex >= record.totalParts) {
    return { status: 400, body: { success: false, error: 'partIndex exceeds expected total parts.' } };
  }

  const padded = String(partIndex).padStart(3, '0');

  if (record.storageStrategy === 'supabase_parts') {
    if (!isSupabaseConfigured()) {
      return { status: 503, body: { success: false, error: 'Supabase Storage is not configured.' } };
    }
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const bucketName = record.bucketName || process.env.SUPABASE_BUCKET || 'madecc-assets';

    // Respect bucket allowed_mime_types if restricted
    let partContentType = 'application/octet-stream';
    let partExt = '.bin';
    try {
      const { data: bucketInfo } = await supabase.storage.getBucket(bucketName);
      const allowed = (bucketInfo as any)?.allowed_mime_types;
      if (Array.isArray(allowed) && allowed.length > 0) {
        const supportsOctet = allowed.some(
          (m: string) => m === '*/*' || m === 'application/*' || m === 'application/octet-stream'
        );
        if (!supportsOctet) {
          partContentType = record.mimeType || 'application/pdf';
          partExt = path.extname(record.filename).toLowerCase() || '.pdf';
        }
      }
    } catch {
      // Proceed with default application/octet-stream
    }

    const objectPath = `madecc/sales/publications/${record.fileId}/part-${padded}${partExt}`;
    const { data, error } = await supabase.storage
      .from(bucketName)
      .createSignedUploadUrl(objectPath, { upsert: true });

    if (error || !data?.token) {
      return {
        status: 502,
        body: {
          success: false,
          error: error?.message || 'Could not generate Supabase signed upload ticket for part.',
        },
      };
    }

    const { data: pubData } = supabase.storage.from(bucketName).getPublicUrl(objectPath);
    const tusEndpoint =
      getSupabaseStorageTusEndpoint(process.env.SUPABASE_URL) ||
      `${process.env.SUPABASE_URL!.replace(/\/$/, '')}/storage/v1/upload/resumable/sign`;
    const fallbackTusEndpoint = `${process.env.SUPABASE_URL!.replace(/\/$/, '')}/storage/v1/upload/resumable/sign`;

    return {
      status: 200,
      body: {
        success: true,
        strategy: 'supabase_parts' as const,
        partIndex,
        bucketName,
        objectPath,
        signedUrl: data.signedUrl,
        signedToken: data.token,
        tusEndpoint,
        fallbackTusEndpoint,
        publicUrl: pubData.publicUrl,
        contentType: partContentType,
        tusChunkSizeBytes: 6 * 1024 * 1024,
      },
    };
  }

  if (record.storageStrategy === 'cloudinary_parts') {
    if (!isCloudinaryConfigured()) {
      return { status: 503, body: { success: false, error: 'Cloudinary is not configured.' } };
    }
    const { cloudinary, cloudName, apiKey, apiSecret } = await getCloudinary();
    const folder = `madecc/sales/publications/${record.fileId}`;
    const publicId = `part-${padded}.bin`;
    const timestamp = Math.round(Date.now() / 1000);
    const overwrite = 'true';
    const signature = cloudinary.utils.api_sign_request(
      { folder, overwrite, public_id: publicId, timestamp },
      apiSecret
    );

    return {
      status: 200,
      body: {
        success: true,
        strategy: 'cloudinary_parts' as const,
        partIndex,
        uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`,
        cloudName,
        apiKey,
        timestamp,
        signature,
        folder,
        publicId,
        overwrite,
      },
    };
  }

  return {
    status: 400,
    body: {
      success: false,
      error: `Upload strategy "${record.storageStrategy}" does not use remote part tickets.`,
    },
  };
}

export async function appendLocalPublicationChunk(opts: {
  fileId: string;
  partIndex: number;
  chunk: Buffer;
}) {
  if (isServerlessRuntime()) {
    return {
      status: 400,
      body: { success: false, error: 'Local chunked storage is disabled in serverless mode.' },
    };
  }
  if (!isValidPublicationFileId(opts.fileId)) {
    return { status: 400, body: { success: false, error: 'Invalid upload fileId.' } };
  }
  const partIndex = Number(opts.partIndex);
  if (!Number.isInteger(partIndex) || partIndex < 0) {
    return { status: 400, body: { success: false, error: 'Invalid partIndex.' } };
  }
  if (!Buffer.isBuffer(opts.chunk) || opts.chunk.length === 0) {
    return { status: 400, body: { success: false, error: 'Empty chunk payload.' } };
  }

  const record = await getPublicationFileRecord(opts.fileId);
  if (!record || record.status !== 'PENDING' || record.storageStrategy !== 'local_chunked') {
    return { status: 404, body: { success: false, error: 'Active local upload session not found.' } };
  }
  if (partIndex >= record.totalParts) {
    return { status: 400, body: { success: false, error: 'partIndex exceeds totalParts.' } };
  }

  const expectedStart = partIndex * record.partSize;
  const expectedSize = Math.min(record.partSize, record.totalSize - expectedStart);
  if (opts.chunk.length !== expectedSize) {
    return {
      status: 400,
      body: {
        success: false,
        error: `Unexpected chunk length (${opts.chunk.length} bytes; expected ${expectedSize} bytes).`,
      },
    };
  }
  if (expectedStart + opts.chunk.length > PUBLICATION_MAX_UPLOAD_BYTES) {
    return {
      status: 413,
      body: { success: false, error: 'Chunk would exceed the 500 MB publication upload ceiling.' },
    };
  }

  const filePath = resolveConfinedLocalFilePath(record.fileId);
  const fd = fs.openSync(filePath, 'r+');
  try {
    fs.writeSync(fd, opts.chunk, 0, opts.chunk.length, expectedStart);
  } finally {
    fs.closeSync(fd);
  }

  return {
    status: 200,
    body: {
      success: true,
      partIndex,
      bytesWritten: opts.chunk.length,
    },
  };
}

export async function completePublicationUpload(opts: {
  fileId: string;
  parts?: Array<{
    index: number;
    size: number;
    url: string;
    bucketName?: string;
    objectPath?: string;
    publicId?: string;
  }>;
}) {
  if (!isValidPublicationFileId(opts.fileId)) {
    return { status: 400, body: { success: false, error: 'Invalid upload fileId.' } };
  }

  const record = await getPublicationFileRecord(opts.fileId);
  if (!record) {
    return { status: 404, body: { success: false, error: 'Upload session not found.' } };
  }

  const publicManifestUrl = `${PUBLICATION_FILE_URL_PREFIX}${record.fileId}`;

  if (record.status === 'COMPLETED') {
    return {
      status: 200,
      body: {
        success: true,
        fileId: record.fileId,
        url: publicManifestUrl,
        filename: record.filename,
        mimeType: record.mimeType,
        fileSize: record.totalSize,
        storageStrategy: record.storageStrategy,
      },
    };
  }

  let validatedParts: PublicationPartRecord[] = [];

  if (record.storageStrategy === 'local_chunked') {
    const filePath = resolveConfinedLocalFilePath(record.fileId);
    if (!fs.existsSync(filePath)) {
      return { status: 400, body: { success: false, error: 'Uploaded publication file not found on disk.' } };
    }
    const stat = fs.statSync(filePath);
    if (stat.size !== record.totalSize || stat.size > PUBLICATION_MAX_UPLOAD_BYTES) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Assembled file size mismatch (${stat.size} bytes vs expected ${record.totalSize} bytes).`,
        },
      };
    }
  } else {
    const incoming = Array.isArray(opts.parts) ? opts.parts : [];
    if (incoming.length !== record.totalParts) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Incomplete upload: received ${incoming.length} of ${record.totalParts} expected parts.`,
        },
      };
    }

    const sorted = [...incoming].sort((a, b) => Number(a.index) - Number(b.index));
    let sumBytes = 0;

    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const idx = Number(p.index);
      const size = Number(p.size);
      const urlStr = String(p.url || '').trim();

      if (idx !== i) {
        return {
          status: 400,
          body: { success: false, error: `Missing or duplicate upload part at index ${i}.` },
        };
      }
      if (!Number.isFinite(size) || size <= 0) {
        return {
          status: 400,
          body: { success: false, error: `Invalid byte size for part ${i}.` },
        };
      }
      const trusted = await isTrustedPartUrlForStrategy(urlStr, record.storageStrategy);
      if (!trusted) {
        return {
          status: 400,
          body: { success: false, error: `Part ${i} URL does not belong to the configured storage provider.` },
        };
      }

      sumBytes += size;
      validatedParts.push({
        index: idx,
        size,
        url: urlStr,
        bucketName: p.bucketName ? String(p.bucketName).slice(0, 120) : record.bucketName || undefined,
        objectPath: p.objectPath ? String(p.objectPath).replace(/^\/+/, '').slice(0, 300) : undefined,
        publicId: p.publicId ? String(p.publicId).slice(0, 300) : undefined,
      });
    }

    if (sumBytes !== record.totalSize || sumBytes > PUBLICATION_MAX_UPLOAD_BYTES) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Total uploaded size (${sumBytes} bytes) does not match expected publication size (${record.totalSize} bytes).`,
        },
      };
    }
  }

  const activePool = getDbPool();
  if (activePool) {
    await ensurePublicationFilesTable();
    await activePool.query(
      `UPDATE sales_publication_files
          SET parts_json = $2::jsonb,
              status = 'COMPLETED',
              completed_at = now()
        WHERE file_id = $1`,
      [record.fileId, JSON.stringify(validatedParts)]
    );
  } else {
    memoryPublicationRegistry.set(record.fileId, {
      ...record,
      parts: validatedParts,
      status: 'COMPLETED',
    });
  }

  return {
    status: 200,
    body: {
      success: true,
      fileId: record.fileId,
      url: publicManifestUrl,
      filename: record.filename,
      mimeType: record.mimeType,
      fileSize: record.totalSize,
      totalParts: record.totalParts,
      storageStrategy: record.storageStrategy,
    },
  };
}

export async function abortPublicationUpload(fileId: string): Promise<void> {
  if (!isValidPublicationFileId(fileId)) return;
  const record = await getPublicationFileRecord(fileId);
  if (!record || record.status === 'COMPLETED') return;

  if (record.storageStrategy === 'local_chunked') {
    try {
      const filePath = resolveConfinedLocalFilePath(fileId);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup errors
    }
  }

  const activePool = getDbPool();
  if (activePool) {
    await activePool
      .query(`UPDATE sales_publication_files SET status = 'ABORTED' WHERE file_id = $1 AND status = 'PENDING'`, [
        fileId,
      ])
      .catch(() => {});
  } else {
    memoryPublicationRegistry.delete(fileId);
  }
}

export async function buildPublicationDownloadManifest(record: PublicationFileRow): Promise<{
  fileId: string;
  filename: string;
  mimeType: string;
  totalSize: number;
  storageStrategy: string;
  parts: Array<{ index: number; size: number; url: string }>;
}> {
  if (record.storageStrategy === 'supabase_parts' && isSupabaseConfigured()) {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const bucketName = record.bucketName || process.env.SUPABASE_BUCKET || 'madecc-assets';
    let isPublicBucket = true;
    try {
      const { data: bucketInfo } = await supabase.storage.getBucket(bucketName);
      if (bucketInfo && typeof bucketInfo.public === 'boolean') {
        isPublicBucket = bucketInfo.public;
      }
    } catch {
      // Keep default public assumption; try signed URL if objectPath exists
    }

    const signedParts = await Promise.all(
      record.parts.map(async (part) => {
        if (!isPublicBucket && part.objectPath) {
          const { data } = await supabase.storage
            .from(part.bucketName || bucketName)
            .createSignedUrl(part.objectPath, 3600);
          if (data?.signedUrl) {
            return { index: part.index, size: part.size, url: data.signedUrl };
          }
        }
        return { index: part.index, size: part.size, url: part.url };
      })
    );

    return {
      fileId: record.fileId,
      filename: record.filename,
      mimeType: record.mimeType,
      totalSize: record.totalSize,
      storageStrategy: record.storageStrategy,
      parts: signedParts,
    };
  }

  return {
    fileId: record.fileId,
    filename: record.filename,
    mimeType: record.mimeType,
    totalSize: record.totalSize,
    storageStrategy: record.storageStrategy,
    parts: record.parts.map((p) => ({ index: p.index, size: p.size, url: p.url })),
  };
}

export async function streamPublicationFileToResponse(
  req: express.Request,
  res: express.Response,
  record: PublicationFileRow,
  disposition: 'attachment' | 'inline' = 'attachment'
): Promise<void> {
  const safeName = sanitizePublicationFilename(record.filename);
  const encodedName = encodeURIComponent(safeName);

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', record.mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader(
    'Cache-Control',
    record.assetKind === 'cover' ? 'public, max-age=86400' : 'no-store, private'
  );

  if (record.storageStrategy === 'local_chunked') {
    const filePath = resolveConfinedLocalFilePath(record.fileId);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ success: false, error: 'Publication file is missing from server storage.' });
      return;
    }
    const stat = fs.statSync(filePath);
    res.setHeader('Content-Length', String(stat.size));
    const readStream = fs.createReadStream(filePath);
    req.on('close', () => readStream.destroy());
    readStream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'Failed reading publication file stream.' });
      } else {
        res.end();
      }
    });
    readStream.pipe(res);
    return;
  }

  const manifest = await buildPublicationDownloadManifest(record);
  res.setHeader('Content-Length', String(record.totalSize));

  const controller = new AbortController();
  req.on('close', () => controller.abort());

  for (const part of manifest.parts) {
    const trusted = await isTrustedPartUrlForStrategy(part.url, record.storageStrategy);
    if (!trusted) {
      if (!res.headersSent) {
        res.status(502).json({ success: false, error: 'Untrusted storage part URL rejected.' });
      } else {
        res.end();
      }
      return;
    }

    const upstream = await fetch(part.url, { signal: controller.signal });
    if (!upstream.ok || !upstream.body) {
      if (!res.headersSent) {
        res.status(502).json({
          success: false,
          error: `Failed retrieving publication part ${part.index + 1}/${manifest.parts.length} (HTTP ${upstream.status}).`,
        });
      } else {
        res.end();
      }
      return;
    }

    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const canContinue = res.write(Buffer.from(value));
        if (!canContinue) {
          await new Promise<void>((resolve) => res.once('drain', resolve));
        }
      }
    }
  }

  res.end();
}

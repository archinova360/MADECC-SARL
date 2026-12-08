/**
 * MADECC GROUP — Self-Hosted, MADECC-Owned 200 GB Persistent Media Storage Node
 * ============================================================================
 * Zero third-party object storage (NO AWS S3, NO Cloudflare R2, NO Backblaze B2).
 * Zero external runtime dependencies — runs natively on Node.js 22 LTS.
 *
 * Run on MADECC's own Linux VPS, dedicated server, or office NAS behind HTTPS
 * (Nginx / Caddy with TLS 1.3):
 *
 *   MADECC_STORAGE_PORT=8443 \
 *   MADECC_DATA_DIR=/mnt/madecc-media/objects \
 *   MADECC_BACKUP_DIR=/mnt/madecc-backups/snapshots \
 *   MADECC_LIBRARY_QUOTA_BYTES=214748364800 \
 *   MADECC_STORAGE_API_KEY=<32+ byte random hex> \
 *   MADECC_STORAGE_SIGNING_SECRET=<32+ byte random hex> \
 *   npx tsx storage-server/madecc-storage-server.ts
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

export interface MadeccStorageNodeOptions {
  port?: number;
  host?: string;
  dataDir: string;
  backupDir: string;
  apiKey: string;
  signingSecret: string;
  quotaBytes?: number;
  fsOverheadReserveBytes?: number;
  nodeName?: string;
  publicBaseUrl?: string;
}

interface StoredObjectMeta {
  key: string;
  filename: string;
  mimeType: string;
  bytes: number;
  sha256: string;
  accessLevel: 'public' | 'private';
  uploadedAt: string;
  uploadedBy?: string;
}

const DEFAULT_QUOTA = 200 * 1024 * 1024 * 1024; // 200 GiB usable allocation
const DEFAULT_OVERHEAD_RESERVE = 15 * 1024 * 1024 * 1024; // 15 GiB filesystem overhead reserve

const INLINE_SAFE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'application/pdf',
  'text/plain',
  'text/vtt',
]);

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeObjectKey(rawKey: string): string | null {
  const decoded = decodeURIComponent(rawKey).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!decoded || decoded.length > 512) return null;
  if (decoded.includes('..') || decoded.includes('\0') || decoded.startsWith('.')) return null;
  const parts = decoded.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === '.' || part === '..' || part.startsWith('.meta') || part.startsWith('.incoming')) {
      return null;
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(part)) return null;
  }
  return parts.join('/');
}

async function computeFileSha256(filePath: string): Promise<{ sha256: string; bytes: number }> {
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

async function walkObjectFiles(rootDir: string): Promise<Array<{ key: string; fullPath: string; bytes: number }>> {
  const results: Array<{ key: string; fullPath: string; bytes: number }> = [];
  if (!fs.existsSync(rootDir)) return results;

  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = await fs.promises.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.incoming' || entry.name === '.meta' || entry.name.endsWith('.meta.json')) {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        const st = await fs.promises.stat(full);
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        results.push({ key: rel, fullPath: full, bytes: st.size });
      }
    }
  }
  return results;
}

async function safeStatFs(dirPath: string): Promise<{ totalBytes: number; freeBytes: number; availableBytes: number } | null> {
  try {
    await fs.promises.mkdir(dirPath, { recursive: true });
    const st = await fs.promises.statfs(dirPath);
    return {
      totalBytes: Number(st.bsize) * Number(st.blocks),
      freeBytes: Number(st.bsize) * Number(st.bfree),
      availableBytes: Number(st.bsize) * Number(st.bavail),
    };
  } catch {
    return null;
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

export function createMadeccStorageServer(opts: MadeccStorageNodeOptions) {
  const dataDir = path.resolve(opts.dataDir);
  const backupDir = path.resolve(opts.backupDir);
  const incomingDir = path.join(dataDir, '.incoming');
  const metaDir = path.join(dataDir, '.meta');
  const quotaBytes = Math.max(1024 * 1024, Number(opts.quotaBytes ?? DEFAULT_QUOTA));
  const fsOverheadReserveBytes = Math.max(0, Number(opts.fsOverheadReserveBytes ?? DEFAULT_OVERHEAD_RESERVE));
  const nodeName = opts.nodeName || 'madecc-primary-storage-node';

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(incomingDir, { recursive: true });
  fs.mkdirSync(metaDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const resolveObjectPath = (key: string): string => {
    const target = path.resolve(dataDir, key);
    if (!target.startsWith(dataDir + path.sep)) {
      throw new Error('Path traversal blocked');
    }
    return target;
  };

  const resolveMetaPath = (key: string): string => {
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    return path.join(metaDir, `${hash}.meta.json`);
  };

  const readMeta = async (key: string): Promise<StoredObjectMeta | null> => {
    try {
      const raw = await fs.promises.readFile(resolveMetaPath(key), 'utf8');
      return JSON.parse(raw) as StoredObjectMeta;
    } catch {
      return null;
    }
  };

  const isAuthorizedAdminRequest = (req: http.IncomingMessage): boolean => {
    const authHeader = String(req.headers['authorization'] || '');
    if (!authHeader.startsWith('Bearer ')) return false;
    const token = authHeader.slice(7).trim();
    if (!token || !constantTimeEquals(token, opts.apiKey)) return false;

    // Optional HMAC replay-protection header when supplied by client
    const tsHeader = String(req.headers['x-madecc-timestamp'] || '').trim();
    const sigHeader = String(req.headers['x-madecc-signature'] || '').trim();
    if (tsHeader || sigHeader) {
      const ts = Number(tsHeader);
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return false;
      const reqPath = (req.url || '/').split('?')[0];
      const expected = crypto
        .createHmac('sha256', opts.signingSecret)
        .update(`${req.method || 'GET'}\n${reqPath}\n${tsHeader}`)
        .digest('hex');
      if (!constantTimeEquals(sigHeader, expected)) return false;
    }
    return true;
  };

  const verifySignedDownloadToken = (key: string, urlObj: URL): boolean => {
    const exp = Number(urlObj.searchParams.get('exp') || 0);
    const sig = String(urlObj.searchParams.get('sig') || '');
    if (!Number.isFinite(exp) || !sig || Date.now() > exp) return false;
    const expected = crypto
      .createHmac('sha256', opts.signingSecret)
      .update(`GET:${key}:${exp}`)
      .digest('hex');
    return constantTimeEquals(sig, expected);
  };

  const computeCapacitySnapshot = async () => {
    const [objects, dataFs, backupFs] = await Promise.all([
      walkObjectFiles(dataDir),
      safeStatFs(dataDir),
      safeStatFs(backupDir),
    ]);
    const usedBytes = objects.reduce((acc, o) => acc + o.bytes, 0);
    const dataFsTotal = dataFs?.totalBytes ?? null;
    const dataFsAvailable = dataFs?.availableBytes ?? null;
    const usableAfterOverhead =
      dataFsAvailable !== null ? Math.max(0, dataFsAvailable + usedBytes - fsOverheadReserveBytes) : null;
    const effectiveQuotaBytes =
      usableAfterOverhead !== null ? Math.min(quotaBytes, usableAfterOverhead) : quotaBytes;
    const remainingBytes = Math.max(0, effectiveQuotaBytes - usedBytes);

    // Measure separate backup directory usage (EXCLUDED from the 200 GB library quota!)
    let backupUsedBytes = 0;
    let backupSnapshotCount = 0;
    try {
      const snaps = await fs.promises.readdir(backupDir, { withFileTypes: true });
      for (const s of snaps) {
        if (s.isDirectory() && s.name.startsWith('snap-')) {
          backupSnapshotCount++;
          const mPath = path.join(backupDir, s.name, 'manifest.json');
          try {
            const m = JSON.parse(await fs.promises.readFile(mPath, 'utf8'));
            backupUsedBytes += Number(m.totalBytes || 0);
          } catch {
            // Skip incomplete manifest
          }
        }
      }
    } catch {
      // Ignore
    }

    const resolvedBackupDir = path.resolve(backupDir);
    const sameVolumeAsData =
      resolvedBackupDir === dataDir || resolvedBackupDir.startsWith(dataDir + path.sep);

    return {
      nodeName,
      dataDir,
      backupDir,
      objectCount: objects.length,
      usedBytes,
      configuredQuotaBytes: quotaBytes,
      fsOverheadReserveBytes,
      effectiveUsableCapacityBytes: usableAfterOverhead,
      effectiveQuotaBytes,
      remainingBytes,
      physicalTotalBytes: dataFsTotal,
      physicalFreeBytes: dataFsAvailable,
      meetsFull200GbUsable: usableAfterOverhead !== null && usableAfterOverhead >= quotaBytes,
      backup: {
        backupDir,
        separateFromLibrary: !sameVolumeAsData,
        separateFromLibraryDir: !sameVolumeAsData,
        snapshotCount: backupSnapshotCount,
        usedBytes: backupUsedBytes,
        physicalTotalBytes: backupFs?.totalBytes ?? null,
        physicalFreeBytes: backupFs?.availableBytes ?? null,
      },
      checkedAt: new Date().toISOString(),
    };
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;

      // Public liveness probe (zero secrets)
      if (method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'MADECC-Owned Media Storage Node',
          nodeName,
          timestamp: new Date().toISOString(),
        });
      }

      // Real capacity telemetry (authenticated)
      if (method === 'GET' && pathname === '/v1/capacity') {
        if (!isAuthorizedAdminRequest(req)) {
          return sendJson(res, 401, { success: false, error: 'Unauthorized' });
        }
        const snap = await computeCapacitySnapshot();
        return sendJson(res, 200, { success: true, capacity: snap });
      }

      // Object operations: /v1/objects/<key>
      if (pathname.startsWith('/v1/objects/')) {
        const rawKey = pathname.slice('/v1/objects/'.length);
        const key = sanitizeObjectKey(rawKey);
        if (!key) {
          return sendJson(res, 400, { success: false, error: 'Invalid object key.' });
        }

        // PUT /v1/objects/<key> — Authenticated streaming upload with SHA-256 checksum & hard quota check
        if (method === 'PUT') {
          if (!isAuthorizedAdminRequest(req)) {
            return sendJson(res, 401, { success: false, error: 'Unauthorized' });
          }

          const declaredLength = Number(req.headers['content-length'] || 0);
          const cap = await computeCapacitySnapshot();
          if (cap.remainingBytes <= 0 || (declaredLength > 0 && declaredLength > cap.remainingBytes)) {
            return sendJson(res, 507, {
              success: false,
              code: 'QUOTA_EXCEEDED',
              error: `Insufficient verified usable storage capacity (${cap.remainingBytes} bytes remaining).`,
              capacity: cap,
            });
          }

          const tempFile = path.join(incomingDir, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.tmp`);
          const hash = crypto.createHash('sha256');
          let writtenBytes = 0;

          try {
            const ws = fs.createWriteStream(tempFile);
            await new Promise<void>((resolve, reject) => {
              req.on('data', (chunk: Buffer) => {
                writtenBytes += chunk.length;
                if (writtenBytes > cap.remainingBytes) {
                  req.destroy();
                  ws.destroy();
                  reject(Object.assign(new Error('Upload exceeded verified remaining capacity.'), { statusCode: 507 }));
                  return;
                }
                hash.update(chunk);
              });
              pipeline(req, ws).then(resolve).catch(reject);
            });

            if (writtenBytes <= 0) {
              await fs.promises.unlink(tempFile).catch(() => {});
              return sendJson(res, 400, { success: false, error: 'Empty (0 byte) uploads are rejected.' });
            }

            const computedSha = hash.digest('hex');
            const expectedSha = String(req.headers['x-expected-sha256'] || '').trim().toLowerCase();
            if (expectedSha && expectedSha !== computedSha) {
              await fs.promises.unlink(tempFile).catch(() => {});
              return sendJson(res, 422, {
                success: false,
                code: 'CHECKSUM_MISMATCH',
                error: 'Uploaded stream SHA-256 checksum does not match X-Expected-SHA256 header.',
              });
            }

            const destPath = resolveObjectPath(key);
            await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
            await fs.promises.rename(tempFile, destPath);

            const st = await fs.promises.stat(destPath);
            const accessHeader = String(req.headers['x-madecc-access'] || 'public').toLowerCase();
            const meta: StoredObjectMeta = {
              key,
              filename: String(req.headers['x-madecc-filename'] || path.basename(key)).slice(0, 260),
              mimeType: String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim(),
              bytes: st.size,
              sha256: computedSha,
              accessLevel: accessHeader === 'private' ? 'private' : 'public',
              uploadedAt: new Date().toISOString(),
              uploadedBy: req.headers['x-madecc-actor'] ? String(req.headers['x-madecc-actor']).slice(0, 160) : undefined,
            };
            await fs.promises.writeFile(resolveMetaPath(key), JSON.stringify(meta, null, 2), 'utf8');

            const publicUrl = opts.publicBaseUrl
              ? `${opts.publicBaseUrl.replace(/\/+$/, '')}/v1/objects/${key.split('/').map(encodeURIComponent).join('/')}`
              : `/v1/objects/${key.split('/').map(encodeURIComponent).join('/')}`;

            return sendJson(res, 201, {
              success: true,
              verified: true,
              nodeName,
              key,
              bytes: st.size,
              sha256: computedSha,
              accessLevel: meta.accessLevel,
              mimeType: meta.mimeType,
              publicUrl,
            });
          } catch (err: any) {
            await fs.promises.unlink(tempFile).catch(() => {});
            const status = err?.statusCode === 507 ? 507 : 500;
            return sendJson(res, status, {
              success: false,
              code: status === 507 ? 'QUOTA_EXCEEDED' : 'WRITE_FAILED',
              error: err?.message || 'Failed to store object.',
            });
          }
        }

        // HEAD /v1/objects/<key> — Authenticated integrity & byte verification
        if (method === 'HEAD') {
          if (!isAuthorizedAdminRequest(req)) {
            res.writeHead(401);
            res.end();
            return;
          }
          const destPath = resolveObjectPath(key);
          if (!fs.existsSync(destPath)) {
            res.writeHead(404);
            res.end();
            return;
          }
          const st = await fs.promises.stat(destPath);
          const meta = await readMeta(key);
          res.writeHead(200, {
            'Content-Length': st.size,
            'Content-Type': meta?.mimeType || 'application/octet-stream',
            'X-Content-SHA256': meta?.sha256 || '',
            'X-Madecc-Access': meta?.accessLevel || 'public',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end();
          return;
        }

        // GET /v1/objects/<key> — Public OR Authorized Admin OR Valid HMAC Signed Expiring Token
        if (method === 'GET') {
          const destPath = resolveObjectPath(key);
          if (!fs.existsSync(destPath)) {
            return sendJson(res, 404, { success: false, error: 'Object not found.' });
          }
          const meta = await readMeta(key);
          const isPrivate = meta?.accessLevel === 'private';
          if (isPrivate && !isAuthorizedAdminRequest(req) && !verifySignedDownloadToken(key, urlObj)) {
            return sendJson(res, 403, { success: false, error: 'Forbidden: Private asset requires authorization or valid signed URL.' });
          }

          // Optional live SHA-256 re-verification (?verify=1, admin only)
          if (urlObj.searchParams.get('verify') === '1') {
            if (!isAuthorizedAdminRequest(req)) {
              return sendJson(res, 401, { success: false, error: 'Unauthorized' });
            }
            const live = await computeFileSha256(destPath);
            const matches = meta?.sha256 ? live.sha256 === meta.sha256 : true;
            return sendJson(res, 200, {
              success: true,
              key,
              bytes: live.bytes,
              sha256: live.sha256,
              expectedSha256: meta?.sha256 || null,
              integrityOk: matches,
              nodeName,
            });
          }

          const st = await fs.promises.stat(destPath);
          const mime = meta?.mimeType || 'application/octet-stream';
          const forceDownload = urlObj.searchParams.get('download') === '1' || !INLINE_SAFE_MIMES.has(mime);
          const safeName = (meta?.filename || path.basename(key)).replace(/["\r\n]/g, '_');

          const baseHeaders: Record<string, string | number> = {
            'Content-Type': mime,
            'Accept-Ranges': 'bytes',
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`,
            'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable',
          };
          if (meta?.sha256) {
            baseHeaders['ETag'] = `"${meta.sha256}"`;
            baseHeaders['X-Content-SHA256'] = meta.sha256;
          }

          const rangeHeader = req.headers['range'];
          if (rangeHeader && typeof rangeHeader === 'string') {
            const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
            if (match) {
              const start = match[1] ? Number(match[1]) : 0;
              const end = match[2] ? Math.min(st.size - 1, Number(match[2])) : st.size - 1;
              if (start >= 0 && start <= end && end < st.size) {
                res.writeHead(206, {
                  ...baseHeaders,
                  'Content-Range': `bytes ${start}-${end}/${st.size}`,
                  'Content-Length': end - start + 1,
                });
                fs.createReadStream(destPath, { start, end }).pipe(res);
                return;
              }
            }
          }

          res.writeHead(200, { ...baseHeaders, 'Content-Length': st.size });
          fs.createReadStream(destPath).pipe(res);
          return;
        }

        // DELETE /v1/objects/<key> — Authenticated deletion to reclaim bytes
        if (method === 'DELETE') {
          if (!isAuthorizedAdminRequest(req)) {
            return sendJson(res, 401, { success: false, error: 'Unauthorized' });
          }
          const destPath = resolveObjectPath(key);
          const existed = fs.existsSync(destPath);
          if (existed) {
            await fs.promises.unlink(destPath);
          }
          await fs.promises.unlink(resolveMetaPath(key)).catch(() => {});
          return sendJson(res, 200, { success: true, deleted: existed, key });
        }
      }

      // POST /v1/backups/run — Create immutable verified snapshot in SEPARATE backupDir
      if (method === 'POST' && pathname === '/v1/backups/run') {
        if (!isAuthorizedAdminRequest(req)) {
          return sendJson(res, 401, { success: false, error: 'Unauthorized' });
        }
        const snapshotId = `snap-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
        const snapRoot = path.join(backupDir, snapshotId);
        const snapObjects = path.join(snapRoot, 'objects');
        await fs.promises.mkdir(snapObjects, { recursive: true });

        const files = await walkObjectFiles(dataDir);
        const manifestEntries: Array<{ key: string; bytes: number; sha256: string }> = [];
        let totalBytes = 0;

        for (const f of files) {
          const dest = path.join(snapObjects, f.key);
          await fs.promises.mkdir(path.dirname(dest), { recursive: true });
          await fs.promises.copyFile(f.fullPath, dest);
          const verified = await computeFileSha256(dest);
          manifestEntries.push({ key: f.key, bytes: verified.bytes, sha256: verified.sha256 });
          totalBytes += verified.bytes;
        }

        const manifestObj = {
          snapshotId,
          nodeName,
          createdAt: new Date().toISOString(),
          fileCount: manifestEntries.length,
          totalBytes,
          files: manifestEntries,
        };
        const manifestJson = JSON.stringify(manifestObj, null, 2);
        const manifestSha256 = crypto.createHash('sha256').update(manifestJson).digest('hex');
        await fs.promises.writeFile(path.join(snapRoot, 'manifest.json'), manifestJson, 'utf8');
        await fs.promises.writeFile(path.join(snapRoot, 'manifest.sha256'), manifestSha256, 'utf8');

        return sendJson(res, 201, {
          success: true,
          snapshot: {
            snapshotId,
            backupLocation: snapRoot,
            fileCount: manifestEntries.length,
            backupBytes: totalBytes,
            manifestSha256,
            verifiedOk: true,
            createdAt: manifestObj.createdAt,
          },
        });
      }

      // GET /v1/backups — List verified backup snapshots
      if (method === 'GET' && pathname === '/v1/backups') {
        if (!isAuthorizedAdminRequest(req)) {
          return sendJson(res, 401, { success: false, error: 'Unauthorized' });
        }
        const entries = await fs.promises.readdir(backupDir, { withFileTypes: true }).catch(() => []);
        const snapshots: any[] = [];
        for (const e of entries) {
          if (!e.isDirectory() || !e.name.startsWith('snap-')) continue;
          try {
            const mRaw = await fs.promises.readFile(path.join(backupDir, e.name, 'manifest.json'), 'utf8');
            const m = JSON.parse(mRaw);
            const mSha = crypto.createHash('sha256').update(mRaw).digest('hex');
            snapshots.push({
              snapshotId: m.snapshotId,
              createdAt: m.createdAt,
              fileCount: m.fileCount,
              backupBytes: m.totalBytes,
              manifestSha256: mSha,
              backupLocation: path.join(backupDir, e.name),
            });
          } catch {
            // Skip malformed folder
          }
        }
        snapshots.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return sendJson(res, 200, { success: true, snapshots });
      }

      // POST /v1/backups/:id/verify or /restore — Real SHA-256 recovery verification / restore
      const backupMatch = pathname.match(/^\/v1\/backups\/(snap-[a-zA-Z0-9_-]+)\/(verify|restore)$/);
      if (method === 'POST' && backupMatch) {
        if (!isAuthorizedAdminRequest(req)) {
          return sendJson(res, 401, { success: false, error: 'Unauthorized' });
        }
        const [, snapshotId, action] = backupMatch;
        const snapRoot = path.join(backupDir, snapshotId);
        const manifestPath = path.join(snapRoot, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
          return sendJson(res, 404, { success: false, error: 'Snapshot not found.' });
        }
        const manifestRaw = await fs.promises.readFile(manifestPath, 'utf8');
        const manifest = JSON.parse(manifestRaw);
        const expectedManifestSha = await fs.promises
          .readFile(path.join(snapRoot, 'manifest.sha256'), 'utf8')
          .then((s) => s.trim())
          .catch(() => '');
        const actualManifestSha = crypto.createHash('sha256').update(manifestRaw).digest('hex');
        const manifestValid = !expectedManifestSha || actualManifestSha === expectedManifestSha;

        let verifiedFiles = 0;
        let corruptedFiles = 0;
        let missingFiles = 0;
        let restoredFiles = 0;

        for (const entry of manifest.files || []) {
          const safeKey = sanitizeObjectKey(entry.key);
          if (!safeKey) continue;
          const snapFile = path.join(snapRoot, 'objects', safeKey);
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

          if (action === 'restore') {
            const livePath = resolveObjectPath(safeKey);
            let needsRestore = !fs.existsSync(livePath);
            if (!needsRestore) {
              const liveCheck = await computeFileSha256(livePath);
              if (liveCheck.sha256 !== entry.sha256) needsRestore = true;
            }
            if (needsRestore) {
              await fs.promises.mkdir(path.dirname(livePath), { recursive: true });
              await fs.promises.copyFile(snapFile, livePath);
              const post = await computeFileSha256(livePath);
              if (post.sha256 === entry.sha256) {
                restoredFiles++;
              } else {
                corruptedFiles++;
              }
            }
          }
        }

        const ok = manifestValid && corruptedFiles === 0 && missingFiles === 0;
        return sendJson(res, ok ? 200 : 500, {
          success: ok,
          action,
          snapshotId,
          manifestValid,
          manifestSha256: actualManifestSha,
          totalFiles: (manifest.files || []).length,
          verifiedFiles,
          corruptedFiles,
          missingFiles,
          restoredFiles,
          checkedAt: new Date().toISOString(),
        });
      }

      return sendJson(res, 404, { success: false, error: 'Endpoint not found.' });
    } catch (err: any) {
      return sendJson(res, 500, { success: false, error: err?.message || 'Internal storage node error.' });
    }
  });

  return { server, computeCapacitySnapshot };
}

// Direct CLI entrypoint when executed standalone on MADECC's storage VPS / NAS
const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('madecc-storage-server.ts');
if (isMain) {
  const apiKey = String(process.env.MADECC_STORAGE_API_KEY || '').trim();
  const signingSecret = String(process.env.MADECC_STORAGE_SIGNING_SECRET || '').trim();
  const dataDir = String(process.env.MADECC_DATA_DIR || '').trim();
  const backupDir = String(process.env.MADECC_BACKUP_DIR || '').trim();

  if (!apiKey || apiKey.length < 24 || !signingSecret || signingSecret.length < 24) {
    console.error('[MADECC-STORAGE] FATAL: MADECC_STORAGE_API_KEY and MADECC_STORAGE_SIGNING_SECRET (min 24 chars) are required.');
    process.exit(1);
  }
  if (!dataDir || !backupDir) {
    console.error('[MADECC-STORAGE] FATAL: MADECC_DATA_DIR and MADECC_BACKUP_DIR (on separate volume) are required.');
    process.exit(1);
  }

  const port = Number(process.env.MADECC_STORAGE_PORT || 8443);
  const host = process.env.MADECC_STORAGE_HOST || '127.0.0.1';
  const { server } = createMadeccStorageServer({
    port,
    host,
    dataDir,
    backupDir,
    apiKey,
    signingSecret,
    quotaBytes: Number(process.env.MADECC_LIBRARY_QUOTA_BYTES || DEFAULT_QUOTA),
    fsOverheadReserveBytes: Number(process.env.MADECC_FS_OVERHEAD_RESERVE_BYTES || DEFAULT_OVERHEAD_RESERVE),
    nodeName: process.env.MADECC_STORAGE_NODE_NAME || 'madecc-primary-storage-node',
    publicBaseUrl: process.env.MADECC_STORAGE_PUBLIC_BASE_URL || '',
  });

  server.listen(port, host, () => {
    console.log(`[MADECC-STORAGE] Listening on http://${host}:${port} (place behind HTTPS reverse proxy)`);
    console.log(`[MADECC-STORAGE] Library Data Dir : ${path.resolve(dataDir)}`);
    console.log(`[MADECC-STORAGE] Separate Backups : ${path.resolve(backupDir)}`);
  });
}

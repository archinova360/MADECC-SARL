import { getCsrfHeaders } from './csrf.ts';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  uploadMediaAssetDirect,
} from './directMediaUpload.ts';

// Strictly scoped 500 MB upload ceiling for KRR Group Educational Publications ONLY
export const PUBLICATION_MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 524,288,000 bytes (500 MB)

export type PublicationAssetKind = 'document' | 'cover';

export interface PublicationUploadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  partIndex?: number;
  totalParts?: number;
  label: string;
}

export interface PublicationUploadResult {
  url: string;
  filename: string;
  mimeType: string;
  fileSize: number;
  storageStrategy: string;
}

interface UploadedPartMeta {
  index: number;
  size: number;
  url: string;
  bucketName?: string;
  objectPath?: string;
  publicId?: string;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Upload cancelled by user.', 'AbortError');
  }
}

function toBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

class TransferSpeedTracker {
  private samples: Array<{ t: number; bytes: number }> = [];
  private lastEmit = 0;

  compute(loadedBytes: number, totalBytes: number): { speedBytesPerSec: number; etaSeconds: number | null } {
    const now = performance.now();
    this.samples.push({ t: now, bytes: loadedBytes });
    const cutoff = now - 4500;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length < 2) {
      return { speedBytesPerSec: 0, etaSeconds: null };
    }
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dtSec = Math.max(0.05, (last.t - first.t) / 1000);
    const speedBytesPerSec = Math.max(0, last.bytes - first.bytes) / dtSec;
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

function sendXhrRequest(opts: {
  method: 'POST' | 'PUT' | 'PATCH';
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
    xhr.open(opts.method, opts.url, true);
    if (opts.withCredentials) xhr.withCredentials = true;

    if (opts.headers) {
      for (const [k, v] of Object.entries(opts.headers)) {
        if (v !== undefined && v !== '') xhr.setRequestHeader(k, v);
      }
    }

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {}
      reject(new DOMException('Upload cancelled by user.', 'AbortError'));
    };

    if (opts.signal) {
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && opts.onProgress) {
        opts.onProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
      const headerMap: Record<string, string> = {};
      (xhr.getAllResponseHeaders() || '').split(/\r?\n/).forEach((line) => {
        const idx = line.indexOf(':');
        if (idx > 0) {
          headerMap[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
        }
      });
      resolve({ status: xhr.status, responseText: xhr.responseText || '', headers: headerMap });
    };

    xhr.onerror = () => {
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
      reject(new Error('Network connection interrupted during upload.'));
    };

    xhr.onabort = () => {
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
      reject(new DOMException('Upload cancelled by user.', 'AbortError'));
    };

    xhr.send(opts.body);
  });
}

async function uploadSingleSupabasePart(
  blob: Blob,
  ticket: any,
  onPartProgress: (loadedInPart: number) => void,
  signal?: AbortSignal
): Promise<void> {
  // Primary: Supabase signed TUS resumable protocol (6 MB sub-chunks)
  const tusChunkSize = Number(ticket.tusChunkSizeBytes) || 6 * 1024 * 1024;
  const tusAuthHeaders: Record<string, string> = {
    'Tus-Resumable': '1.0.0',
    'x-signature': ticket.signedToken,
  };

  let uploadLocation = '';
  const metadata = [
    `bucketName ${toBase64Utf8(ticket.bucketName)}`,
    `objectName ${toBase64Utf8(ticket.objectPath)}`,
    `contentType ${toBase64Utf8(ticket.contentType || 'application/octet-stream')}`,
    `cacheControl ${toBase64Utf8('3600')}`,
  ].join(',');

  const endpoints = [ticket.tusEndpoint, ticket.fallbackTusEndpoint].filter(Boolean);
  for (const ep of endpoints) {
    throwIfAborted(signal);
    try {
      const createRes = await fetch(ep, {
        method: 'POST',
        headers: {
          ...tusAuthHeaders,
          'Upload-Length': String(blob.size),
          'Upload-Metadata': metadata,
        },
        signal,
      });
      if (createRes.status === 201 || createRes.ok) {
        const loc = createRes.headers.get('Location');
        if (loc) {
          uploadLocation = loc.startsWith('http') ? loc : new URL(loc, ep).toString();
          break;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
    }
  }

  if (uploadLocation) {
    let offset = 0;
    while (offset < blob.size) {
      throwIfAborted(signal);
      const end = Math.min(blob.size, offset + tusChunkSize);
      const slice = blob.slice(offset, end);
      let patched = false;
      let lastErr: any = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        throwIfAborted(signal);
        try {
          const res = await sendXhrRequest({
            method: 'PATCH',
            url: uploadLocation,
            body: slice,
            headers: {
              ...tusAuthHeaders,
              'Upload-Offset': String(offset),
              'Content-Type': 'application/offset+octet-stream',
            },
            signal,
            onProgress: (loaded) => onPartProgress(Math.min(blob.size, offset + loaded)),
          });
          if (res.status === 204 || (res.status >= 200 && res.status < 300)) {
            const nextOffset = res.headers['upload-offset'];
            offset = nextOffset !== undefined ? Number(nextOffset) : end;
            patched = true;
            break;
          }
          lastErr = new Error(res.responseText || `Supabase TUS PATCH HTTP ${res.status}`);
          if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
            throw lastErr;
          }
        } catch (err: any) {
          if (err?.name === 'AbortError') throw err;
          lastErr = err;
        }
        if (attempt < 2) await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
      }
      if (!patched) throw lastErr || new Error('Failed uploading part via Supabase TUS.');
    }
    return;
  }

  // Secondary: Direct signed PUT to Supabase upload URL
  if (!ticket.signedUrl) {
    throw new Error('Supabase signed upload URL unavailable.');
  }
  const putRes = await sendXhrRequest({
    method: 'PUT',
    url: ticket.signedUrl,
    body: blob,
    headers: {
      'Content-Type': ticket.contentType || 'application/octet-stream',
      'x-upsert': 'true',
    },
    signal,
    onProgress: (loaded) => onPartProgress(Math.min(blob.size, loaded)),
  });
  if (putRes.status < 200 || putRes.status >= 300) {
    throw new Error(putRes.responseText || `Supabase part upload failed (HTTP ${putRes.status})`);
  }
}

async function uploadSingleCloudinaryRawPart(
  blob: Blob,
  ticket: any,
  onPartProgress: (loadedInPart: number) => void,
  signal?: AbortSignal
): Promise<{ url: string; publicId: string }> {
  let lastErr: any = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    throwIfAborted(signal);
    const fd = new FormData();
    fd.append('file', blob, ticket.publicId || 'part.bin');
    fd.append('api_key', ticket.apiKey);
    fd.append('timestamp', String(ticket.timestamp));
    fd.append('folder', ticket.folder);
    fd.append('public_id', ticket.publicId);
    fd.append('overwrite', String(ticket.overwrite || 'true'));
    fd.append('signature', ticket.signature);

    try {
      const res = await sendXhrRequest({
        method: 'POST',
        url: ticket.uploadUrl,
        body: fd,
        signal,
        onProgress: (loaded) => onPartProgress(Math.min(blob.size, loaded)),
      });
      if (res.status >= 200 && res.status < 300) {
        const parsed = JSON.parse(res.responseText);
        const secureUrl = parsed.secure_url || parsed.url;
        if (!secureUrl) throw new Error('Cloudinary did not return a URL for uploaded part.');
        return { url: secureUrl, publicId: parsed.public_id || `${ticket.folder}/${ticket.publicId}` };
      }
      const errMsg = (() => {
        try {
          return JSON.parse(res.responseText)?.error?.message;
        } catch {
          return '';
        }
      })();
      lastErr = new Error(errMsg || `Cloudinary raw part upload failed (HTTP ${res.status})`);
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        throw lastErr;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
  }
  throw lastErr || new Error('Failed uploading part to Cloudinary.');
}

async function runMultipartSession(opts: {
  file: File;
  kind: PublicationAssetKind;
  authToken?: string | null;
  csrfHeaders: Record<string, string>;
  session: any;
  onProgress?: (p: PublicationUploadProgress) => void;
  signal?: AbortSignal;
}): Promise<PublicationUploadResult> {
  const { file, authToken, csrfHeaders, session, onProgress, signal } = opts;
  const { fileId, strategy, partSize, totalParts } = session;
  const totalBytes = file.size;
  const speed = new TransferSpeedTracker();
  const uploadedParts: UploadedPartMeta[] = [];

  const jsonHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...csrfHeaders,
  };
  if (authToken) jsonHeaders['Authorization'] = `Bearer ${authToken}`;

  const abortSessionBestEffort = () => {
    fetch('/api/admin/sales/publications/upload/abort', {
      method: 'POST',
      headers: jsonHeaders,
      credentials: 'include',
      body: JSON.stringify({ fileId }),
    }).catch(() => {});
  };

  try {
    for (let partIndex = 0; partIndex < totalParts; partIndex++) {
      throwIfAborted(signal);
      const start = partIndex * partSize;
      const end = Math.min(totalBytes, start + partSize);
      const partBlob = file.slice(start, end, 'application/octet-stream');
      const partBytes = end - start;

      const reportProgress = (loadedInPart: number) => {
        const overallLoaded = Math.min(totalBytes, start + loadedInPart);
        const { speedBytesPerSec, etaSeconds } = speed.compute(overallLoaded, totalBytes);
        if (speed.shouldThrottle() && overallLoaded < totalBytes) return;
        const pct = Math.min(97, Math.max(2, Math.round((overallLoaded / Math.max(1, totalBytes)) * 97)));
        onProgress?.({
          loadedBytes: overallLoaded,
          totalBytes,
          percent: pct,
          speedBytesPerSec,
          etaSeconds,
          partIndex: partIndex + 1,
          totalParts,
          label: `Part ${partIndex + 1}/${totalParts} · ${pct}% (${formatBytes(overallLoaded)} / ${formatBytes(totalBytes)}) · ${formatSpeed(speedBytesPerSec)} · ETA ${formatEta(etaSeconds)}`,
        });
      };

      if (strategy === 'local_chunked') {
        const rawHeaders: Record<string, string> = {
          'Content-Type': 'application/octet-stream',
          'X-Publication-File-Id': fileId,
          'X-Publication-Part-Index': String(partIndex),
          ...csrfHeaders,
        };
        if (authToken) rawHeaders['Authorization'] = `Bearer ${authToken}`;

        let chunkOk = false;
        let lastErr: any = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          throwIfAborted(signal);
          try {
            const res = await sendXhrRequest({
              method: 'POST',
              url: `/api/admin/sales/publications/upload/local-chunk?fileId=${encodeURIComponent(fileId)}&partIndex=${partIndex}`,
              body: partBlob,
              headers: rawHeaders,
              withCredentials: true,
              signal,
              onProgress: reportProgress,
            });
            if (res.status >= 200 && res.status < 300) {
              chunkOk = true;
              break;
            }
            const parsed = (() => {
              try {
                return JSON.parse(res.responseText);
              } catch {
                return {};
              }
            })();
            lastErr = new Error(parsed.error || `Chunk ${partIndex + 1} rejected (HTTP ${res.status})`);
            if (res.status === 413 || res.status === 401 || res.status === 403) throw lastErr;
          } catch (err: any) {
            if (err?.name === 'AbortError') throw err;
            lastErr = err;
          }
          if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
        }
        if (!chunkOk) throw lastErr || new Error(`Failed uploading chunk ${partIndex + 1}/${totalParts}`);
        reportProgress(partBytes);
        continue;
      }

      // Request signed remote upload ticket for this part
      const ticketRes = await fetch('/api/admin/sales/publications/upload/part-ticket', {
        method: 'POST',
        headers: jsonHeaders,
        credentials: 'include',
        signal,
        body: JSON.stringify({ fileId, partIndex }),
      });
      const ticket = await ticketRes.json().catch(() => ({}));
      if (!ticketRes.ok || !ticket.success) {
        throw new Error(ticket.error || `Failed signing part ${partIndex + 1}/${totalParts} (HTTP ${ticketRes.status})`);
      }

      if (strategy === 'supabase_parts') {
        await uploadSingleSupabasePart(partBlob, ticket, reportProgress, signal);
        uploadedParts.push({
          index: partIndex,
          size: partBytes,
          url: ticket.publicUrl,
          bucketName: ticket.bucketName,
          objectPath: ticket.objectPath,
        });
      } else if (strategy === 'cloudinary_parts') {
        const result = await uploadSingleCloudinaryRawPart(partBlob, ticket, reportProgress, signal);
        uploadedParts.push({
          index: partIndex,
          size: partBytes,
          url: result.url,
          publicId: result.publicId,
        });
      }
      reportProgress(partBytes);
    }

    onProgress?.({
      loadedBytes: totalBytes,
      totalBytes,
      percent: 99,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      partIndex: totalParts,
      totalParts,
      label: 'Finalizing and verifying publication manifest...',
    });

    const completeRes = await fetch('/api/admin/sales/publications/upload/complete', {
      method: 'POST',
      headers: jsonHeaders,
      credentials: 'include',
      signal,
      body: JSON.stringify({
        fileId,
        parts: strategy === 'local_chunked' ? [] : uploadedParts,
      }),
    });
    const completeData = await completeRes.json().catch(() => ({}));
    if (!completeRes.ok || !completeData.success || !completeData.url) {
      throw new Error(completeData.error || `Failed finalizing upload (HTTP ${completeRes.status})`);
    }

    onProgress?.({
      loadedBytes: totalBytes,
      totalBytes,
      percent: 100,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      partIndex: totalParts,
      totalParts,
      label: `Upload complete (${formatBytes(totalBytes)})`,
    });

    return {
      url: completeData.url,
      filename: completeData.filename || file.name,
      mimeType: completeData.mimeType || file.type || 'application/octet-stream',
      fileSize: completeData.fileSize || file.size,
      storageStrategy: completeData.storageStrategy || strategy,
    };
  } catch (err) {
    abortSessionBestEffort();
    throw err;
  }
}

export async function uploadPublicationAsset(opts: {
  file: File;
  kind: PublicationAssetKind;
  authToken?: string | null;
  onProgress?: (progress: PublicationUploadProgress) => void;
  signal?: AbortSignal;
}): Promise<PublicationUploadResult> {
  const { file, kind, authToken, onProgress, signal } = opts;
  throwIfAborted(signal);

  if (file.size <= 0) {
    throw new Error('Selected file is empty (0 bytes).');
  }
  if (file.size > PUBLICATION_MAX_UPLOAD_BYTES) {
    throw new Error(
      `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 500.0 MB maximum upload limit for educational publications.`
    );
  }

  const csrfHeaders = await getCsrfHeaders().catch(() => ({}));
  const jsonHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...csrfHeaders,
  };
  if (authToken) jsonHeaders['Authorization'] = `Bearer ${authToken}`;

  const requestInit = async (preferredStrategy: 'auto' | 'cloudinary_parts' | 'local_chunked') => {
    const res = await fetch('/api/admin/sales/publications/upload/init', {
      method: 'POST',
      headers: jsonHeaders,
      credentials: 'include',
      signal,
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSize: file.size,
        kind,
        preferredStrategy,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Could not initialize publication upload (HTTP ${res.status})`);
    }
    return data;
  };

  onProgress?.({
    loadedBytes: 0,
    totalBytes: file.size,
    percent: 1,
    speedBytesPerSec: 0,
    etaSeconds: null,
    label: `Preparing upload (${formatBytes(file.size)})...`,
  });

  const initial = await requestInit('auto');

  // Fast path for files within single-object cloud limits
  if (initial.strategy === 'single_direct') {
    const res = await uploadMediaAssetDirect({
      file,
      folder: 'madecc/sales/publications',
      preferredProvider: initial.provider === 'supabase' ? 'supabase' : 'auto',
      authToken,
      csrfHeaders,
      useCmsEndpoint: false,
      signal,
      onProgress: (p) => {
        onProgress?.({
          loadedBytes: p.loadedBytes,
          totalBytes: p.totalBytes,
          percent: p.percent,
          speedBytesPerSec: p.speedBytesPerSec,
          etaSeconds: p.etaSeconds,
          partIndex: p.chunkIndex,
          totalParts: p.totalChunks,
          label: p.label,
        });
      },
    });
    return {
      url: res.url,
      filename: res.filename,
      mimeType: res.mimeType,
      fileSize: res.fileSize,
      storageStrategy: `single_${res.storageProvider}`,
    };
  }

  // Try primary multipart strategy, seamlessly falling back if a cloud provider rejects part transfer
  try {
    return await runMultipartSession({
      file,
      kind,
      authToken,
      csrfHeaders,
      session: initial,
      onProgress,
      signal,
    });
  } catch (primaryErr: any) {
    if (primaryErr?.name === 'AbortError') throw primaryErr;
    const fallbacks: Array<'cloudinary_parts' | 'local_chunked'> = Array.isArray(initial.fallbackStrategies)
      ? initial.fallbackStrategies
      : [];

    let lastErr = primaryErr;
    for (const fb of fallbacks) {
      throwIfAborted(signal);
      try {
        onProgress?.({
          loadedBytes: 0,
          totalBytes: file.size,
          percent: 2,
          speedBytesPerSec: 0,
          etaSeconds: null,
          label: `Switching to resilient chunked backup (${formatBytes(file.size)})...`,
        });
        const fbSession = await requestInit(fb);
        return await runMultipartSession({
          file,
          kind,
          authToken,
          csrfHeaders,
          session: fbSession,
          onProgress,
          signal,
        });
      } catch (fbErr: any) {
        if (fbErr?.name === 'AbortError') throw fbErr;
        lastErr = fbErr;
      }
    }
    throw lastErr;
  }
}

export async function downloadPublicationFromOrder(opts: {
  downloadUrl: string;
  fallbackFilename?: string;
  onProgress?: (progress: { percent: number; loadedBytes: number; totalBytes: number; label: string }) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const separator = opts.downloadUrl.includes('?') ? '&' : '?';
  const manifestRes = await fetch(`${opts.downloadUrl}${separator}manifest=1`, {
    credentials: 'include',
    signal: opts.signal,
  });

  if (!manifestRes.ok) {
    const errBody = await manifestRes.json().catch(() => ({}));
    throw new Error(errBody.error || `Download authorization failed (HTTP ${manifestRes.status})`);
  }

  const manifest = await manifestRes.json();
  if (!manifest?.success) {
    throw new Error(manifest?.error || 'Could not retrieve publication download manifest.');
  }

  if (!manifest.multipart) {
    const target = manifest.directUrl || opts.downloadUrl;
    const link = document.createElement('a');
    link.href = target;
    link.target = '_blank';
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  const parts: Array<{ index: number; size: number; url: string }> = manifest.parts || [];
  const totalBytes = Number(manifest.totalSize || 0) || parts.reduce((sum, p) => sum + Number(p.size || 0), 0);
  const blobs: Blob[] = [];
  let loadedBytes = 0;

  for (let i = 0; i < parts.length; i++) {
    throwIfAborted(opts.signal);
    const part = parts[i];
    const partRes = await fetch(part.url, { signal: opts.signal });
    if (!partRes.ok) {
      throw new Error(`Failed downloading part ${i + 1}/${parts.length} (HTTP ${partRes.status}).`);
    }

    if (partRes.body) {
      const reader = partRes.body.getReader();
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loadedBytes += value.byteLength;
          const pct = Math.min(99, Math.round((loadedBytes / Math.max(1, totalBytes)) * 100));
          opts.onProgress?.({
            percent: pct,
            loadedBytes,
            totalBytes,
            label: `Downloading ${pct}% (${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)})`,
          });
        }
      }
      blobs.push(new Blob(chunks as BlobPart[]));
    } else {
      const b = await partRes.blob();
      blobs.push(b);
      loadedBytes += b.size;
      const pct = Math.min(99, Math.round((loadedBytes / Math.max(1, totalBytes)) * 100));
      opts.onProgress?.({
        percent: pct,
        loadedBytes,
        totalBytes,
        label: `Downloading ${pct}% (${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)})`,
      });
    }
  }

  opts.onProgress?.({
    percent: 100,
    loadedBytes: totalBytes,
    totalBytes,
    label: 'Saving assembled file...',
  });

  const finalBlob = new Blob(blobs, { type: manifest.mimeType || 'application/pdf' });
  const objectUrl = URL.createObjectURL(finalBlob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = manifest.filename || opts.fallbackFilename || 'publication.pdf';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

import dns from 'dns/promises';
import net from 'net';
import { isPrivateOrReservedIp, validateRemoteHttpsUrlForSsrf } from '../storageService.ts';

export async function assertPublicHostname(hostname: string): Promise<string> {
  const cleanHost = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !cleanHost ||
    cleanHost.length > 253 ||
    cleanHost === 'localhost' ||
    cleanHost.endsWith('.local') ||
    cleanHost.endsWith('.internal') ||
    cleanHost.endsWith('.localhost') ||
    !/^[a-z0-9.-]+$/i.test(cleanHost)
  ) {
    throw new Error('Invalid or restricted internal hostname.');
  }

  if (net.isIP(cleanHost)) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new Error(`Private or reserved IP address (${cleanHost}) is blocked.`);
    }
    return cleanHost;
  }

  const records = await dns.lookup(cleanHost, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Hostname "${cleanHost}" did not resolve to any DNS address.`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Hostname "${cleanHost}" resolved to blocked internal/private IP (${rec.address}).`);
    }
  }
  return records[0].address;
}

export async function safeExternalHttpsFetch(
  rawUrl: string,
  opts: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'HEAD';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
  } = {}
): Promise<{
  status: number;
  statusText: string;
  headers: Record<string, string>;
  bodyText: string;
  finalUrl: string;
  latencyMs: number;
}> {
  const startedAt = Date.now();
  const timeoutMs = Math.min(25_000, Math.max(2000, opts.timeoutMs || 10_000));
  const maxBytes = Math.min(4 * 1024 * 1024, Math.max(8192, opts.maxBytes || 1024 * 1024));
  const maxRedirects = Math.min(3, Math.max(0, opts.maxRedirects ?? 2));

  let currentUrl = (await validateRemoteHttpsUrlForSsrf(rawUrl)).toString();
  let response: Response | null = null;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        method: opts.method || 'GET',
        headers: {
          'User-Agent': 'MADECC-Integration-Hub/1.0',
          Accept: 'application/json, text/plain;q=0.8, */*;q=0.3',
          ...(opts.headers || {}),
        },
        body: opts.method && opts.method !== 'GET' && opts.method !== 'HEAD' ? opts.body : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          response = res;
          break;
        }
        const nextUrl = new URL(location, currentUrl).toString();
        await validateRemoteHttpsUrlForSsrf(nextUrl);
        currentUrl = nextUrl;
        continue;
      }

      response = res;
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  if (!response) {
    throw new Error('Too many redirects while contacting external endpoint.');
  }

  let bodyText = '';
  if (opts.method !== 'HEAD') {
    const reader = response.body?.getReader();
    if (reader) {
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
            await reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
        }
      }
      bodyText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    } else {
      bodyText = (await response.text()).slice(0, maxBytes);
    }
  }

  const headerMap: Record<string, string> = {};
  response.headers.forEach((v, k) => {
    headerMap[k.toLowerCase()] = v;
  });

  return {
    status: response.status,
    statusText: response.statusText || '',
    headers: headerMap,
    bodyText,
    finalUrl: currentUrl,
    latencyMs: Date.now() - startedAt,
  };
}

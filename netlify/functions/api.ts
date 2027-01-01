import serverless from 'serverless-http';
import { buildCorsHeadersForOrigin, isOriginAllowed } from '../../src/server/corsOrigins.ts';

interface NetlifyFunctionContext {
  ip?: string;
  requestId?: string;
  params?: Record<string, string>;
  site?: { id?: string; name?: string; url?: string };
}

interface ServerlessHttpV2Response {
  statusCode?: number;
  headers?: Record<string, string | number | boolean | undefined>;
  multiValueHeaders?: Record<string, string[] | undefined>;
  cookies?: string[];
  body?: string;
  isBase64Encoded?: boolean;
}

const BINARY_MIME_TYPES = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/epub+zip',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.*',
  'application/vnd.oasis.opendocument.*',
  'application/zip',
  'application/x-zip-compressed',
  'application/gzip',
  'application/x-gzip',
  'application/x-tar',
  'application/x-bzip2',
  'application/x-7z-compressed',
  'application/vnd.rar',
  'application/x-rar-compressed',
  'application/pgp-encrypted',
  'application/pgp-signature',
  'application/octet-stream',
  'multipart/form-data',
];

const NULL_BODY_STATUSES = new Set([204, 205, 304]);
const SKIPPED_RESPONSE_HEADERS = new Set([
  'access-control-allow-origin',
  'access-control-allow-credentials',
  'transfer-encoding',
  'content-length',
]);

let envHydrated = false;
let cachedHandler: ((event: any, context: any) => Promise<ServerlessHttpV2Response>) | null = null;
let handlerPromise: Promise<(event: any, context: any) => Promise<ServerlessHttpV2Response>> | null = null;

/**
 * Ensures runtime flag and any Netlify Functions v2 environment variables
 * exposed via globalThis.Netlify.env are available on process.env before
 * database pools or server modules initialize.
 */
function hydrateRuntimeEnv(): void {
  if (envHydrated) return;
  process.env.NETLIFY = 'true';
  try {
    const netlifyEnv = (globalThis as { Netlify?: { env?: { toObject?: () => Record<string, string> } } }).Netlify?.env;
    if (netlifyEnv && typeof netlifyEnv.toObject === 'function') {
      const entries = netlifyEnv.toObject();
      for (const [key, value] of Object.entries(entries)) {
        if (typeof value === 'string' && process.env[key] === undefined) {
          process.env[key] = value;
        }
      }
    }
  } catch {
    // Non-fatal: runtime already exposes environment variables on process.env
  }
  envHydrated = true;
}

async function getServerlessHandler() {
  if (cachedHandler) return cachedHandler;
  if (!handlerPromise) {
    handlerPromise = (async () => {
      hydrateRuntimeEnv();
      const { getApp } = await import('../../src/server/app.ts');
      const app = await getApp();
      const wrapped = serverless(app, { binary: BINARY_MIME_TYPES }) as unknown as (
        event: any,
        context: any
      ) => Promise<ServerlessHttpV2Response>;
      cachedHandler = wrapped;
      return wrapped;
    })().catch((err) => {
      handlerPromise = null;
      throw err;
    });
  }
  return handlerPromise;
}

function normalizeApiPath(rawPathname: string): string {
  const pathname = rawPathname || '/api';
  const isDirectDiscoveryOrUpload = (p: string) =>
    p.startsWith('/api') ||
    p.startsWith('/uploads') ||
    p === '/sitemap.xml' ||
    p === '/robots.txt' ||
    p === '/llms.txt' ||
    p === '/ads.txt' ||
    p === '/ai-catalog.json';

  if (pathname.startsWith('/.netlify/functions/api')) {
    const remainder = pathname.slice('/.netlify/functions/api'.length) || '/';
    if (isDirectDiscoveryOrUpload(remainder)) {
      return remainder;
    }
    return `/api${remainder === '/' ? '' : remainder}`;
  }
  if (!isDirectDiscoveryOrUpload(pathname)) {
    return `/api${pathname.startsWith('/') ? '' : '/'}${pathname}`;
  }
  return pathname;
}

function applyStrictCorsHeaders(headers: Headers, origin?: string): void {
  headers.delete('access-control-allow-origin');
  headers.delete('access-control-allow-credentials');
  headers.set('vary', 'Origin');
  if (origin && isOriginAllowed(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-credentials', 'true');
  }
}

/**
 * Native Netlify Functions v2 handler (Web Request / Response API).
 * Migrated off legacy AWS Lambda compatibility mode (`export const handler`)
 * so the function uses Netlify's current runtime without the legacy 4KB
 * AWS Lambda environment variable ceiling.
 */
export default async function apiHandler(
  req: Request,
  context: NetlifyFunctionContext = {}
): Promise<Response> {
  hydrateRuntimeEnv();

  const method = (req.method || 'GET').toUpperCase();
  const origin = req.headers.get('origin') || undefined;

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeadersForOrigin(origin),
    });
  }

  try {
    const url = new URL(req.url);
    const normalizedPath = normalizeApiPath(url.pathname);
    const rawQueryString = url.search.startsWith('?') ? url.search.slice(1) : '';

    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    if (!headers.host && url.host) {
      headers.host = url.host;
    }
    if (!headers['x-forwarded-proto']) {
      headers['x-forwarded-proto'] = url.protocol.replace(':', '') || 'https';
    }
    const clientIp =
      context?.ip ||
      headers['x-nf-client-connection-ip'] ||
      headers['x-forwarded-for']?.split(',')[0]?.trim() ||
      '127.0.0.1';
    if (!headers['x-forwarded-for']) {
      headers['x-forwarded-for'] = clientIp;
    }

    const cookieHeader = headers.cookie || '';
    const cookies = cookieHeader
      ? cookieHeader
          .split(';')
          .map((part) => part.trim())
          .filter(Boolean)
      : [];

    let body: Buffer | string = '';
    if (method !== 'GET' && method !== 'HEAD') {
      const arrayBuf = await req.arrayBuffer();
      if (arrayBuf.byteLength > 0) {
        body = Buffer.from(arrayBuf);
      }
    }

    const lambdaV2Event = {
      version: '2.0',
      routeKey: '$default',
      rawPath: normalizedPath,
      rawQueryString,
      cookies,
      headers,
      queryStringParameters: Object.fromEntries(url.searchParams.entries()),
      requestContext: {
        accountId: 'netlify',
        apiId: 'madecc-api',
        domainName: url.hostname,
        domainPrefix: url.hostname.split('.')[0] || 'api',
        http: {
          method,
          path: normalizedPath,
          protocol: 'HTTP/1.1',
          sourceIp: clientIp,
          userAgent: headers['user-agent'] || '',
        },
        requestId: context?.requestId || headers['x-nf-request-id'] || '',
        routeKey: '$default',
        stage: '$default',
        time: new Date().toUTCString(),
        timeEpoch: Date.now(),
      },
      body,
      isBase64Encoded: false,
    };

    const handler = await getServerlessHandler();
    const result = await handler(lambdaV2Event, {
      callbackWaitsForEmptyEventLoop: false,
      awsRequestId: context?.requestId || '',
    });

    const status = Number(result?.statusCode) || 200;
    const responseHeaders = new Headers();

    if (result?.headers) {
      for (const [key, value] of Object.entries(result.headers)) {
        if (value === undefined) continue;
        const lower = key.toLowerCase();
        if (SKIPPED_RESPONSE_HEADERS.has(lower)) continue;
        if (lower === 'set-cookie') {
          responseHeaders.append('set-cookie', String(value));
        } else {
          responseHeaders.set(key, String(value));
        }
      }
    }

    if (Array.isArray(result?.cookies)) {
      for (const cookie of result.cookies) {
        if (cookie) responseHeaders.append('set-cookie', cookie);
      }
    }

    if (result?.multiValueHeaders) {
      for (const [key, values] of Object.entries(result.multiValueHeaders)) {
        if (!Array.isArray(values)) continue;
        const lower = key.toLowerCase();
        if (SKIPPED_RESPONSE_HEADERS.has(lower)) continue;
        for (const val of values) {
          responseHeaders.append(key, String(val));
        }
      }
    }

    applyStrictCorsHeaders(responseHeaders, origin);

    if (normalizedPath.startsWith('/api') && !responseHeaders.has('cache-control')) {
      responseHeaders.set('cache-control', 'no-store, max-age=0');
      responseHeaders.set('pragma', 'no-cache');
    }

    if (NULL_BODY_STATUSES.has(status) || method === 'HEAD') {
      return new Response(null, { status, headers: responseHeaders });
    }

    if (result?.isBase64Encoded) {
      const bytes = Buffer.from(result.body || '', 'base64');
      return new Response(new Uint8Array(bytes), { status, headers: responseHeaders });
    }

    return new Response(result?.body ?? '', { status, headers: responseHeaders });
  } catch (err: any) {
    console.error('[NETLIFY_FUNCTION_FATAL_ERROR]', err);
    const errorHeaders = new Headers({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      ...buildCorsHeadersForOrigin(origin),
    });
    return new Response(
      JSON.stringify({
        success: false,
        error: 'SERVERLESS_FUNCTION_ERROR',
        message: 'Internal Server Error',
      }),
      { status: 500, headers: errorHeaders }
    );
  }
}

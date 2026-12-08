process.env.NETLIFY = 'true';
import serverless from 'serverless-http';
import { getApp } from '../../src/server/app.ts';
import { buildCorsHeadersForOrigin, isOriginAllowed } from '../../src/server/corsOrigins.ts';

// Modern Netlify Functions format (default export taking a Web Request).
// Unlike the legacy Lambda-compatibility `handler` export, this format is not
// subject to the AWS Lambda 4KB environment-variable limit.

let cachedHandler: any;

const getHandler = async () => {
  if (!cachedHandler) {
    const app = await getApp();
    cachedHandler = serverless(app, {
      binary: [
        'image/*',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/octet-stream',
        'multipart/form-data'
      ]
    });
  }
  return cachedHandler;
};

// Normalize paths so Express routes defined with /api/* receive /api/*.
// Netlify rewrites /api/* to /.netlify/functions/api/:splat
const normalizePath = (path: string) => {
  if (path.startsWith('/.netlify/functions/api')) {
    const remainder = path.replace(/^\/\.netlify\/functions\/api/, '');
    return remainder.startsWith('/api') ? remainder : `/api${remainder || ''}`;
  }
  if (!path.startsWith('/api') && !path.startsWith('/uploads')) {
    return `/api${path.startsWith('/') ? '' : '/'}${path}`;
  }
  return path;
};

const applyCors = (headers: Headers, origin?: string) => {
  headers.delete('Access-Control-Allow-Origin');
  headers.delete('Access-Control-Allow-Credentials');
  headers.set('Vary', 'Origin');
  if (origin && isOriginAllowed(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
};

export default async (req: Request, context: any) => {
  const origin = req.headers.get('origin') || undefined;
  const corsHeaders = buildCorsHeadersForOrigin(origin);

  // Handle CORS OPTIONS preflight requests immediately
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders as any });
  }

  try {
    const url = new URL(req.url);
    const path = normalizePath(url.pathname);

    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
      headers[key] = value;
    });

    const multiValueQueryStringParameters: Record<string, string[]> = {};
    url.searchParams.forEach((value, key) => {
      (multiValueQueryStringParameters[key] ||= []).push(value);
    });

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const bodyBuffer = hasBody ? Buffer.from(await req.arrayBuffer()) : Buffer.alloc(0);

    // Build an API Gateway v1-style event for the Express adapter
    const event = {
      httpMethod: req.method,
      path,
      rawUrl: `${url.origin}${path}${url.search}`,
      headers,
      queryStringParameters: null,
      multiValueQueryStringParameters,
      body: bodyBuffer.toString('base64'),
      isBase64Encoded: true,
      requestContext: {
        identity: { sourceIp: context?.ip || headers['x-nf-client-connection-ip'] || '' },
        requestId: context?.requestId,
      },
    };

    const handler = await getHandler();
    const result = await handler(event, {});

    const responseHeaders = new Headers();
    for (const [key, value] of Object.entries(result?.headers || {})) {
      if (value !== undefined && value !== null) responseHeaders.set(key, String(value));
    }
    for (const [key, values] of Object.entries(result?.multiValueHeaders || {})) {
      responseHeaders.delete(key);
      for (const value of values as any[]) responseHeaders.append(key, String(value));
    }
    applyCors(responseHeaders, origin);

    const status = result?.statusCode || 200;
    const noBody = status === 204 || status === 304 || req.method === 'HEAD';
    const body = noBody
      ? null
      : result?.isBase64Encoded
        ? Buffer.from(result.body || '', 'base64')
        : result?.body ?? '';

    return new Response(body as any, { status, headers: responseHeaders });
  } catch (err: any) {
    console.error('[NETLIFY_FUNCTION_FATAL_ERROR]', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'SERVERLESS_FUNCTION_ERROR',
        message: err.message || 'Internal Server Error'
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...(corsHeaders as any) },
      }
    );
  }
};

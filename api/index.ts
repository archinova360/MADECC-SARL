import serverless from 'serverless-http';
import { getApp } from '../src/server/app.ts';

export const config = {
  api: {
    bodyParser: false,
  },
};

const ALLOWED_DISCOVERY_PATHS = new Set([
  '/sitemap.xml',
  '/robots.txt',
  '/llms.txt',
  '/ads.txt',
  '/ai-catalog.json',
]);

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

let cachedHandler: any;
let handlerPromise: Promise<any> | null = null;

async function getHandler() {
  if (cachedHandler) return cachedHandler;
  if (!handlerPromise) {
    handlerPromise = (async () => {
      process.env.VERCEL = process.env.VERCEL || '1';
      const app = await getApp();
      const wrapped = serverless(app, { binary: BINARY_MIME_TYPES });
      cachedHandler = wrapped;
      return wrapped;
    })().catch((err) => {
      handlerPromise = null;
      throw err;
    });
  }
  return handlerPromise;
}

export default async function handler(req: any, res: any) {
  process.env.VERCEL = process.env.VERCEL || '1';

  if (req && typeof req.url === 'string') {
    try {
      const parsed = new URL(req.url, 'https://madeccgroup.online');
      const rewrittenPath = parsed.searchParams.get('__path');
      if (rewrittenPath && ALLOWED_DISCOVERY_PATHS.has(rewrittenPath)) {
        req.url = rewrittenPath;
      }
    } catch {
      // Keep original req.url if URL parsing fails
    }
  }

  try {
    const fn = await getHandler();
    return await fn(req, res);
  } catch (err: any) {
    console.error('[VERCEL_FUNCTION_FATAL_ERROR]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          error: 'SERVERLESS_FUNCTION_ERROR',
          message: err?.message || 'Internal Server Error',
        })
      );
    }
  }
}

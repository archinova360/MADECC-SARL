import type { IncomingMessage, ServerResponse } from 'node:http';
import { getApp } from './app.ts';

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

const REWRITE_ENTRY_PATHS = new Set([
  '/api',
  '/api/',
  '/api/index',
  '/api/index.cjs',
  '/api/index.js',
]);

function isSafeRestoredPath(candidate: string): boolean {
  if (!candidate || typeof candidate !== 'string') return false;
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) return false;
  const pathOnly = candidate.split('?')[0];
  if (pathOnly.includes('..') || pathOnly.includes('%2e') || pathOnly.includes('%2E')) return false;
  if (ALLOWED_DISCOVERY_PATHS.has(pathOnly)) return true;
  if (
    pathOnly.startsWith('/api/') &&
    pathOnly.length > 5 &&
    !REWRITE_ENTRY_PATHS.has(pathOnly)
  ) {
    return true;
  }
  if (pathOnly.startsWith('/uploads/') && pathOnly.length > 9) return true;
  return false;
}

let cachedApp: any;
let appPromise: Promise<any> | null = null;

async function getCachedApp() {
  if (cachedApp) return cachedApp;
  if (!appPromise) {
    appPromise = (async () => {
      process.env.VERCEL = process.env.VERCEL || '1';
      const app = await getApp();
      cachedApp = app;
      return app;
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage & { url?: string }, res: ServerResponse) {
  process.env.VERCEL = process.env.VERCEL || '1';

  if (req && typeof req.url === 'string') {
    try {
      const parsed = new URL(req.url, 'https://madeccgroup.online');
      const rewrittenPath = parsed.searchParams.get('__path');
      if (rewrittenPath && isSafeRestoredPath(rewrittenPath)) {
        const cleanPath = rewrittenPath.split('?')[0];
        parsed.searchParams.delete('__path');
        const remainingQuery = parsed.searchParams.toString();
        req.url = cleanPath + (remainingQuery ? `?${remainingQuery}` : '');
      } else if (REWRITE_ENTRY_PATHS.has(parsed.pathname)) {
        const hdr = req.headers || {};
        const candidate = [
          hdr['x-vercel-original-path'],
          hdr['x-forwarded-uri'],
          hdr['x-invoke-path'],
          hdr['x-original-url'],
        ].find((v) => typeof v === 'string' && isSafeRestoredPath(v)) as string | undefined;
        if (candidate) {
          req.url = candidate;
        }
      }
    } catch {
      // Keep original req.url if URL parsing fails
    }
  }

  try {
    const app = await getCachedApp();
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        res.off('finish', done);
        res.off('close', done);
        res.off('error', onError);
        resolve();
      };
      const onError = (err: unknown) => {
        res.off('finish', done);
        res.off('close', done);
        res.off('error', onError);
        reject(err);
      };

      if (res.writableEnded || res.destroyed) {
        resolve();
        return;
      }

      res.once('finish', done);
      res.once('close', done);
      res.once('error', onError);

      try {
        app(req, res, (err: any) => {
          if (err) onError(err);
          else if (res.writableEnded || res.headersSent) done();
        });
      } catch (err) {
        onError(err);
      }
    });
  } catch (err: any) {
    console.error('[VERCEL_FUNCTION_FATAL_ERROR]', err);
    if (!res.headersSent && !res.writableEnded) {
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

import dns from 'dns/promises';
import net from 'net';
import tls from 'tls';
import { pool, getOrInitPool } from '../../db/index.ts';
import { getUploadCapabilities } from '../storageService.ts';
import { computeContentHash, signHmacRequest } from './cryptoHelper.ts';
import { assertPublicHostname, safeExternalHttpsFetch } from './ssrfGuard.ts';
import type {
  ConnectionTestOutcome,
  FieldMappingRule,
  StoredIntegrationRow,
} from './types.ts';

function normalizeBaseUrl(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function safeJsonParse(text: string): any {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function looksLikeSharedHostingChallenge(status: number, headers: Record<string, string>, bodyText: string): boolean {
  const ct = (headers['content-type'] || '').toLowerCase();
  const sample = (bodyText || '').slice(0, 4096).toLowerCase();
  if (
    sample.includes('/aes.js') ||
    sample.includes('slowaes.decrypt') ||
    sample.includes('document.cookie="__test=') ||
    sample.includes('__test=') && sample.includes('tohex') ||
    sample.includes('cf-browser-verification') ||
    sample.includes('just a moment...') ||
    sample.includes('enable javascript and cookies to continue')
  ) {
    return true;
  }
  if (ct.includes('text/html') && (status === 200 || status === 403 || status === 503) && sample.includes('<script') && !sample.trim().startsWith('{')) {
    return true;
  }
  return false;
}

function sanitizeHeaderName(raw: string, fallback = 'X-API-Key'): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned || !/^[A-Za-z0-9-]{2,64}$/.test(cleaned)) return fallback;
  const lower = cleaned.toLowerCase();
  if (lower === 'host' || lower === 'content-length' || lower === 'transfer-encoding' || lower === 'connection') {
    return fallback;
  }
  return cleaned;
}

function buildAuthHeaders(
  row: StoredIntegrationRow,
  creds: Record<string, string>,
  opts: { method: string; action: string; body?: string }
): { headers: Record<string, string>; hasCredentials: boolean } {
  const headers: Record<string, string> = {};
  const method = row.authMethod;

  if (method === 'app_password' || method === 'basic') {
    const username = (creds.username || '').trim();
    const secret = (creds.appPassword || creds.password || '').trim();
    if (username && secret) {
      const encoded = Buffer.from(`${username}:${secret}`, 'utf8').toString('base64');
      headers['Authorization'] = `Basic ${encoded}`;
      return { headers, hasCredentials: true };
    }
    return { headers, hasCredentials: false };
  }

  if (method === 'oauth_bearer') {
    const token = (creds.token || creds.bearerToken || creds.apiKey || '').trim();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      return { headers, hasCredentials: true };
    }
    return { headers, hasCredentials: false };
  }

  if (method === 'api_key') {
    const apiKey = (creds.apiKey || creds.token || '').trim();
    if (apiKey) {
      const headerName = sanitizeHeaderName(creds.apiKeyHeader || row.config?.apiKeyHeader || 'X-API-Key');
      headers[headerName] = apiKey;
      return { headers, hasCredentials: true };
    }
    return { headers, hasCredentials: false };
  }

  if (method === 'hmac_signature') {
    const secret = (creds.sharedSecret || creds.hmacSecret || '').trim();
    if (secret) {
      const signed = signHmacRequest({
        secret,
        method: opts.method,
        action: opts.action,
        body: opts.body || '',
      });
      headers['X-MADECC-Timestamp'] = signed.timestamp;
      headers['X-MADECC-Nonce'] = signed.nonce;
      headers['X-MADECC-Signature'] = signed.signature;
      headers['X-MADECC-Body-Hash'] = signed.bodyHash;
      return { headers, hasCredentials: true };
    }
    return { headers, hasCredentials: false };
  }

  return { headers, hasCredentials: method === 'provider_env' || method === 'manual' };
}

function appendQueryParam(baseUrl: string, key: string, value: string): string {
  const u = new URL(baseUrl);
  u.searchParams.set(key, value);
  return u.toString();
}

function parseMysqlTarget(row: StoredIntegrationRow, creds: Record<string, string>): { host: string; port: number; database?: string } {
  const uri = (creds.connectionUri || '').trim();
  if (uri && /^mysqls?:\/\//i.test(uri)) {
    const u = new URL(uri);
    return {
      host: u.hostname,
      port: u.port ? Number(u.port) : 3306,
      database: u.pathname ? u.pathname.replace(/^\//, '') : undefined,
    };
  }
  const cfgHost = String(row.config?.host || '').trim();
  const cfgPort = Number(row.config?.port || 3306);
  if (cfgHost) {
    return {
      host: cfgHost,
      port: Number.isFinite(cfgPort) && cfgPort > 0 && cfgPort < 65536 ? cfgPort : 3306,
      database: row.config?.database ? String(row.config.database) : undefined,
    };
  }
  const rawBase = String(row.baseUrl || '').trim();
  if (rawBase) {
    try {
      const withScheme = rawBase.includes('://') ? rawBase : `mysql://${rawBase}`;
      const u = new URL(withScheme);
      return {
        host: u.hostname,
        port: u.port ? Number(u.port) : 3306,
        database: u.pathname ? u.pathname.replace(/^\//, '') : undefined,
      };
    } catch {
      const [h, p] = rawBase.split(':');
      return { host: h.trim(), port: p ? Number(p) || 3306 : 3306 };
    }
  }
  return { host: '', port: 3306 };
}

async function probeMysqlTcpGreeting(
  resolvedIp: string,
  port: number,
  timeoutMs = 5000
): Promise<{ protocolVersion: number; serverVersion: string; latencyMs: number }> {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: resolvedIp, port });
    const chunks: Buffer[] = [];
    let settled = false;

    const finish = (err: Error | null, result?: { protocolVersion: number; serverVersion: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve({ ...(result as any), latencyMs: Date.now() - startedAt });
    };

    const timer = setTimeout(() => {
      const err: any = new Error(`TCP connection timed out after ${timeoutMs} ms.`);
      err.code = 'ETIMEDOUT';
      finish(err);
    }, timeoutMs);

    socket.on('error', (err) => finish(err));

    socket.on('data', (chunk) => {
      chunks.push(Buffer.from(chunk));
      const buf = Buffer.concat(chunks);
      if (buf.length < 6) return;
      const payloadLen = buf[0] | (buf[1] << 8) | (buf[2] << 16);
      const protocolVersion = buf[4];
      if (protocolVersion === 0xff) {
        // MySQL ERR packet during initial handshake (e.g. Host not allowed to connect)
        const errCode = buf.length >= 7 ? buf.readUInt16LE(5) : 0;
        const msg = buf.subarray(7, Math.min(buf.length, 4 + payloadLen)).toString('utf8').replace(/[^\x20-\x7e]/g, ' ').trim();
        const err: any = new Error(`MySQL server refused host (${errCode}): ${msg || 'Access denied for remote host'}`);
        err.code = 'MYSQL_ERR_PACKET';
        finish(err);
        return;
      }
      if (protocolVersion !== 10 && protocolVersion !== 9) {
        const err: any = new Error(`Port ${port} responded, but not with a MySQL/MariaDB handshake (byte 0x${protocolVersion.toString(16)}).`);
        err.code = 'NOT_MYSQL';
        finish(err);
        return;
      }
      const zeroIdx = buf.indexOf(0, 5);
      if (zeroIdx === -1) {
        if (buf.length > 256) {
          finish(new Error('Invalid MySQL greeting packet (missing version terminator).'));
        }
        return;
      }
      const serverVersion = buf.subarray(5, zeroIdx).toString('ascii').replace(/[^\x20-\x7e]/g, '');
      finish(null, { protocolVersion, serverVersion });
    });

    socket.on('end', () => {
      if (!settled) {
        finish(new Error('Remote server closed the TCP connection before sending a MySQL greeting packet.'));
      }
    });
  });
}

export async function testIntegrationConnection(
  row: StoredIntegrationRow,
  creds: Record<string, string>
): Promise<ConnectionTestOutcome> {
  const startedAt = Date.now();
  const baseUrl = normalizeBaseUrl(row.baseUrl);

  try {
    switch (row.adapterType) {
      case 'wordpress_rest': {
        if (!baseUrl) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'WordPress site HTTPS URL is required before running a live connection test.',
          };
        }
        const rootRes = await safeExternalHttpsFetch(`${baseUrl}/wp-json/`, { method: 'GET', timeoutMs: 10_000 });
        if (looksLikeSharedHostingChallenge(rootRes.status, rootRes.headers, rootRes.bodyText)) {
          return {
            ok: false,
            status: 'restricted',
            httpStatus: rootRes.status,
            latencyMs: rootRes.latencyMs,
            message: 'The WordPress host returned an automated JavaScript/bot challenge instead of REST JSON.',
            limitations: ['Shared hosting firewall or InfinityFree JS challenge blocked automated REST calls. Use the downloadable export package for manual import.'],
          };
        }
        const rootJson = safeJsonParse(rootRes.bodyText);
        if (rootRes.status < 200 || rootRes.status >= 300 || !rootJson || typeof rootJson !== 'object') {
          return {
            ok: false,
            status: 'error',
            httpStatus: rootRes.status,
            latencyMs: rootRes.latencyMs,
            message: `WordPress REST root /wp-json/ returned HTTP ${rootRes.status}. Verify the URL and ensure REST API v2 is enabled.`,
          };
        }

        const namespaces: string[] = Array.isArray(rootJson.namespaces) ? rootJson.namespaces.slice(0, 20) : [];
        const hasWpV2 = namespaces.includes('wp/v2');
        const { headers, hasCredentials } = buildAuthHeaders(row, creds, { method: 'GET', action: 'users_me' });

        if (!hasCredentials) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            httpStatus: rootRes.status,
            latencyMs: rootRes.latencyMs,
            message: `Public WordPress REST API reached (${rootJson.name || baseUrl}), but Application Password or OAuth credentials are not saved yet.`,
            detectedVersion: hasWpV2 ? 'WordPress REST API v2' : 'WordPress REST API',
            capabilities: namespaces,
            details: { siteName: rootJson.name || null, gmtOffset: rootJson.gmt_offset ?? null, authenticated: false },
          };
        }

        const meRes = await safeExternalHttpsFetch(`${baseUrl}/wp-json/wp/v2/users/me?context=edit`, {
          method: 'GET',
          headers,
          timeoutMs: 10_000,
        });
        const meJson = safeJsonParse(meRes.bodyText);
        if (meRes.status >= 200 && meRes.status < 300 && meJson?.id) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: meRes.status,
            latencyMs: rootRes.latencyMs + meRes.latencyMs,
            message: `Authenticated with WordPress site "${rootJson.name || baseUrl}" as ${meJson.name || meJson.slug || `user #${meJson.id}`}.`,
            detectedVersion: hasWpV2 ? 'WordPress REST API v2' : 'WordPress REST API',
            capabilities: namespaces,
            details: {
              siteName: rootJson.name || null,
              siteDescription: rootJson.description || null,
              authenticatedUser: meJson.name || meJson.slug || null,
              roles: Array.isArray(meJson.roles) ? meJson.roles : [],
            },
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: meRes.status,
          latencyMs: rootRes.latencyMs + meRes.latencyMs,
          message: `WordPress REST authentication failed with HTTP ${meRes.status}${meJson?.message ? `: ${String(meJson.message).slice(0, 180)}` : ''}.`,
          details: { siteName: rootJson.name || null, wpErrorCode: meJson?.code || null },
        };
      }

      case 'wordpress_plugin': {
        if (!baseUrl) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'WordPress site HTTPS URL is required. Install madecc-wp-connector.php first.',
          };
        }
        const { headers, hasCredentials } = buildAuthHeaders(row, creds, { method: 'GET', action: 'status', body: '' });
        if (!hasCredentials) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Shared HMAC secret (or WordPress Application Password) is required to authenticate with the MADECC Connector Plugin.',
          };
        }
        const statusRes = await safeExternalHttpsFetch(`${baseUrl}/wp-json/madecc-connector/v1/status`, {
          method: 'GET',
          headers,
          timeoutMs: 10_000,
        });
        if (looksLikeSharedHostingChallenge(statusRes.status, statusRes.headers, statusRes.bodyText)) {
          return {
            ok: false,
            status: 'restricted',
            httpStatus: statusRes.status,
            latencyMs: statusRes.latencyMs,
            message: 'Shared hosting JavaScript/bot challenge blocked direct requests to the WordPress Connector Plugin.',
            limitations: ['Use the WordPress Gutenberg JSON or Portable Sync package export for manual import.'],
          };
        }
        const statusJson = safeJsonParse(statusRes.bodyText);
        if (statusRes.status >= 200 && statusRes.status < 300 && statusJson?.ok) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: statusRes.status,
            latencyMs: statusRes.latencyMs,
            message: `MADECC WordPress Connector v${statusJson.plugin_version || '1.0'} verified on "${statusJson.site_name || baseUrl}".`,
            detectedVersion: `WP ${statusJson.wp_version || '?'} / PHP ${statusJson.php_version || '?'}`,
            capabilities: Array.isArray(statusJson.capabilities) ? statusJson.capabilities : ['status', 'schema', 'menus', 'content', 'sync-push'],
            details: statusJson,
          };
        }
        if (statusRes.status === 404) {
          return {
            ok: false,
            status: 'error',
            httpStatus: 404,
            latencyMs: statusRes.latencyMs,
            message: 'Connector endpoint /wp-json/madecc-connector/v1/status returned 404. Upload and activate madecc-wp-connector.php in WordPress first.',
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: statusRes.status,
          latencyMs: statusRes.latencyMs,
          message: `WordPress Connector returned HTTP ${statusRes.status}${statusJson?.message ? `: ${String(statusJson.message).slice(0, 180)}` : ''}.`,
        };
      }

      case 'php_bridge': {
        if (row.authMethod === 'manual') {
          return {
            ok: false,
            status: 'restricted',
            latencyMs: Date.now() - startedAt,
            message: 'Configured for manual package import/export mode (no live bridge endpoint required).',
            limitations: ['Download madecc-php-bridge.php or export HTML/PHP/JSON packages from the Visual Builder to upload via FTP/File Manager.'],
          };
        }
        if (!baseUrl) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Enter the HTTPS URL where madecc-php-bridge.php is uploaded (e.g. https://site.example/madecc-php-bridge.php).',
          };
        }
        const { headers, hasCredentials } = buildAuthHeaders(row, creds, { method: 'GET', action: 'health', body: '' });
        if (!hasCredentials) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Shared HMAC secret is required to communicate securely with madecc-php-bridge.php.',
          };
        }
        const probeUrl = appendQueryParam(baseUrl, 'action', 'health');
        const res = await safeExternalHttpsFetch(probeUrl, { method: 'GET', headers, timeoutMs: 12_000 });
        if (looksLikeSharedHostingChallenge(res.status, res.headers, res.bodyText)) {
          return {
            ok: false,
            status: 'restricted',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: 'Shared hosting anti-bot JavaScript challenge detected (common on InfinityFree free tier). Direct API sync is blocked by the host.',
            limitations: [
              'Remote server returned an HTML/JS browser challenge (aes.js / __test) instead of JSON.',
              'Switch this integration to manual package mode or upload standalone HTML/PHP/JSON export bundles via InfinityFree File Manager / FTP.',
            ],
          };
        }
        const json = safeJsonParse(res.bodyText);
        if (res.status >= 200 && res.status < 300 && json?.ok) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: `PHP Bridge v${json.bridge_version || '1.0'} verified (PHP ${json.php_version || '?'}${json.db_connected ? ', MySQL connected' : ', database optional/not bound'}).`,
            detectedVersion: `PHP ${json.php_version || 'unknown'}`,
            capabilities: Array.isArray(json.capabilities) ? json.capabilities : ['health', 'export_package', 'import_package'],
            limitations: json.db_connected ? [] : ['MySQL PDO credentials are not yet configured inside madecc-php-bridge.php; file/export actions remain available.'],
            details: {
              phpVersion: json.php_version || null,
              dbConnected: Boolean(json.db_connected),
              dbVersion: json.db_version || null,
              maxExecutionTime: json.max_execution_time ?? null,
              uploadMaxFilesize: json.upload_max_filesize || null,
            },
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: res.status,
          latencyMs: res.latencyMs,
          message: `PHP Bridge returned HTTP ${res.status}${json?.error ? `: ${String(json.error).slice(0, 180)}` : '. Verify the shared HMAC secret and uploaded script path.'}`,
        };
      }

      case 'mysql_mariadb': {
        const target = parseMysqlTarget(row, creds);
        if (!target.host) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'MySQL/MariaDB public hostname and port are required to run a remote handshake probe.',
          };
        }
        const resolvedIp = await assertPublicHostname(target.host);
        try {
          const handshake = await probeMysqlTcpGreeting(resolvedIp, target.port, 5000);
          return {
            ok: true,
            status: 'connected',
            latencyMs: handshake.latencyMs,
            message: `Remote MySQL/MariaDB port ${target.port} reached (${handshake.serverVersion}).`,
            detectedVersion: handshake.serverVersion,
            capabilities: ['tcp_handshake_verified', 'dialect_translation'],
            limitations: [
              'Handshake confirms remote reachability and engine version without altering tables.',
              'MADECC central data remains in Neon PostgreSQL; use the Database Mapper or paired PHP Bridge for controlled schema/data exchange.',
            ],
            details: { host: target.host, resolvedIp, port: target.port, protocolVersion: handshake.protocolVersion, database: target.database || null },
          };
        } catch (tcpErr: any) {
          const code = String(tcpErr?.code || '');
          const isHostBlocked =
            code === 'ECONNREFUSED' ||
            code === 'ETIMEDOUT' ||
            code === 'EHOSTUNREACH' ||
            code === 'ENETUNREACH' ||
            code === 'MYSQL_ERR_PACKET';
          return {
            ok: false,
            status: isHostBlocked ? 'restricted' : 'error',
            latencyMs: Date.now() - startedAt,
            message: isHostBlocked
              ? `Direct remote MySQL access to ${target.host}:${target.port} is blocked or unreachable (${code || tcpErr.message}).`
              : `MySQL probe error: ${tcpErr.message}`,
            limitations: isHostBlocked
              ? [
                  'Most shared hosts (including InfinityFree and standard cPanel plans) restrict MySQL to localhost only.',
                  'Deploy madecc-php-bridge.php on the same hosting account so PHP connects to MySQL locally over 127.0.0.1 and exposes HMAC-signed HTTPS endpoints.',
                ]
              : [],
          };
        }
      }

      case 'neon_postgres': {
        const activePool = pool || getOrInitPool();
        if (!activePool) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'DATABASE_URL is not configured in the current runtime environment.',
          };
        }
        const info = await activePool.query(
          `SELECT version() AS ver, current_database() AS db_name, pg_size_pretty(pg_database_size(current_database())) AS db_size`
        );
        const tablesRes = await activePool.query(
          `SELECT count(*)::int AS table_count FROM information_schema.tables WHERE table_schema = 'public'`
        );
        const r = info.rows[0] || {};
        const shortVer = String(r.ver || 'PostgreSQL').split(',')[0];
        return {
          ok: true,
          status: 'connected',
          latencyMs: Date.now() - startedAt,
          message: `Central Neon PostgreSQL database "${r.db_name || 'default'}" verified (${tablesRes.rows[0]?.table_count ?? 0} public tables, ${r.db_size || '?'}).`,
          detectedVersion: shortVer,
          capabilities: ['primary_authoritative_db', 'drizzle_orm', 'schema_inspection', 'read_only_browse'],
          details: {
            database: r.db_name || null,
            size: r.db_size || null,
            publicTableCount: tablesRes.rows[0]?.table_count ?? 0,
          },
        };
      }

      case 'supabase': {
        const customUrl = baseUrl;
        const customKey = (creds.apiKey || creds.serviceRoleKey || creds.token || '').trim();
        if (row.authMethod === 'api_key' && customUrl && customKey) {
          const res = await safeExternalHttpsFetch(`${customUrl}/storage/v1/bucket`, {
            method: 'GET',
            headers: { apikey: customKey, Authorization: `Bearer ${customKey}` },
            timeoutMs: 10_000,
          });
          const buckets = safeJsonParse(res.bodyText);
          if (res.status >= 200 && res.status < 300 && Array.isArray(buckets)) {
            return {
              ok: true,
              status: 'connected',
              httpStatus: res.status,
              latencyMs: res.latencyMs,
              message: `Secondary Supabase project verified (${buckets.length} storage bucket${buckets.length === 1 ? '' : 's'}).`,
              capabilities: ['storage_buckets', 'tus_resumable'],
              details: { buckets: buckets.map((b: any) => ({ name: b.name, public: Boolean(b.public) })).slice(0, 20) },
            };
          }
          return {
            ok: false,
            status: 'error',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: `Supabase Storage API returned HTTP ${res.status}. Verify project URL and service role key.`,
          };
        }

        const caps = await getUploadCapabilities(true);
        const sb = caps.supabase;
        if (!sb.configured || sb.probeStatus === 'unconfigured') {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Supabase environment variables (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) are not configured on the server.',
          };
        }
        if (sb.probeStatus === 'verified') {
          return {
            ok: true,
            status: 'connected',
            latencyMs: Date.now() - startedAt,
            message: `Central Supabase Storage bucket "${sb.bucketName}" verified (limit ${(sb.effectiveMaxBytes / (1024 * 1024)).toFixed(1)} MB).`,
            capabilities: sb.tusSupported ? ['signed_direct_upload', 'tus_resumable'] : ['signed_direct_upload'],
            details: sb,
          };
        }
        return {
          ok: false,
          status: 'error',
          latencyMs: Date.now() - startedAt,
          message: `Supabase Storage probe failed: ${sb.probeError || 'unknown error'}.`,
          details: sb,
        };
      }

      case 'cloudinary': {
        const caps = await getUploadCapabilities(true);
        const cl = caps.cloudinary;
        if (!cl.configured || cl.probeStatus === 'unconfigured') {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Cloudinary environment credentials are not configured on the server.',
          };
        }
        if (cl.probeStatus === 'verified') {
          return {
            ok: true,
            status: 'connected',
            latencyMs: Date.now() - startedAt,
            message: `Cloudinary cloud "${cl.cloudName}" (${cl.plan} plan) verified.`,
            detectedVersion: `Plan: ${cl.plan}`,
            capabilities: ['direct_image_upload', 'chunked_video_upload', 'raw_documents'],
            details: cl,
          };
        }
        return {
          ok: false,
          status: 'restricted',
          latencyMs: Date.now() - startedAt,
          message: `Cloudinary "${cl.cloudName}" is configured, but live usage API fell back to default plan limits.`,
          limitations: ['Verify CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET permissions for Admin Usage API.'],
          details: cl,
        };
      }

      case 'cloud_storage': {
        if (!baseUrl) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Provide an HTTPS S3-compatible endpoint URL (Cloudflare R2, AWS S3, Backblaze B2, or Spaces).',
          };
        }
        const hasKey = Boolean((creds.apiKey || creds.accessKeyId || creds.token || '').trim());
        const headRes = await safeExternalHttpsFetch(baseUrl, { method: 'HEAD', timeoutMs: 10_000 });
        if (!hasKey) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            httpStatus: headRes.status,
            latencyMs: headRes.latencyMs,
            message: `Endpoint responded with HTTP ${headRes.status}, but access key credentials are not saved yet.`,
          };
        }
        if (headRes.status >= 200 && headRes.status < 300) {
          return {
            ok: true,
            status: 'connected',
            httpStatus: headRes.status,
            latencyMs: headRes.latencyMs,
            message: `Object storage endpoint verified (HTTP ${headRes.status}).`,
            capabilities: ['https_object_endpoint'],
          };
        }
        if (headRes.status === 403 || headRes.status === 400) {
          return {
            ok: false,
            status: 'restricted',
            httpStatus: headRes.status,
            latencyMs: headRes.latencyMs,
            message: `Endpoint is live (HTTP ${headRes.status} on unsigned HEAD). Full SigV4 bucket write verification requires an authenticated bucket presigner or public-read health object.`,
            limitations: ['Unsigned HEAD requests to private S3/R2/B2 endpoints return HTTP 403 by design.'],
          };
        }
        return {
          ok: false,
          status: 'error',
          httpStatus: headRes.status,
          latencyMs: headRes.latencyMs,
          message: `Object storage endpoint returned HTTP ${headRes.status}.`,
        };
      }

      case 'domain_dns': {
        const provider = String(row.config?.provider || 'manual').toLowerCase();
        if (provider === 'cloudflare') {
          const token = (creds.token || creds.apiKey || '').trim();
          if (!token) {
            return {
              ok: false,
              status: 'awaiting_credentials',
              latencyMs: Date.now() - startedAt,
              message: 'Cloudflare API Token (Zone:Read / DNS:Read) is required for registrar API verification.',
            };
          }
          const res = await safeExternalHttpsFetch('https://api.cloudflare.com/client/v4/user/tokens/verify', {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            timeoutMs: 10_000,
          });
          const json = safeJsonParse(res.bodyText);
          if (res.status === 200 && json?.success && json?.result?.status === 'active') {
            return {
              ok: true,
              status: 'connected',
              httpStatus: res.status,
              latencyMs: res.latencyMs,
              message: 'Cloudflare API token verified (active).',
              capabilities: ['zones_list', 'dns_verification', 'ssl_inspection'],
              details: { tokenStatus: json.result.status, expiresOn: json.result.expires_on || null },
            };
          }
          return {
            ok: false,
            status: 'error',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: `Cloudflare token verification failed (HTTP ${res.status}).`,
          };
        }

        if (provider === 'godaddy') {
          const key = (creds.apiKey || '').trim();
          const secret = (creds.apiSecret || creds.password || '').trim();
          if (!key || !secret) {
            return {
              ok: false,
              status: 'awaiting_credentials',
              latencyMs: Date.now() - startedAt,
              message: 'GoDaddy API Key and API Secret are required.',
            };
          }
          const res = await safeExternalHttpsFetch('https://api.godaddy.com/v1/domains?limit=1', {
            method: 'GET',
            headers: { Authorization: `sso-key ${key}:${secret}` },
            timeoutMs: 10_000,
          });
          if (res.status >= 200 && res.status < 300) {
            return {
              ok: true,
              status: 'connected',
              httpStatus: res.status,
              latencyMs: res.latencyMs,
              message: 'GoDaddy registrar API credentials verified.',
              capabilities: ['domains_list', 'dns_verification', 'ssl_inspection'],
            };
          }
          return {
            ok: false,
            status: 'error',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: `GoDaddy API returned HTTP ${res.status}.`,
          };
        }

        if (provider === 'namecheap') {
          const apiUser = (creds.apiUser || creds.username || '').trim();
          const apiKey = (creds.apiKey || '').trim();
          const clientIp = (creds.clientIp || '').trim();
          if (!apiUser || !apiKey || !clientIp) {
            return {
              ok: false,
              status: 'awaiting_credentials',
              latencyMs: Date.now() - startedAt,
              message: 'Namecheap requires ApiUser, ApiKey, and whitelisted ClientIp.',
            };
          }
          const url = new URL('https://api.namecheap.com/xml.response');
          url.searchParams.set('ApiUser', apiUser);
          url.searchParams.set('ApiKey', apiKey);
          url.searchParams.set('UserName', apiUser);
          url.searchParams.set('ClientIp', clientIp);
          url.searchParams.set('Command', 'namecheap.domains.getList');
          url.searchParams.set('PageSize', '1');
          const res = await safeExternalHttpsFetch(url.toString(), { method: 'GET', timeoutMs: 10_000 });
          const isOk = res.status === 200 && /Status="OK"/i.test(res.bodyText);
          return {
            ok: isOk,
            status: isOk ? 'connected' : 'error',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: isOk
              ? 'Namecheap API responded with Status="OK".'
              : `Namecheap API returned HTTP ${res.status} without Status="OK". Verify whitelisted IP and API key.`,
          };
        }

        // Manual DNS provider: verify domain if supplied
        const domainCandidate = String(row.config?.domain || baseUrl.replace(/^https?:\/\//i, '').split('/')[0] || '').trim();
        if (!domainCandidate) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Manual DNS mode selected. Add a domain in the Domains & SSL tab to run live DNS/TLS checks.',
          };
        }
        const check = await verifyDomainDnsAndSsl(domainCandidate, []);
        return {
          ok: check.dnsResolved,
          status: check.dnsResolved ? 'connected' : 'error',
          latencyMs: Date.now() - startedAt,
          message: check.dnsResolved
            ? `Live DNS resolved for ${domainCandidate} (SSL: ${check.sslStatus}).`
            : `No public DNS records resolved for ${domainCandidate}.`,
          capabilities: ['dns_lookup', 'tls_certificate_check'],
          details: check,
        };
      }

      case 'generic_rest': {
        if (!baseUrl) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Base HTTPS API URL is required for the Generic REST connector.',
          };
        }
        const healthPath = String(row.config?.healthPath || '').trim();
        const targetUrl = healthPath
          ? `${baseUrl}${healthPath.startsWith('/') ? healthPath : `/${healthPath}`}`
          : baseUrl;
        const { headers, hasCredentials } = buildAuthHeaders(row, creds, { method: 'GET', action: 'health', body: '' });
        if (!hasCredentials) {
          return {
            ok: false,
            status: 'awaiting_credentials',
            latencyMs: Date.now() - startedAt,
            message: 'Authentication credentials are required for this REST API integration.',
          };
        }
        const res = await safeExternalHttpsFetch(targetUrl, { method: 'GET', headers, timeoutMs: 10_000 });
        if (looksLikeSharedHostingChallenge(res.status, res.headers, res.bodyText)) {
          return {
            ok: false,
            status: 'restricted',
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            message: 'External REST endpoint returned an HTML/JavaScript anti-bot challenge.',
          };
        }
        const ok = res.status >= 200 && res.status < 300;
        return {
          ok,
          status: ok ? 'connected' : 'error',
          httpStatus: res.status,
          latencyMs: res.latencyMs,
          message: ok
            ? `REST API responded with HTTP ${res.status} (${res.latencyMs} ms).`
            : `REST API returned HTTP ${res.status}.`,
          capabilities: ['http_json_exchange', 'field_mapping'],
          details: { contentType: res.headers['content-type'] || null, finalUrl: res.finalUrl },
        };
      }
    }
  } catch (err: any) {
    return {
      ok: false,
      status: 'error',
      latencyMs: Date.now() - startedAt,
      message: err?.name === 'AbortError'
        ? 'Connection test timed out waiting for the external host.'
        : String(err?.message || 'Unexpected error during connection test.').slice(0, 260),
    };
  }
}

export async function browseExternalResources(
  row: StoredIntegrationRow,
  creds: Record<string, string>,
  opts: { resourceType?: string; page?: number; perPage?: number; search?: string }
): Promise<{
  ok: boolean;
  resourceType: string;
  page: number;
  perPage: number;
  total: number;
  items: Array<Record<string, any>>;
  message: string;
  restricted?: boolean;
}> {
  const resourceType = String(opts.resourceType || 'pages').toLowerCase().trim();
  const page = Math.max(1, Math.min(100, Number(opts.page || 1) || 1));
  const perPage = Math.max(1, Math.min(50, Number(opts.perPage || 15) || 15));
  const search = String(opts.search || '').trim().slice(0, 120);
  const baseUrl = normalizeBaseUrl(row.baseUrl);

  if (row.adapterType === 'neon_postgres') {
    const activePool = pool || getOrInitPool();
    if (!activePool) {
      return { ok: false, resourceType: 'tables', page, perPage, total: 0, items: [], message: 'Central database pool unavailable.' };
    }
    const countRes = await activePool.query(
      `SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const total = countRes.rows[0]?.cnt ?? 0;
    const offset = (page - 1) * perPage;
    const likePattern = search ? `%${search}%` : '%';
    const rowsRes = await activePool.query(
      `SELECT t.table_name,
              (SELECT count(*)::int FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = t.table_name) AS column_count,
              pg_size_pretty(pg_total_relation_size(format('%I.%I', t.table_schema, t.table_name))) AS total_size
       FROM information_schema.tables t
       WHERE t.table_schema = 'public' AND t.table_name ILIKE $1
       ORDER BY t.table_name ASC
       LIMIT $2 OFFSET $3`,
      [likePattern, perPage, offset]
    );
    return {
      ok: true,
      resourceType: 'tables',
      page,
      perPage,
      total,
      items: rowsRes.rows.map((r) => ({
        id: r.table_name,
        title: r.table_name,
        slug: r.table_name,
        status: 'active',
        columns: r.column_count,
        size: r.total_size,
      })),
      message: `Loaded ${rowsRes.rows.length} central PostgreSQL table(s).`,
    };
  }

  if (row.adapterType === 'wordpress_rest' || row.adapterType === 'wordpress_plugin') {
    if (!baseUrl) {
      return { ok: false, resourceType, page, perPage, total: 0, items: [], message: 'Base WordPress HTTPS URL is missing.' };
    }
    const allowedWpTypes: Record<string, string> = {
      pages: 'pages',
      posts: 'posts',
      media: 'media',
      categories: 'categories',
      tags: 'tags',
      types: 'types',
      menus: 'menus',
    };
    const wpResource = allowedWpTypes[resourceType] || 'pages';

    if (
      row.adapterType === 'wordpress_plugin' &&
      (wpResource === 'menus' ||
        resourceType === 'schema' ||
        (row.authMethod === 'hmac_signature' && (wpResource === 'pages' || wpResource === 'posts')))
    ) {
      const endpoint =
        resourceType === 'schema' ? 'schema' : wpResource === 'menus' ? 'menus' : 'content';
      const u = new URL(`${baseUrl}/wp-json/madecc-connector/v1/${endpoint}`);
      if (endpoint === 'content') {
        u.searchParams.set('post_type', wpResource === 'posts' ? 'post' : 'page');
        u.searchParams.set('page', String(page));
        u.searchParams.set('per_page', String(perPage));
        if (search) u.searchParams.set('search', search);
      }
      const { headers } = buildAuthHeaders(row, creds, { method: 'GET', action: endpoint, body: '' });
      const res = await safeExternalHttpsFetch(u.toString(), { method: 'GET', headers, timeoutMs: 12_000 });
      if (looksLikeSharedHostingChallenge(res.status, res.headers, res.bodyText)) {
        return { ok: false, restricted: true, resourceType, page, perPage, total: 0, items: [], message: 'Blocked by shared hosting JavaScript anti-bot challenge.' };
      }
      const json = safeJsonParse(res.bodyText);
      if (res.status >= 200 && res.status < 300 && json?.ok) {
        const list = Array.isArray(json.items) ? json.items : Array.isArray(json.menus) ? json.menus : [json];
        return {
          ok: true,
          resourceType,
          page,
          perPage,
          total: Number(json.total ?? list.length),
          items: list,
          message: `Loaded ${list.length} item(s) via MADECC Connector Plugin.`,
        };
      }
      return { ok: false, resourceType, page, perPage, total: 0, items: [], message: `Connector endpoint returned HTTP ${res.status}.` };
    }

    const url = new URL(`${baseUrl}/wp-json/wp/v2/${wpResource}`);
    if (wpResource !== 'types') {
      url.searchParams.set('page', String(page));
      url.searchParams.set('per_page', String(perPage));
      if (search) url.searchParams.set('search', search);
    }
    const { headers } = buildAuthHeaders(row, creds, { method: 'GET', action: wpResource, body: '' });
    const res = await safeExternalHttpsFetch(url.toString(), { method: 'GET', headers, timeoutMs: 12_000 });
    if (looksLikeSharedHostingChallenge(res.status, res.headers, res.bodyText)) {
      return { ok: false, restricted: true, resourceType, page, perPage, total: 0, items: [], message: 'Blocked by shared hosting JavaScript anti-bot challenge.' };
    }
    const json = safeJsonParse(res.bodyText);
    if (res.status < 200 || res.status >= 300 || !json) {
      return { ok: false, resourceType, page, perPage, total: 0, items: [], message: `WordPress API returned HTTP ${res.status}${json?.message ? `: ${json.message}` : ''}.` };
    }
    if (wpResource === 'types' && !Array.isArray(json)) {
      const items = Object.entries(json).map(([key, val]: [string, any]) => ({
        id: key,
        title: val?.name || key,
        slug: val?.rest_base || key,
        status: 'registered',
        description: val?.description || '',
      }));
      return { ok: true, resourceType, page: 1, perPage: items.length, total: items.length, items, message: `Loaded ${items.length} WordPress post type(s).` };
    }
    const rawItems = Array.isArray(json) ? json : [];
    const total = Number(res.headers['x-wp-total'] || rawItems.length) || rawItems.length;
    const items = rawItems.map((it: any) => ({
      id: String(it.id ?? ''),
      title: typeof it.title === 'object' ? it.title?.rendered || '' : it.name || it.title || '',
      slug: it.slug || '',
      status: it.status || 'published',
      url: it.link || it.source_url || '',
      modified: it.modified_gmt || it.modified || null,
      excerpt: typeof it.excerpt === 'object' ? String(it.excerpt?.rendered || '').replace(/<[^>]+>/g, '').trim().slice(0, 180) : '',
      contentHash: computeContentHash(it.content?.rendered || it.title?.rendered || it.slug || it.id),
      raw: {
        id: it.id,
        slug: it.slug,
        status: it.status,
        title: typeof it.title === 'object' ? it.title?.rendered : it.name || it.title,
        modified: it.modified_gmt || it.modified || null,
      },
    }));
    return { ok: true, resourceType, page, perPage, total, items, message: `Loaded ${items.length} of ${total} WordPress ${wpResource}.` };
  }

  if (row.adapterType === 'php_bridge') {
    if (!baseUrl) {
      return { ok: false, resourceType, page, perPage, total: 0, items: [], message: 'PHP Bridge HTTPS URL is missing.' };
    }
    const action = resourceType === 'tables' ? 'db_schema' : resourceType === 'files' ? 'files_list' : 'content_list';
    const { headers, hasCredentials } = buildAuthHeaders(row, creds, { method: 'GET', action, body: '' });
    if (!hasCredentials) {
      return { ok: false, resourceType, page, perPage, total: 0, items: [], message: 'Shared HMAC secret is missing.' };
    }
    const u = new URL(baseUrl);
    u.searchParams.set('action', action);
    u.searchParams.set('type', resourceType);
    u.searchParams.set('page', String(page));
    u.searchParams.set('per_page', String(perPage));
    if (search) u.searchParams.set('search', search);
    const res = await safeExternalHttpsFetch(u.toString(), { method: 'GET', headers, timeoutMs: 12_000 });
    if (looksLikeSharedHostingChallenge(res.status, res.headers, res.bodyText)) {
      return { ok: false, restricted: true, resourceType, page, perPage, total: 0, items: [], message: 'Shared hosting bot challenge blocked live browsing. Use manual export packages.' };
    }
    const json = safeJsonParse(res.bodyText);
    if (res.status >= 200 && res.status < 300 && json?.ok) {
      const items = Array.isArray(json.items) ? json.items : Array.isArray(json.tables) ? json.tables : Array.isArray(json.files) ? json.files : [];
      return { ok: true, resourceType, page, perPage, total: Number(json.total ?? items.length), items, message: `Loaded ${items.length} item(s) from PHP Bridge.` };
    }
    return { ok: false, resourceType, page, perPage, total: 0, items: [], message: `PHP Bridge returned HTTP ${res.status}${json?.error ? `: ${json.error}` : ''}.` };
  }

  if (row.adapterType === 'domain_dns' && String(row.config?.provider || '').toLowerCase() === 'cloudflare') {
    const token = (creds.token || creds.apiKey || '').trim();
    if (!token) {
      return { ok: false, resourceType: 'zones', page, perPage, total: 0, items: [], message: 'Cloudflare API token required.' };
    }
    const res = await safeExternalHttpsFetch(`https://api.cloudflare.com/client/v4/zones?page=${page}&per_page=${perPage}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = safeJsonParse(res.bodyText);
    if (res.status === 200 && json?.success && Array.isArray(json.result)) {
      return {
        ok: true,
        resourceType: 'zones',
        page,
        perPage,
        total: json.result_info?.total_count ?? json.result.length,
        items: json.result.map((z: any) => ({
          id: z.id,
          title: z.name,
          slug: z.name,
          status: z.status,
          nameServers: z.name_servers || [],
        })),
        message: `Loaded ${json.result.length} Cloudflare zone(s).`,
      };
    }
    return { ok: false, resourceType: 'zones', page, perPage, total: 0, items: [], message: `Cloudflare returned HTTP ${res.status}.` };
  }

  if (row.adapterType === 'generic_rest') {
    if (!baseUrl) {
      return { ok: false, resourceType, page, perPage, total: 0, items: [], message: 'Base API URL is missing.' };
    }
    const browsePath = String(row.config?.browsePath || '').trim();
    const targetUrl = browsePath
      ? `${baseUrl}${browsePath.startsWith('/') ? browsePath : `/${browsePath}`}`
      : baseUrl;
    const { headers } = buildAuthHeaders(row, creds, { method: 'GET', action: 'browse', body: '' });
    const res = await safeExternalHttpsFetch(targetUrl, { method: 'GET', headers, timeoutMs: 12_000 });
    const json = safeJsonParse(res.bodyText);
    if (res.status >= 200 && res.status < 300 && json) {
      const arr = Array.isArray(json) ? json : Array.isArray(json.items) ? json.items : Array.isArray(json.data) ? json.data : [json];
      const sliced = arr.slice(0, perPage).map((it: any, idx: number) => ({
        id: String(it?.id ?? idx + 1),
        title: String(it?.title || it?.name || it?.slug || `Record ${idx + 1}`),
        slug: String(it?.slug || ''),
        status: String(it?.status || 'active'),
        contentHash: computeContentHash(it),
        raw: it,
      }));
      return { ok: true, resourceType, page, perPage, total: arr.length, items: sliced, message: `Loaded ${sliced.length} REST record(s).` };
    }
    return { ok: false, resourceType, page, perPage, total: 0, items: [], message: `REST endpoint returned HTTP ${res.status}.` };
  }

  return {
    ok: false,
    resourceType,
    page,
    perPage,
    total: 0,
    items: [],
    message: `Live remote browsing is not applicable to adapter type "${row.adapterType}".`,
  };
}

export async function pushBuilderContentToIntegration(
  row: StoredIntegrationRow,
  creds: Record<string, string>,
  payload: {
    title: string;
    slug: string;
    status: 'draft' | 'publish';
    excerpt: string;
    htmlContent: string;
    gutenbergContent: string;
    meta?: Record<string, string>;
    lastKnownRemoteHash?: string | null;
    forceOverwrite?: boolean;
  }
): Promise<{
  ok: boolean;
  conflict?: boolean;
  remoteId?: string;
  remoteUrl?: string;
  remoteHash?: string;
  remoteSnapshot?: Record<string, any>;
  message: string;
}> {
  const baseUrl = normalizeBaseUrl(row.baseUrl);
  if (!baseUrl) {
    return { ok: false, message: 'Target integration has no HTTPS URL configured.' };
  }

  if (row.adapterType === 'wordpress_plugin' && row.authMethod === 'hmac_signature') {
    const pluginBody = JSON.stringify({
      post_type: row.config?.publishPostType === 'posts' ? 'post' : 'page',
      title: payload.title,
      slug: payload.slug,
      status: payload.status,
      excerpt: payload.excerpt,
      content: payload.gutenbergContent || payload.htmlContent,
      expected_remote_hash: payload.forceOverwrite ? null : payload.lastKnownRemoteHash || null,
    });
    const auth = buildAuthHeaders(row, creds, { method: 'POST', action: 'sync-push', body: pluginBody });
    if (!auth.hasCredentials) {
      return { ok: false, message: 'Shared HMAC secret is required for WordPress Connector publishing.' };
    }
    const pushRes = await safeExternalHttpsFetch(`${baseUrl}/wp-json/madecc-connector/v1/sync-push`, {
      method: 'POST',
      headers: { ...auth.headers, 'Content-Type': 'application/json' },
      body: pluginBody,
      timeoutMs: 15_000,
    });
    const pushJson = safeJsonParse(pushRes.bodyText);
    if (pushRes.status === 409 && pushJson?.conflict) {
      return {
        ok: false,
        conflict: true,
        remoteId: String(pushJson.remote_id || payload.slug),
        remoteUrl: String(pushJson.remote_url || ''),
        remoteHash: String(pushJson.remote_hash || ''),
        remoteSnapshot: pushJson.remote_snapshot || {},
        message: 'WordPress Connector detected a remote content modification. Queued for conflict resolution.',
      };
    }
    if (pushRes.status >= 200 && pushRes.status < 300 && pushJson?.ok) {
      return {
        ok: true,
        remoteId: String(pushJson.id || payload.slug),
        remoteUrl: String(pushJson.link || ''),
        remoteHash: String(pushJson.remote_hash || computeContentHash(payload.gutenbergContent || payload.htmlContent)),
        message: `Synced WordPress content #${pushJson.id} (${pushJson.status}) via MADECC Connector Plugin.`,
      };
    }
    return {
      ok: false,
      message: `WordPress Connector sync-push failed with HTTP ${pushRes.status}${pushJson?.message ? `: ${pushJson.message}` : ''}.`,
    };
  }

  if (row.adapterType === 'wordpress_rest' || row.adapterType === 'wordpress_plugin') {
    const postType = row.config?.publishPostType === 'posts' ? 'posts' : 'pages';
    const lookupUrl = `${baseUrl}/wp-json/wp/v2/${postType}?slug=${encodeURIComponent(payload.slug)}&status=any`;
    const authGet = buildAuthHeaders(row, creds, { method: 'GET', action: 'lookup', body: '' });
    if (!authGet.hasCredentials) {
      return { ok: false, message: 'Save authenticated credentials on this integration before publishing.' };
    }

    const existingRes = await safeExternalHttpsFetch(lookupUrl, { method: 'GET', headers: authGet.headers });
    const existingList = safeJsonParse(existingRes.bodyText);
    const existingItem = Array.isArray(existingList) && existingList.length > 0 ? existingList[0] : null;

    if (existingItem && !payload.forceOverwrite) {
      const currentRemoteHash = computeContentHash(existingItem.content?.rendered || existingItem.title?.rendered || '');
      if (payload.lastKnownRemoteHash && payload.lastKnownRemoteHash !== currentRemoteHash) {
        return {
          ok: false,
          conflict: true,
          remoteId: String(existingItem.id),
          remoteUrl: existingItem.link || '',
          remoteHash: currentRemoteHash,
          remoteSnapshot: {
            id: existingItem.id,
            slug: existingItem.slug,
            title: existingItem.title?.rendered || '',
            status: existingItem.status,
            modified: existingItem.modified_gmt || existingItem.modified || null,
          },
          message: 'Remote WordPress content changed since the last recorded sync. Queued for conflict review instead of overwriting.',
        };
      }
    }

    const wpBody = JSON.stringify({
      title: payload.title,
      slug: payload.slug,
      status: payload.status,
      excerpt: payload.excerpt,
      content: payload.gutenbergContent || payload.htmlContent,
    });
    const targetUrl = existingItem
      ? `${baseUrl}/wp-json/wp/v2/${postType}/${encodeURIComponent(String(existingItem.id))}`
      : `${baseUrl}/wp-json/wp/v2/${postType}`;
    const authPost = buildAuthHeaders(row, creds, { method: 'POST', action: 'sync-push', body: wpBody });
    const pushRes = await safeExternalHttpsFetch(targetUrl, {
      method: 'POST',
      headers: { ...authPost.headers, 'Content-Type': 'application/json' },
      body: wpBody,
      timeoutMs: 15_000,
    });
    const pushJson = safeJsonParse(pushRes.bodyText);
    if (pushRes.status >= 200 && pushRes.status < 300 && pushJson?.id) {
      return {
        ok: true,
        remoteId: String(pushJson.id),
        remoteUrl: String(pushJson.link || ''),
        remoteHash: computeContentHash(pushJson.content?.rendered || payload.gutenbergContent),
        message: existingItem
          ? `Updated WordPress ${postType.slice(0, -1)} #${pushJson.id} (${pushJson.status}).`
          : `Created WordPress ${postType.slice(0, -1)} #${pushJson.id} (${pushJson.status}).`,
      };
    }
    return {
      ok: false,
      message: `WordPress publish failed with HTTP ${pushRes.status}${pushJson?.message ? `: ${pushJson.message}` : ''}.`,
    };
  }

  if (row.adapterType === 'php_bridge') {
    const body = JSON.stringify({
      type: 'page',
      slug: payload.slug,
      title: payload.title,
      status: payload.status,
      excerpt: payload.excerpt,
      html_content: payload.htmlContent,
      meta: payload.meta || {},
      expected_remote_hash: payload.forceOverwrite ? null : payload.lastKnownRemoteHash || null,
    });
    const auth = buildAuthHeaders(row, creds, { method: 'POST', action: 'sync_push', body });
    if (!auth.hasCredentials) {
      return { ok: false, message: 'Shared HMAC secret is required for PHP Bridge publishing.' };
    }
    const pushRes = await safeExternalHttpsFetch(appendQueryParam(baseUrl, 'action', 'sync_push'), {
      method: 'POST',
      headers: { ...auth.headers, 'Content-Type': 'application/json' },
      body,
      timeoutMs: 15_000,
    });
    if (looksLikeSharedHostingChallenge(pushRes.status, pushRes.headers, pushRes.bodyText)) {
      return { ok: false, message: 'Host blocked direct publishing with an anti-bot challenge. Export the HTML/PHP package and upload manually.' };
    }
    const json = safeJsonParse(pushRes.bodyText);
    if (pushRes.status === 409 && json?.conflict) {
      return {
        ok: false,
        conflict: true,
        remoteId: String(json.remote_id || payload.slug),
        remoteHash: String(json.remote_hash || ''),
        remoteSnapshot: json.remote_snapshot || {},
        message: 'PHP Bridge detected a remote content modification. Queued for manual conflict resolution.',
      };
    }
    if (pushRes.status >= 200 && pushRes.status < 300 && json?.ok) {
      return {
        ok: true,
        remoteId: String(json.remote_id || payload.slug),
        remoteUrl: String(json.remote_url || ''),
        remoteHash: String(json.remote_hash || computeContentHash(payload.htmlContent)),
        message: `Published "${payload.title}" to PHP Bridge successfully.`,
      };
    }
    return { ok: false, message: `PHP Bridge publish failed with HTTP ${pushRes.status}${json?.error ? `: ${json.error}` : ''}.` };
  }

  if (row.adapterType === 'generic_rest') {
    const pushPath = String(row.config?.publishPath || row.config?.browsePath || '').trim();
    const targetUrl = pushPath
      ? `${baseUrl}${pushPath.startsWith('/') ? pushPath : `/${pushPath}`}`
      : baseUrl;
    const mapped = applyFieldMappings(
      {
        title: payload.title,
        slug: payload.slug,
        status: payload.status,
        excerpt: payload.excerpt,
        content: payload.htmlContent,
        meta: payload.meta || {},
      },
      row.fieldMappings || []
    );
    const body = JSON.stringify(mapped);
    const auth = buildAuthHeaders(row, creds, { method: 'POST', action: 'sync_push', body });
    if (!auth.hasCredentials) {
      return { ok: false, message: 'Save credentials before publishing to the Generic REST integration.' };
    }
    const pushRes = await safeExternalHttpsFetch(targetUrl, {
      method: 'POST',
      headers: { ...auth.headers, 'Content-Type': 'application/json' },
      body,
      timeoutMs: 15_000,
    });
    const json = safeJsonParse(pushRes.bodyText);
    if (pushRes.status >= 200 && pushRes.status < 300) {
      return {
        ok: true,
        remoteId: String(json?.id || payload.slug),
        remoteUrl: String(json?.url || ''),
        remoteHash: computeContentHash(payload.htmlContent),
        message: `Published payload to REST endpoint (HTTP ${pushRes.status}).`,
      };
    }
    return { ok: false, message: `REST endpoint returned HTTP ${pushRes.status}.` };
  }

  return { ok: false, message: `Adapter "${row.adapterType}" does not support direct content push. Use downloadable export packages instead.` };
}

export interface ExpectedDnsRecord {
  type: 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX' | 'NS';
  host?: string;
  value: string;
}

export async function verifyDomainDnsAndSsl(
  rawDomain: string,
  expectedRecords: ExpectedDnsRecord[] = []
): Promise<{
  domain: string;
  checkedAt: string;
  dnsResolved: boolean;
  records: {
    A: string[];
    AAAA: string[];
    CNAME: string[];
    TXT: string[];
    MX: Array<{ exchange: string; priority: number }>;
    NS: string[];
  };
  expectations: Array<{
    type: string;
    host: string;
    expected: string;
    matched: boolean;
    observed: string[];
  }>;
  sslStatus: 'valid' | 'expiring_soon' | 'expired' | 'invalid_chain' | 'unreachable';
  sslDetails: {
    subject?: string;
    issuer?: string;
    validFrom?: string;
    validTo?: string;
    daysRemaining?: number;
    authorized?: boolean;
    authorizationError?: string | null;
    protocol?: string | null;
    fingerprint256?: string;
    error?: string;
  };
}> {
  const domain = String(rawDomain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');

  if (!domain || domain.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain)) {
    throw new Error('Please provide a valid public domain name (e.g. madeccgroup.online).');
  }

  const [aRes, aaaaRes, cnameRes, txtRes, mxRes, nsRes] = await Promise.allSettled([
    dns.resolve4(domain),
    dns.resolve6(domain),
    dns.resolveCname(domain),
    dns.resolveTxt(domain),
    dns.resolveMx(domain),
    dns.resolveNs(domain),
  ]);

  const records = {
    A: aRes.status === 'fulfilled' ? aRes.value : [],
    AAAA: aaaaRes.status === 'fulfilled' ? aaaaRes.value : [],
    CNAME: cnameRes.status === 'fulfilled' ? cnameRes.value : [],
    TXT: txtRes.status === 'fulfilled' ? txtRes.value.map((parts) => parts.join('')) : [],
    MX: mxRes.status === 'fulfilled' ? mxRes.value.map((m) => ({ exchange: m.exchange, priority: m.priority })) : [],
    NS: nsRes.status === 'fulfilled' ? nsRes.value : [],
  };

  const dnsResolved =
    records.A.length > 0 ||
    records.AAAA.length > 0 ||
    records.CNAME.length > 0 ||
    records.NS.length > 0;

  const expectations: Array<{ type: string; host: string; expected: string; matched: boolean; observed: string[] }> = [];
  for (const exp of (expectedRecords || []).slice(0, 20)) {
    const t = String(exp?.type || 'A').toUpperCase();
    const expected = String(exp?.value || '').trim();
    if (!expected) continue;
    const rawHost = String(exp?.host || '@').trim().toLowerCase();
    const fqdn =
      !rawHost || rawHost === '@' || rawHost === domain
        ? domain
        : rawHost.endsWith(`.${domain}`)
          ? rawHost
          : `${rawHost}.${domain}`;

    let observed: string[] = [];
    try {
      if (t === 'A') observed = await dns.resolve4(fqdn);
      else if (t === 'AAAA') observed = await dns.resolve6(fqdn);
      else if (t === 'CNAME') observed = await dns.resolveCname(fqdn);
      else if (t === 'TXT') observed = (await dns.resolveTxt(fqdn)).map((p) => p.join(''));
      else if (t === 'MX') observed = (await dns.resolveMx(fqdn)).map((m) => m.exchange);
      else if (t === 'NS') observed = await dns.resolveNs(fqdn);
    } catch {
      observed = [];
    }
    const needle = expected.toLowerCase().replace(/\.$/, '');
    const matched = observed.some((o) => {
      const clean = o.toLowerCase().replace(/\.$/, '');
      return t === 'TXT' ? clean.includes(needle) : clean === needle;
    });
    expectations.push({ type: t, host: fqdn, expected, matched, observed: observed.slice(0, 10) });
  }

  let sslStatus: 'valid' | 'expiring_soon' | 'expired' | 'invalid_chain' | 'unreachable' = 'unreachable';
  let sslDetails: Record<string, any> = {};

  try {
    const publicIp = await assertPublicHostname(domain);
    const certInfo = await new Promise<any>((resolve, reject) => {
      let settled = false;
      const socket = tls.connect({
        host: publicIp,
        port: 443,
        servername: domain,
        rejectUnauthorized: false,
      });
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.destroy();
          reject(new Error('TLS handshake timed out on port 443.'));
        }
      }, 6000);

      socket.once('secureConnect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const cert = socket.getPeerCertificate(false);
        const authorized = socket.authorized;
        const authorizationError = socket.authorizationError ? String(socket.authorizationError) : null;
        const protocol = socket.getProtocol();
        socket.end();
        resolve({ cert, authorized, authorizationError, protocol });
      });

      socket.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        reject(err);
      });
    });

    const cert = certInfo.cert || {};
    if (cert.valid_to) {
      const expiresMs = Date.parse(cert.valid_to);
      const daysRemaining = Number.isFinite(expiresMs) ? Math.floor((expiresMs - Date.now()) / (1000 * 60 * 60 * 24)) : undefined;
      sslDetails = {
        subject: cert.subject?.CN || (typeof cert.subject === 'object' ? JSON.stringify(cert.subject) : ''),
        issuer: cert.issuer?.O || cert.issuer?.CN || '',
        validFrom: cert.valid_from || '',
        validTo: cert.valid_to || '',
        daysRemaining,
        authorized: Boolean(certInfo.authorized),
        authorizationError: certInfo.authorizationError,
        protocol: certInfo.protocol || null,
        fingerprint256: cert.fingerprint256 || undefined,
      };
      if (typeof daysRemaining === 'number' && daysRemaining < 0) {
        sslStatus = 'expired';
      } else if (!certInfo.authorized) {
        sslStatus = 'invalid_chain';
      } else if (typeof daysRemaining === 'number' && daysRemaining <= 21) {
        sslStatus = 'expiring_soon';
      } else {
        sslStatus = 'valid';
      }
    } else {
      sslDetails = { error: 'Server completed TLS handshake without presenting a peer certificate.' };
    }
  } catch (tlsErr: any) {
    sslStatus = 'unreachable';
    sslDetails = { error: String(tlsErr?.message || 'Unable to reach HTTPS port 443.').slice(0, 220) };
  }

  return {
    domain,
    checkedAt: new Date().toISOString(),
    dnsResolved,
    records,
    expectations,
    sslStatus,
    sslDetails,
  };
}

export function translateSqlSchemaDialect(
  sqlInput: string,
  direction: 'pg_to_mysql' | 'mysql_to_pg'
): {
  direction: 'pg_to_mysql' | 'mysql_to_pg';
  translatedSql: string;
  mappingsApplied: string[];
  warnings: string[];
} {
  const source = String(sqlInput || '').slice(0, 120_000);
  const mappingsApplied: string[] = [];
  const warnings: string[] = [];

  // Mask single-quoted SQL string literals and comments so keywords inside values are never mutated
  const protectedTokens: string[] = [];
  let out = source.replace(
    /'(?:''|\\.|[^'\\])*'|--[^\n]*|\/\*[\s\S]*?\*\//g,
    (match) => {
      const idx = protectedTokens.push(match) - 1;
      return `__MDCC_SQL_TOK_${idx}__`;
    }
  );
  const unmaskedSource = out;

  const trackReplace = (regex: RegExp, replacement: string, label: string) => {
    if (regex.test(out)) {
      out = out.replace(regex, replacement);
      mappingsApplied.push(label);
    }
  };

  if (direction === 'pg_to_mysql') {
    trackReplace(/"([a-zA-Z_][a-zA-Z0-9_]*)"/g, '`$1`', 'Quoted identifiers "col" → `col`');
    trackReplace(/\bBIGSERIAL\b/gi, 'BIGINT AUTO_INCREMENT', 'BIGSERIAL → BIGINT AUTO_INCREMENT');
    trackReplace(/\bSMALLSERIAL\b/gi, 'SMALLINT AUTO_INCREMENT', 'SMALLSERIAL → SMALLINT AUTO_INCREMENT');
    trackReplace(/\bSERIAL\b/gi, 'INT AUTO_INCREMENT', 'SERIAL → INT AUTO_INCREMENT');
    trackReplace(/\bGENERATED\s+(ALWAYS|BY DEFAULT)\s+AS\s+IDENTITY\b/gi, 'AUTO_INCREMENT', 'IDENTITY → AUTO_INCREMENT');
    trackReplace(/\bJSONB\b/gi, 'JSON', 'JSONB → JSON');
    trackReplace(/::\s*(jsonb|json|text|varchar|integer|int|boolean|uuid|timestamp(\s*\(\d+\))?(\s+with(out)?\s+time\s+zone)?)/gi, '', 'Removed PostgreSQL ::type casts');
    trackReplace(/\bBOOLEAN\b/gi, 'TINYINT(1)', 'BOOLEAN → TINYINT(1)');
    trackReplace(/\bDEFAULT\s+true\b/gi, 'DEFAULT 1', 'DEFAULT true → DEFAULT 1');
    trackReplace(/\bDEFAULT\s+false\b/gi, 'DEFAULT 0', 'DEFAULT false → DEFAULT 0');
    trackReplace(/\bTIMESTAMP(\(\d+\))?\s+WITH\s+TIME\s+ZONE\b/gi, 'DATETIME$1', 'TIMESTAMPTZ → DATETIME');
    trackReplace(/\bTIMESTAMPTZ(\(\d+\))?\b/gi, 'DATETIME$1', 'TIMESTAMPTZ → DATETIME');
    trackReplace(/\bTIMESTAMP(\(\d+\))?\s+WITHOUT\s+TIME\s+ZONE\b/gi, 'DATETIME$1', 'TIMESTAMP → DATETIME');
    trackReplace(/\bDOUBLE\s+PRECISION\b/gi, 'DOUBLE', 'DOUBLE PRECISION → DOUBLE');
    trackReplace(/\bBYTEA\b/gi, 'LONGBLOB', 'BYTEA → LONGBLOB');
    trackReplace(/\bUUID\b/gi, 'CHAR(36)', 'UUID → CHAR(36)');
    trackReplace(/\bDEFAULT\s+now\(\)/gi, 'DEFAULT CURRENT_TIMESTAMP', 'DEFAULT now() → DEFAULT CURRENT_TIMESTAMP');
    trackReplace(/\bDEFAULT\s+gen_random_uuid\(\)/gi, 'DEFAULT (UUID())', 'gen_random_uuid() → (UUID())');

    // Append InnoDB utf8mb4 on CREATE TABLE statements lacking ENGINE=
    if (/CREATE\s+TABLE/i.test(out) && !/ENGINE\s*=/i.test(out)) {
      out = out.replace(/\)\s*;/g, ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;');
      mappingsApplied.push('Added ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
    }

    if (/\bTEXT\b[^,\n]*\b(UNIQUE|PRIMARY\s+KEY)\b/i.test(out)) {
      warnings.push('MySQL/MariaDB requires a VARCHAR(n) or explicit prefix length (e.g. VARCHAR(255)) on UNIQUE or PRIMARY KEY columns instead of unbounded TEXT.');
    }
    if (/\bJSON\b[^,\n]*\bDEFAULT\b/i.test(out)) {
      warnings.push('MySQL 5.7 and MariaDB <10.2 do not allow DEFAULT values directly on JSON columns; remove or set defaults in PHP application code.');
    }
    if (/\b(ARRAY|GIN|GIST|ILIKE|RETURNING)\b|\[\]/i.test(unmaskedSource)) {
      warnings.push('PostgreSQL-specific constructs (ARRAY/[], GIN/GIST indexes, ILIKE, or RETURNING) were detected and require manual conversion (e.g. JSON or join table) for MySQL/MariaDB.');
    }
    if (/\bgen_random_uuid\s*\(/i.test(unmaskedSource)) {
      warnings.push('Expression defaults like DEFAULT (UUID()) require MySQL 8.0.13+; on older shared hosts generate UUIDs in PHP.');
    }
  } else {
    trackReplace(/`([a-zA-Z_][a-zA-Z0-9_]*)`/g, '"$1"', 'Quoted identifiers `col` → "col"');
    trackReplace(/\bBIGINT(\(\d+\))?\s+(UNSIGNED\s+)?(NOT\s+NULL\s+)?AUTO_INCREMENT\b/gi, 'BIGSERIAL', 'BIGINT AUTO_INCREMENT → BIGSERIAL');
    trackReplace(/\b(INT|INTEGER)(\(\d+\))?\s+(UNSIGNED\s+)?(NOT\s+NULL\s+)?AUTO_INCREMENT\b/gi, 'SERIAL', 'INT AUTO_INCREMENT → SERIAL');
    trackReplace(/\bSMALLINT(\(\d+\))?\s+(UNSIGNED\s+)?(NOT\s+NULL\s+)?AUTO_INCREMENT\b/gi, 'SMALLSERIAL', 'SMALLINT AUTO_INCREMENT → SMALLSERIAL');
    trackReplace(/\bTINYINT\(1\)(\s+NOT\s+NULL|\s+NULL)?\s+DEFAULT\s+1\b/gi, 'BOOLEAN$1 DEFAULT true', 'TINYINT(1) DEFAULT 1 → BOOLEAN DEFAULT true');
    trackReplace(/\bTINYINT\(1\)(\s+NOT\s+NULL|\s+NULL)?\s+DEFAULT\s+0\b/gi, 'BOOLEAN$1 DEFAULT false', 'TINYINT(1) DEFAULT 0 → BOOLEAN DEFAULT false');
    trackReplace(/\bTINYINT\(1\)/gi, 'BOOLEAN', 'TINYINT(1) → BOOLEAN');
    trackReplace(/\bTINYINT(\(\d+\))?/gi, 'SMALLINT', 'TINYINT → SMALLINT');
    trackReplace(/\b(INT|INTEGER)\(\d+\)/gi, 'INTEGER', 'INT(n) display width → INTEGER');
    trackReplace(/\bBIGINT\(\d+\)/gi, 'BIGINT', 'BIGINT(n) display width → BIGINT');
    trackReplace(/\bUNSIGNED\b/gi, '', 'Removed MySQL UNSIGNED modifier');
    trackReplace(/\bDATETIME(\(\d+\))?/gi, 'TIMESTAMP$1 WITHOUT TIME ZONE', 'DATETIME → TIMESTAMP WITHOUT TIME ZONE');
    trackReplace(/\b(LONGTEXT|MEDIUMTEXT|TINYTEXT)\b/gi, 'TEXT', 'LONG/MEDIUM/TINYTEXT → TEXT');
    trackReplace(/\b(LONGBLOB|MEDIUMBLOB|BLOB|TINYBLOB)\b/gi, 'BYTEA', 'BLOB → BYTEA');
    trackReplace(/\bJSON\b/gi, 'JSONB', 'JSON → JSONB');
    trackReplace(/\bDOUBLE\b/gi, 'DOUBLE PRECISION', 'DOUBLE → DOUBLE PRECISION');
    trackReplace(/\s+ON\s+UPDATE\s+CURRENT_TIMESTAMP/gi, '', 'Removed ON UPDATE CURRENT_TIMESTAMP (use PG trigger)');
    trackReplace(/\s+ENGINE\s*=\s*\w+/gi, '', 'Removed MySQL ENGINE clause');
    trackReplace(/\s+(DEFAULT\s+)?CHAR(ACTER\s+)?SET\s*=?\s*\w+/gi, '', 'Removed MySQL CHARSET clause');
    trackReplace(/\s+COLLATE\s*=?\s*[\w_]+/gi, '', 'Removed MySQL COLLATE clause');
    trackReplace(/\s+AUTO_INCREMENT\s*=\s*\d+/gi, '', 'Removed table AUTO_INCREMENT seed');

    if (/ON\s+UPDATE\s+CURRENT_TIMESTAMP/i.test(unmaskedSource)) {
      warnings.push('PostgreSQL does not support inline ON UPDATE CURRENT_TIMESTAMP; update updated_at in Drizzle ORM or a BEFORE UPDATE trigger.');
    }
    if (/\bENUM\s*\(/i.test(unmaskedSource)) {
      warnings.push('MySQL inline ENUM(...) columns should be converted to CHECK constraints or CREATE TYPE ... AS ENUM in PostgreSQL.');
    }
    if (/\bUNSIGNED\b/i.test(unmaskedSource)) {
      warnings.push('MySQL UNSIGNED modifiers were stripped; add CHECK (col >= 0) constraints in PostgreSQL if non-negative values are required.');
    }
    if (/\bKEY\s+[`"]/i.test(unmaskedSource)) {
      warnings.push('Inline MySQL KEY/INDEX definitions inside CREATE TABLE should be moved to standalone CREATE INDEX statements in PostgreSQL.');
    }
  }

  // Restore protected string literals and SQL comments verbatim
  out = out.replace(/__MDCC_SQL_TOK_(\d+)__/g, (_m, idx) => protectedTokens[Number(idx)] ?? '');

  return {
    direction,
    translatedSql: out.trim(),
    mappingsApplied,
    warnings,
  };
}

export function applyFieldMappings(
  record: Record<string, any>,
  mappings: FieldMappingRule[]
): Record<string, any> {
  if (!Array.isArray(mappings) || mappings.length === 0) return { ...record };
  const output: Record<string, any> = {};
  for (const rule of mappings) {
    const src = String(rule?.sourceField || '').trim();
    const tgt = String(rule?.targetField || '').trim();
    if (!src || !tgt) continue;
    let val = record[src];
    if (val === undefined) continue;
    switch (rule.transform) {
      case 'lowercase':
        val = typeof val === 'string' ? val.toLowerCase() : val;
        break;
      case 'uppercase':
        val = typeof val === 'string' ? val.toUpperCase() : val;
        break;
      case 'strip_html':
        val = typeof val === 'string' ? val.replace(/<[^>]+>/g, '').trim() : val;
        break;
      case 'iso_date':
        val = val ? new Date(val).toISOString() : val;
        break;
      case 'json_stringify':
        val = typeof val === 'string' ? val : JSON.stringify(val);
        break;
      default:
        break;
    }
    output[tgt] = val;
  }
  return Object.keys(output).length > 0 ? output : { ...record };
}

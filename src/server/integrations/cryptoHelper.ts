import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

// Ephemeral fallback key created in memory only if no environment key is configured.
// Never hardcoded as a literal string.
let runtimeFallbackSecret: Buffer | null = null;

function resolveEncryptionKey(): Buffer {
  const configured =
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.TOKEN_ENCRYPTION_KEY ||
    process.env.SOCIAL_TOKEN_ENCRYPTION_KEY ||
    process.env.CSRF_SECRET ||
    '';

  if (configured.trim().length > 0) {
    return crypto.createHash('sha256').update(configured.trim()).digest();
  }

  if (!runtimeFallbackSecret) {
    runtimeFallbackSecret = crypto.randomBytes(32);
  }
  return runtimeFallbackSecret;
}

export type EncryptionKeySource =
  | 'INTEGRATION_ENCRYPTION_KEY'
  | 'TOKEN_ENCRYPTION_KEY'
  | 'SOCIAL_TOKEN_ENCRYPTION_KEY'
  | 'CSRF_SECRET'
  | 'ephemeral_memory';

export function getActiveEncryptionKeySource(): EncryptionKeySource {
  if ((process.env.INTEGRATION_ENCRYPTION_KEY || '').trim()) return 'INTEGRATION_ENCRYPTION_KEY';
  if ((process.env.TOKEN_ENCRYPTION_KEY || '').trim()) return 'TOKEN_ENCRYPTION_KEY';
  if ((process.env.SOCIAL_TOKEN_ENCRYPTION_KEY || '').trim()) return 'SOCIAL_TOKEN_ENCRYPTION_KEY';
  if ((process.env.CSRF_SECRET || '').trim()) return 'CSRF_SECRET';
  return 'ephemeral_memory';
}

export function isPersistentEncryptionKeyConfigured(): boolean {
  return getActiveEncryptionKeySource() !== 'ephemeral_memory';
}

export function encryptIntegrationCredentials(payload: Record<string, string>): string {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (typeof v === 'string' && v.trim().length > 0) {
      cleaned[k] = v.trim();
    }
  }
  if (Object.keys(cleaned).length === 0) return '';

  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const json = JSON.stringify(cleaned);
  let encrypted = cipher.update(json, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `v1:${iv.toString('hex')}:${authTag}:${encrypted}`;
}

export function tryDecryptIntegrationCredentials(cipherText: string | null | undefined): {
  ok: boolean;
  data: Record<string, string>;
  reason?: 'empty' | 'malformed' | 'key_mismatch_or_corrupt';
} {
  if (!cipherText || typeof cipherText !== 'string' || cipherText.trim().length === 0) {
    return { ok: true, data: {}, reason: 'empty' };
  }
  const parts = cipherText.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1' || parts[1].length !== 24 || parts[2].length !== 32) {
    return { ok: false, data: {}, reason: 'malformed' };
  }

  try {
    const key = resolveEncryptionKey();
    const iv = Buffer.from(parts[1], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const encryptedHex = parts[3];
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    const parsed = JSON.parse(decrypted);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, data: parsed };
    }
    return { ok: false, data: {}, reason: 'malformed' };
  } catch {
    return { ok: false, data: {}, reason: 'key_mismatch_or_corrupt' };
  }
}

export function decryptIntegrationCredentials(cipherText: string | null | undefined): Record<string, string> {
  return tryDecryptIntegrationCredentials(cipherText).data;
}

const NON_SECRET_FIELDS = new Set(['username', 'apiKeyHeader', 'apiUser', 'clientIp', 'region', 'bucket']);

export function buildCredentialHints(payload: Record<string, string>): Record<string, string | boolean> {
  const hints: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const trimmed = v.trim();
    if (NON_SECRET_FIELDS.has(k)) {
      hints[k] = trimmed.slice(0, 64);
    } else {
      const tail = trimmed.length >= 4 ? trimmed.slice(-4) : '••••';
      hints[`has_${k}`] = true;
      hints[`${k}_hint`] = `••••${tail}`;
    }
  }
  return hints;
}

export function signHmacRequest(opts: {
  secret: string;
  method: string;
  action: string;
  body: string;
  timestamp?: string;
  nonce?: string;
}): { timestamp: string; nonce: string; signature: string; bodyHash: string } {
  const timestamp = opts.timestamp || String(Math.floor(Date.now() / 1000));
  const nonce = opts.nonce || crypto.randomBytes(12).toString('hex');
  const bodyHash = crypto.createHash('sha256').update(opts.body || '').digest('hex');
  const canonical = `${timestamp}.${nonce}.${opts.method.toUpperCase()}.${opts.action}.${bodyHash}`;
  const signature = crypto.createHmac('sha256', opts.secret).update(canonical).digest('hex');
  return { timestamp, nonce, signature, bodyHash };
}

export function computeContentHash(input: unknown): string {
  const serialized = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  return crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 32);
}

export function generateBridgeSharedSecret(): string {
  return `mdcc_hmac_${crypto.randomBytes(24).toString('hex')}`;
}

import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

// Ephemeral fallback key created in memory only if no environment key is configured.
// Never hardcoded as a literal string.
let runtimeFallbackSecret: Buffer | null = null;

interface KeyRingEntry {
  keyId: string;
  source: EncryptionKeySource;
  key: Buffer;
}

function deriveKey(rawSecret: string): Buffer {
  return crypto.createHash('sha256').update(rawSecret.trim()).digest();
}

function keyFingerprint(key: Buffer): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
}

function resolveKeyRing(): KeyRingEntry[] {
  const entries: KeyRingEntry[] = [];
  const seen = new Set<string>();
  const pushSecret = (raw: string | undefined, source: EncryptionKeySource) => {
    const cleaned = (raw || '').trim();
    if (!cleaned) return;
    const key = deriveKey(cleaned);
    const id = keyFingerprint(key);
    if (seen.has(id)) return;
    seen.add(id);
    entries.push({ keyId: id, source, key });
  };

  pushSecret(process.env.INTEGRATION_ENCRYPTION_KEY, 'INTEGRATION_ENCRYPTION_KEY');

  // Support comma-separated previous keys for zero-downtime key rotation
  const prevRaw = process.env.INTEGRATION_ENCRYPTION_KEY_PREVIOUS || '';
  if (prevRaw.trim()) {
    for (const part of prevRaw.split(',')) {
      pushSecret(part, 'INTEGRATION_ENCRYPTION_KEY_PREVIOUS');
    }
  }

  pushSecret(process.env.TOKEN_ENCRYPTION_KEY, 'TOKEN_ENCRYPTION_KEY');
  pushSecret(process.env.SOCIAL_TOKEN_ENCRYPTION_KEY, 'SOCIAL_TOKEN_ENCRYPTION_KEY');
  pushSecret(process.env.CSRF_SECRET, 'CSRF_SECRET');

  if (entries.length === 0) {
    if (!runtimeFallbackSecret) {
      runtimeFallbackSecret = crypto.randomBytes(32);
    }
    entries.push({
      keyId: keyFingerprint(runtimeFallbackSecret),
      source: 'ephemeral_memory',
      key: runtimeFallbackSecret,
    });
  }
  return entries;
}

function resolveEncryptionKey(): KeyRingEntry {
  return resolveKeyRing()[0];
}

export type EncryptionKeySource =
  | 'INTEGRATION_ENCRYPTION_KEY'
  | 'INTEGRATION_ENCRYPTION_KEY_PREVIOUS'
  | 'TOKEN_ENCRYPTION_KEY'
  | 'SOCIAL_TOKEN_ENCRYPTION_KEY'
  | 'CSRF_SECRET'
  | 'ephemeral_memory';

export function getActiveEncryptionKeySource(): EncryptionKeySource {
  return resolveEncryptionKey().source;
}

export function getEncryptionKeyFingerprint(): string {
  return resolveEncryptionKey().keyId;
}

export function getPreviousRotationKeyCount(): number {
  const prevRaw = process.env.INTEGRATION_ENCRYPTION_KEY_PREVIOUS || '';
  return prevRaw.split(',').map((s) => s.trim()).filter(Boolean).length;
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

  const active = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, active.key, iv);
  const json = JSON.stringify(cleaned);
  let encrypted = cipher.update(json, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  // v2 includes a safe 8-char key fingerprint to support seamless key rotation
  return `v2:${active.keyId}:${iv.toString('hex')}:${authTag}:${encrypted}`;
}

export function tryDecryptIntegrationCredentials(cipherText: string | null | undefined): {
  ok: boolean;
  data: Record<string, string>;
  reason?: 'empty' | 'malformed' | 'key_mismatch_or_corrupt';
  version?: 'v1' | 'v2';
  keyId?: string;
  usedPreviousKey?: boolean;
  needsRotation?: boolean;
} {
  if (!cipherText || typeof cipherText !== 'string' || cipherText.trim().length === 0) {
    return { ok: true, data: {}, reason: 'empty' };
  }
  const parts = cipherText.split(':');
  let version: 'v1' | 'v2';
  let embeddedKeyId: string | undefined;
  let ivHex = '';
  let authTagHex = '';
  let encryptedHex = '';

  if (parts.length === 4 && parts[0] === 'v1' && parts[1].length === 24 && parts[2].length === 32) {
    version = 'v1';
    ivHex = parts[1];
    authTagHex = parts[2];
    encryptedHex = parts[3];
  } else if (
    parts.length === 5 &&
    parts[0] === 'v2' &&
    parts[1].length === 8 &&
    parts[2].length === 24 &&
    parts[3].length === 32
  ) {
    version = 'v2';
    embeddedKeyId = parts[1];
    ivHex = parts[2];
    authTagHex = parts[3];
    encryptedHex = parts[4];
  } else {
    return { ok: false, data: {}, reason: 'malformed' };
  }

  const ring = resolveKeyRing();
  const activeKeyId = ring[0].keyId;
  // Try matching embedded keyId first when available, then fall back across remaining ring entries
  const orderedRing = embeddedKeyId
    ? [...ring.filter((e) => e.keyId === embeddedKeyId), ...ring.filter((e) => e.keyId !== embeddedKeyId)]
    : ring;

  for (const entry of orderedRing) {
    try {
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');
      const decipher = crypto.createDecipheriv(ALGORITHM, entry.key, iv);
      decipher.setAuthTag(authTag);
      let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      const parsed = JSON.parse(decrypted);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const usedPreviousKey = entry.keyId !== activeKeyId;
        return {
          ok: true,
          data: parsed,
          version,
          keyId: entry.keyId,
          usedPreviousKey,
          needsRotation: version === 'v1' || usedPreviousKey,
        };
      }
      return { ok: false, data: {}, reason: 'malformed' };
    } catch {
      // Try next key in ring
    }
  }

  return { ok: false, data: {}, reason: 'key_mismatch_or_corrupt', version, keyId: embeddedKeyId };
}

export function needsReEncryption(cipherText: string | null | undefined): boolean {
  if (!cipherText || !cipherText.trim()) return false;
  const dec = tryDecryptIntegrationCredentials(cipherText);
  return dec.ok && Boolean(dec.needsRotation);
}

export function reEncryptIntegrationCredentials(cipherText: string | null | undefined): {
  ok: boolean;
  changed: boolean;
  cipherText: string;
  reason?: string;
} {
  if (!cipherText || !cipherText.trim()) {
    return { ok: true, changed: false, cipherText: '' };
  }
  const dec = tryDecryptIntegrationCredentials(cipherText);
  if (!dec.ok) {
    return { ok: false, changed: false, cipherText: '', reason: dec.reason || 'decrypt_failed' };
  }
  if (!dec.needsRotation) {
    return { ok: true, changed: false, cipherText };
  }
  const nextCipher = encryptIntegrationCredentials(dec.data);
  return { ok: true, changed: true, cipherText: nextCipher };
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

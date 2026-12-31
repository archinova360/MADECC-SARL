import crypto from 'crypto';
import { argon2id } from '@noble/hashes/argon2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

// OWASP-aligned Argon2id parameters suitable for Node.js & serverless runtimes
const ARGON2_M_KIB = 19456; // 19 MiB memory cost (OWASP minimum baseline for Argon2id)
const ARGON2_T = 2; // 2 iterations
const ARGON2_P = 1; // 1 lane
const ARGON2_DKLEN = 32; // 256-bit derived key
const SALT_BYTES = 16;

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const errors: string[] = [];
  if (typeof password !== 'string' || password.length < 10) {
    errors.push('Password must be at least 10 characters long.');
  }
  if (!/[a-z]/.test(password || '')) {
    errors.push('Password must contain at least one lowercase letter.');
  }
  if (!/[A-Z]/.test(password || '')) {
    errors.push('Password must contain at least one uppercase letter.');
  }
  if (!/[0-9]/.test(password || '')) {
    errors.push('Password must contain at least one number.');
  }
  if (!/[^A-Za-z0-9]/.test(password || '')) {
    errors.push('Password must contain at least one special character (e.g. ! @ # $ %).');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Hashes a password with pure-JS Argon2id (zero native addons — works on Netlify, Vercel, cPanel, VPS, Docker).
 * Stored format: argon2id$v=19$m=<m>,t=<t>,p=<p>$<saltHex>$<hashHex>
 */
export function hashPasswordArgon2id(plainPassword: string): string {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = argon2id(plainPassword, salt, {
    m: ARGON2_M_KIB,
    t: ARGON2_T,
    p: ARGON2_P,
    dkLen: ARGON2_DKLEN,
  });
  return `argon2id$v=19$m=${ARGON2_M_KIB},t=${ARGON2_T},p=${ARGON2_P}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

/**
 * Constant-time Argon2id password verification.
 */
export function verifyPasswordArgon2id(plainPassword: string, storedHash: string): boolean {
  if (!plainPassword || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 5 || parts[0] !== 'argon2id') return false;

  const paramPairs = parts[2].split(',');
  const params: Record<string, number> = {};
  for (const pair of paramPairs) {
    const [k, v] = pair.split('=');
    const num = Number(v);
    if (k && Number.isFinite(num) && num > 0) params[k] = num;
  }
  const m = params.m || ARGON2_M_KIB;
  const t = params.t || ARGON2_T;
  const p = params.p || ARGON2_P;

  // Guard against absurdly high malformed cost params (DoS safety)
  if (m > 131072 || t > 10 || p > 8) return false;

  try {
    const salt = hexToBytes(parts[3]);
    const expected = hexToBytes(parts[4]);
    const actual = argon2id(plainPassword, salt, { m, t, p, dkLen: expected.length });
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
  } catch {
    return false;
  }
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateNumericCode(digits = 6): string {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits);
  return String(crypto.randomInt(min, max));
}

export function hashTokenSha256(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || ''), 'utf8').digest('hex');
}

export function constantTimeStringMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

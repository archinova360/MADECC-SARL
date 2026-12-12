import crypto from 'crypto';

function getCsrfSecret(): string {
  if (process.env.CSRF_SECRET && process.env.CSRF_SECRET.trim().length >= 16) {
    return process.env.CSRF_SECRET.trim();
  }
  const seed =
    process.env.SESSION_SECRET ||
    process.env.DATABASE_URL ||
    process.env.NETLIFY_SITE_ID ||
    process.env.VERCEL_PROJECT_ID ||
    'madecc-group-stateless-csrf-2026';
  return crypto.createHash('sha256').update(`madecc-csrf:${seed}`).digest('hex');
}

export function generateCsrfToken(): string {
  const timestamp = Date.now().toString();
  const randomSalt = crypto.randomBytes(16).toString('hex');
  const payload = `${timestamp}.${randomSalt}`;
  const hmac = crypto.createHmac('sha256', getCsrfSecret());
  hmac.update(payload);
  const signature = hmac.digest('hex');
  return `${payload}.${signature}`;
}

export function validateCsrfToken(token: string): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  
  const [timestampStr, randomSalt, signature] = parts;
  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp)) return false;
  
  // Max token age: 24 hours
  const age = Date.now() - timestamp;
  const MAX_AGE = 24 * 60 * 60 * 1000;
  if (age < 0 || age > MAX_AGE) return false;
  
  const payload = `${timestampStr}.${randomSalt}`;
  const hmac = crypto.createHmac('sha256', getCsrfSecret());
  hmac.update(payload);
  const expectedSignature = hmac.digest('hex');
  
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature));
  } catch (err) {
    return false;
  }
}

import type express from 'express';
import { getOrInitPool } from '../db/index.ts';

export type PublishingStatus =
  | 'DRAFT'
  | 'PENDING_PUBLICATION'
  | 'PUBLISHING'
  | 'PUBLISHED_TO_DATABASE'
  | 'DEPLOYMENT_PENDING'
  | 'DEPLOYMENT_SUCCESSFUL'
  | 'DEPLOYMENT_FAILED'
  | 'SCHEDULED'
  | 'ARCHIVED';

export interface PublishErrorDetail {
  code: string;
  field?: string;
  message: string;
}

/**
 * Checks whether a real PostgreSQL connection pool is configured & active.
 * Use this instead of `if (!db)` because `db` is a truthy warning Proxy when
 * DATABASE_URL is unset!
 */
export function hasActiveDatabase(): boolean {
  return Boolean(getOrInitPool());
}

/**
 * Safely normalizes any value destined for a PostgreSQL JSON / JSONB column.
 * - Parses JSON strings when a client accidentally double-stringifies an object/array.
 * - Removes `undefined`, functions, symbols, circular references, `NaN`, and `Infinity`.
 * - Guarantees Drizzle ORM receives valid JSON-serializable plain values so
 *   PostgreSQL never throws `22P02: invalid input syntax for type json`.
 */
export function normalizeJsonField<T = any>(value: unknown, fallback: T): T {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  let candidate: unknown = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        candidate = JSON.parse(trimmed);
      } catch {
        return fallback;
      }
    } else {
      return fallback;
    }
  }

  try {
    const seen = new WeakSet<object>();
    const serialized = JSON.stringify(candidate, (_key, val) => {
      if (typeof val === 'function' || typeof val === 'symbol' || val === undefined) {
        return undefined;
      }
      if (typeof val === 'number' && !Number.isFinite(val)) {
        return null;
      }
      if (typeof val === 'bigint') {
        return val.toString();
      }
      if (val && typeof val === 'object') {
        if (val instanceof Date) {
          return Number.isNaN(val.getTime()) ? null : val.toISOString();
        }
        if (seen.has(val)) {
          return undefined;
        }
        seen.add(val);
      }
      return val;
    });
    if (!serialized) return fallback;
    const clean = JSON.parse(serialized);
    if (Array.isArray(fallback) && !Array.isArray(clean)) {
      return fallback;
    }
    if (
      fallback !== null &&
      typeof fallback === 'object' &&
      !Array.isArray(fallback) &&
      (clean === null || typeof clean !== 'object' || Array.isArray(clean))
    ) {
      return fallback;
    }
    return clean as T;
  } catch {
    return fallback;
  }
}

export function normalizeStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined)
      .map((item) => String(item).trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((i) => String(i).trim()).filter(Boolean);
        }
      } catch {
        // Fall through to comma split
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Parses an optional ISO date / timestamp string safely.
 * Returns `null` for empty values and `undefined` (or throws) for invalid dates.
 */
export function parseOptionalTimestamp(value: unknown): Date | null {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parsePositiveRouteId(raw: unknown): number | null {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number.parseInt(str, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function parseSafeInt(value: unknown, fallback: number | null = 0): number | null {
  if (value === undefined || value === null || value === '') return fallback;
  const cleaned = typeof value === 'string' ? value.replace(/[,\s]/g, '') : value;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(num);
}

export function parseSafeNumeric(value: unknown, fallback: string | null = null): string | null {
  if (value === undefined || value === null || value === '') return fallback;
  const cleaned = typeof value === 'string' ? value.replace(/[^0-9.-]/g, '') : String(value);
  const num = Number(cleaned);
  if (!cleaned || !Number.isFinite(num)) return fallback;
  return String(num);
}

/**
 * Escapes HTML special characters for safe interpolation inside SMTP emails.
 */
export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isRetryableSchemaOrConnError(err: any): {
  retryable: boolean;
  isSchemaError: boolean;
  pgCode: string;
} {
  const pgCode = String(err?.code || err?.cause?.code || '');
  const causeMsg = String(err?.cause?.message || err?.message || '');
  const isSchemaError =
    pgCode === '42703' ||
    pgCode === '42P01' ||
    /column .* does not exist|relation .* does not exist/i.test(causeMsg);
  const isConnError =
    pgCode === '57P01' ||
    pgCode === '57P02' ||
    pgCode === '57P03' ||
    pgCode === '08006' ||
    pgCode === '08001' ||
    pgCode === '08003' ||
    pgCode === 'ECONNRESET' ||
    pgCode === 'ETIMEDOUT' ||
    pgCode === 'EPIPE' ||
    /connection terminated|socket hang up|econnreset|timeout exceeded when trying to connect|the database system is starting up/i.test(
      causeMsg
    );
  return { retryable: isSchemaError || isConnError, isSchemaError, pgCode };
}

/**
 * Wraps any database operation with proactive schema initialization and automatic
 * server-side schema self-healing + retry when PostgreSQL returns 42P01 (undefined_table),
 * 42703 (undefined_column), or transient connection/startup errors.
 */
export async function withSchemaSelfHeal<T>(
  operation: () => T,
  healFn?: (force: boolean) => Promise<void>,
  maxAttempts = 3
): Promise<Awaited<T>> {
  const runHeal = async (force: boolean) => {
    if (healFn) {
      await healFn(force);
      return;
    }
    const { ensureCmsTables } = await import('../db/ensureCmsTables.ts');
    await ensureCmsTables(force);
  };

  // Fast-path non-forced ensure on initial entry so cold starts initialize schemas proactively
  try {
    await runHeal(false);
  } catch (preHealErr: any) {
    console.warn('[SCHEMA_PRE_HEAL_WARN]', preHealErr?.message || preHealErr);
  }

  let lastError: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await Promise.resolve(operation());
    } catch (err: any) {
      lastError = err;
      const check = isRetryableSchemaOrConnError(err);
      if (!check.retryable || attempt >= maxAttempts) {
        throw err;
      }
      console.warn(
        `[SCHEMA_SELF_HEAL] Attempt ${attempt}/${maxAttempts} caught ${check.pgCode || (check.isSchemaError ? 'SCHEMA_DRIFT' : 'TRANSIENT_CONN')} — repairing schema and retrying...`,
        err?.message || err
      );
      if (check.isSchemaError) {
        try {
          await runHeal(true);
        } catch (healErr: any) {
          console.warn('[SCHEMA_SELF_HEAL_WARN]', healErr?.message || healErr);
        }
      } else {
        await new Promise((r) => setTimeout(r, 250 * attempt));
      }
    }
  }
  throw lastError;
}

/**
 * Maps PostgreSQL / Drizzle / JSON errors into structured HTTP status + safe user message.
 */
export function mapPostgresError(err: any): {
  status: number;
  code: string;
  field?: string;
  message: string;
} {
  const pgCode = String(err?.code || err?.cause?.code || '');
  const causeMsg = String(err?.cause?.message || '').trim();
  const topMsg = String(err?.message || '').trim();
  const rawMsg = causeMsg || topMsg || 'Unexpected database error';
  const column = err?.column || err?.cause?.column;
  const constraint = err?.constraint || err?.cause?.constraint;

  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    return {
      status: 400,
      code: 'INVALID_JSON_PAYLOAD',
      message: 'Malformed JSON request body. Verify JSON syntax and Content-Type: application/json header.',
    };
  }
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return {
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload is too large. Upload large media via Media Library instead of embedding inline data.',
    };
  }

  switch (pgCode) {
    case '22P02': {
      const isJson = /json/i.test(rawMsg);
      return {
        status: 400,
        code: isJson ? 'INVALID_JSON_COLUMN_VALUE' : 'INVALID_INPUT_SYNTAX',
        field: column,
        message: isJson
          ? 'Invalid JSON structure supplied for a structured content field. Check nested sections or metadata.'
          : 'Invalid field value format (expected a valid integer, UUID, or numeric value).',
      };
    }
    case '22003':
      return {
        status: 400,
        code: 'NUMERIC_OUT_OF_RANGE',
        field: column,
        message: 'A numeric field (such as file size) exceeded the database column range. Retry after schema sync.',
      };
    case '22007':
    case '22008':
      return {
        status: 400,
        code: 'INVALID_TIMESTAMP',
        field: column,
        message: 'Invalid date or timestamp value. Provide a valid ISO-8601 date.',
      };
    case '23505':
      return {
        status: 409,
        code: 'DUPLICATE_RECORD',
        field: constraint || column,
        message: `A record with this unique identifier already exists${constraint ? ` (${constraint})` : ''}.`,
      };
    case '23503':
      return {
        status: 400,
        code: 'INVALID_REFERENCE',
        field: constraint || column,
        message: 'Referenced record does not exist or cannot be removed while linked records remain.',
      };
    case '23502':
      return {
        status: 400,
        code: 'MISSING_REQUIRED_FIELD',
        field: column,
        message: `Missing required database field${column ? `: "${column}"` : ''}.`,
      };
    case '42P01':
    case '42703':
      return {
        status: 500,
        code: 'SCHEMA_MIGRATION_REQUIRED',
        message: 'Database schema table or column is initializing. Please click Retry once to complete saving.',
      };
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'ETIMEDOUT':
    case '57P01':
    case '57P02':
    case '57P03':
    case '08001':
    case '08003':
    case '08006':
      return {
        status: 503,
        code: 'DATABASE_UNAVAILABLE',
        message: 'PostgreSQL database is waking up or temporarily unreachable. Please retry in a few seconds.',
      };
    default: {
      if (/without active DATABASE_URL|is not a function/i.test(rawMsg) && !hasActiveDatabase()) {
        return {
          status: 503,
          code: 'DATABASE_NOT_CONFIGURED',
          message: 'DATABASE_URL is not configured in this environment. Connect Neon PostgreSQL to persist changes.',
        };
      }
      if (/column .* does not exist|relation .* does not exist/i.test(rawMsg)) {
        return {
          status: 500,
          code: 'SCHEMA_MIGRATION_REQUIRED',
          message: 'Database schema was out of sync and is updating. Please click Retry once to complete saving.',
        };
      }
      if (/connection terminated|timeout exceeded|socket hang up|econnreset/i.test(rawMsg)) {
        return {
          status: 503,
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database connection briefly interrupted while saving. Please click Retry.',
        };
      }
      // Never dump raw Drizzle "Failed query: select ... params: ..." SQL text to the browser
      const safeMessage = rawMsg.startsWith('Failed query:')
        ? 'Database query failed while saving. Please retry or check server logs for details.'
        : rawMsg.slice(0, 300);
      return {
        status: typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500,
        code: pgCode || 'INTERNAL_SERVER_ERROR',
        message: safeMessage,
      };
    }
  }
}

export function sendPublishSuccess<T extends Record<string, any>>(
  res: express.Response,
  payload: T,
  statusCode = 200
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  return res.status(statusCode).json({
    success: true,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

export function sendPublishError(
  res: express.Response,
  errOrMessage: any,
  overrideStatus?: number,
  overrideCode?: string
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');

  const mapped =
    typeof errOrMessage === 'string'
      ? { status: overrideStatus || 400, code: overrideCode || 'PUBLISH_ERROR', message: errOrMessage }
      : mapPostgresError(errOrMessage);

  const status = overrideStatus || mapped.status;
  const code = overrideCode || mapped.code;

  return res.status(status).json({
    success: false,
    code,
    error: mapped.message,
    message: mapped.message,
    errors: [
      {
        code,
        field: mapped.field,
        message: mapped.message,
      },
    ],
    timestamp: new Date().toISOString(),
  });
}

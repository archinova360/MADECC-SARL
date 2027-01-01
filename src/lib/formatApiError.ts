/**
 * Safely converts any error payload — including Vercel/gateway JSON objects
 * shaped like `{ code, message }` or `{ error: { code, message } }` — into a
 * plain display string so React never throws error #31 when rendering errors.
 */
export function formatErrorText(
  value: unknown,
  fallback = 'An unexpected error occurred.'
): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (value instanceof Error) {
    return formatErrorText(value.message, fallback);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => formatErrorText(item, ''))
      .filter(Boolean);
    return parts.length > 0 ? parts.join(' ') : fallback;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) {
      const msg = obj.message.trim();
      const code =
        typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : '';
      return code && !msg.includes(code) ? `${msg} (${code})` : msg;
    }
    if (obj.error !== undefined && obj.error !== value) {
      const nested = formatErrorText(obj.error, '');
      if (nested) return nested;
    }
    if (typeof obj.detail === 'string' && obj.detail.trim()) {
      return obj.detail.trim();
    }
    if (typeof obj.reason === 'string' && obj.reason.trim()) {
      return obj.reason.trim();
    }
    if (typeof obj.code === 'string' && obj.code.trim()) {
      return obj.code.trim();
    }
    try {
      const serialized = JSON.stringify(value);
      if (serialized && serialized !== '{}') {
        return serialized.slice(0, 300);
      }
    } catch {
      // ignore circular structures
    }
  }
  return fallback;
}

/**
 * Safely extracts a string error code from an API payload field.
 */
export function formatErrorCode(
  value: unknown,
  fallback = 'OPERATION_FAILED'
): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.code === 'string' && obj.code.trim()) {
      return obj.code.trim();
    }
    if (obj.error && typeof obj.error === 'object') {
      const nestedCode = (obj.error as Record<string, unknown>).code;
      if (typeof nestedCode === 'string' && nestedCode.trim()) {
        return nestedCode.trim();
      }
    }
  }
  return fallback;
}

/**
 * Safely reads an error string from a parsed API JSON object (`{ error, message, code }`).
 */
export function extractApiError(
  payload: unknown,
  fallback = 'Request failed.'
): string {
  if (!payload) return fallback;
  if (typeof payload === 'string') return payload.trim() || fallback;
  if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (obj.error !== undefined && obj.error !== null) {
      const errText = formatErrorText(obj.error, '');
      if (errText) return errText;
    }
    if (obj.message !== undefined && obj.message !== null) {
      const msgText = formatErrorText(obj.message, '');
      if (msgText) return msgText;
    }
    const direct = formatErrorText(obj, '');
    if (direct) return direct;
  }
  return fallback;
}

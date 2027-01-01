import { getAuthToken } from './firebase.ts';
import { getCsrfHeaders } from './csrf.ts';
import { formatErrorCode, formatErrorText } from './formatApiError.ts';

export interface SafeApiErrorItem {
  code?: string;
  field?: string;
  message: string;
}

export interface SafeApiResult<T = any> {
  ok: boolean;
  status: number;
  code: string;
  message: string;
  data: T | null;
  errors: SafeApiErrorItem[];
  rawContentType: string;
}

function normalizeErrorItems(rawErrors: unknown, fallbackCode: string, fallbackMessage: string): SafeApiErrorItem[] {
  if (!Array.isArray(rawErrors)) {
    return [{ code: fallbackCode, message: fallbackMessage }];
  }
  return rawErrors.map((item) => {
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      return {
        code: typeof obj.code === 'string' && obj.code ? obj.code : fallbackCode,
        field: typeof obj.field === 'string' ? obj.field : undefined,
        message: formatErrorText(obj.message ?? obj.error ?? obj, fallbackMessage),
      };
    }
    return { code: fallbackCode, message: formatErrorText(item, fallbackMessage) };
  });
}

/**
 * Safely parses a Fetch API Response body without throwing
 * `SyntaxError: Unexpected token '<', "<!doctype "... is not valid JSON`
 * when a proxy/CDN/gateway (such as Netlify 502/504/404/413) returns HTML or plain text.
 */
export async function parseSafeJsonResponse<T = any>(res: Response): Promise<SafeApiResult<T>> {
  const rawContentType = (res.headers.get('content-type') || '').toLowerCase();
  let text = '';
  try {
    text = await res.text();
  } catch {
    text = '';
  }

  const trimmed = text.trim();
  const looksLikeHtml =
    rawContentType.includes('text/html') ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed);

  let parsed: any = null;
  if (trimmed && !looksLikeHtml) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
  }

  if (res.ok && parsed !== null) {
    const logicalSuccess = parsed.success !== false;
    const resolvedCode = logicalSuccess
      ? formatErrorCode(parsed.code, 'OK')
      : formatErrorCode(parsed.code ?? parsed.error, 'OPERATION_FAILED');
    const resolvedMessage = logicalSuccess
      ? formatErrorText(parsed.message, 'Success')
      : formatErrorText(parsed.error ?? parsed.message, `Request failed (HTTP ${res.status})`);
    return {
      ok: logicalSuccess,
      status: res.status,
      code: resolvedCode,
      message: resolvedMessage,
      data: parsed as T,
      errors: logicalSuccess
        ? Array.isArray(parsed.errors)
          ? normalizeErrorItems(parsed.errors, resolvedCode, resolvedMessage)
          : []
        : normalizeErrorItems(parsed.errors, resolvedCode, resolvedMessage),
      rawContentType,
    };
  }

  if (res.ok && !trimmed && (res.status === 204 || res.status === 205)) {
    return {
      ok: true,
      status: res.status,
      code: 'OK',
      message: 'Success',
      data: {} as T,
      errors: [],
      rawContentType,
    };
  }

  if (parsed && typeof parsed === 'object') {
    const errMsg = formatErrorText(
      parsed.error ?? parsed.message,
      `Server returned HTTP ${res.status}`
    );
    const rawCodeCandidate = formatErrorCode(parsed.code, '');
    const errCode =
      rawCodeCandidate ||
      formatErrorCode(parsed.error, '') ||
      `HTTP_${res.status}`;
    return {
      ok: false,
      status: res.status,
      code: errCode,
      message: errMsg,
      data: parsed as T,
      errors: normalizeErrorItems(parsed.errors, errCode, errMsg),
      rawContentType,
    };
  }

  // Non-JSON response (HTML gateway page, empty 502, proxy timeout, SPA fallback)
  let friendlyMessage = `Server returned a non-JSON response (HTTP ${res.status}).`;
  let code = `NON_JSON_HTTP_${res.status}`;
  if (res.status === 404 && looksLikeHtml) {
    friendlyMessage = 'API endpoint returned an HTML page (404). Verify the latest backend bundle is deployed.';
    code = 'API_ROUTE_HTML_FALLBACK';
  } else if (res.status === 413) {
    friendlyMessage = 'Request payload exceeds the server size limit (max 6 MB on Netlify Functions / 10 MB on Node). Reduce inline data or upload large files via Media Library.';
    code = 'PAYLOAD_TOO_LARGE';
  } else if (res.status === 502 || res.status === 503) {
    friendlyMessage = 'Backend service is temporarily unavailable (HTTP ' + res.status + '). Check server logs and environment variables.';
    code = 'BACKEND_UNAVAILABLE';
  } else if (res.status === 504) {
    friendlyMessage = 'The server request timed out (HTTP 504). Retry the operation or check database connectivity.';
    code = 'GATEWAY_TIMEOUT';
  } else if (looksLikeHtml) {
    friendlyMessage = `Received an unexpected HTML response instead of JSON (HTTP ${res.status}). The backend function may need to be redeployed.`;
    code = 'UNEXPECTED_HTML_RESPONSE';
  } else if (trimmed) {
    friendlyMessage = trimmed.slice(0, 240);
  }

  return {
    ok: false,
    status: res.status,
    code,
    message: friendlyMessage,
    data: null,
    errors: [{ code, message: friendlyMessage }],
    rawContentType,
  };
}

export interface SafeApiFetchOptions extends RequestInit {
  includeAuth?: boolean;
  includeCsrf?: boolean;
  json?: unknown;
}

/**
 * Shared resilient API fetch wrapper with automatic JSON serialization,
 * Firebase/session Bearer auth attachment, CSRF header attachment,
 * and guaranteed safe JSON parsing (never throws raw HTML SyntaxError).
 */
export async function safeApiFetch<T = any>(
  url: string,
  options: SafeApiFetchOptions = {}
): Promise<SafeApiResult<T>> {
  const {
    includeAuth = true,
    includeCsrf,
    json,
    headers: customHeaders,
    body: customBody,
    ...rest
  } = options;

  const method = (rest.method || (json !== undefined ? 'POST' : 'GET')).toUpperCase();
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const attachCsrf = includeCsrf ?? isWrite;

  let serializedBody: BodyInit | undefined = customBody ?? undefined;
  if (json !== undefined) {
    try {
      serializedBody = JSON.stringify(json, (_key, value) => {
        if (typeof value === 'number' && !Number.isFinite(value)) return null;
        return value;
      });
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        code: 'CLIENT_JSON_SERIALIZE_ERROR',
        message: `Could not serialize request payload to JSON: ${err?.message || 'circular or invalid value'}`,
        data: null,
        errors: [{ code: 'CLIENT_JSON_SERIALIZE_ERROR', message: err?.message || 'Invalid JSON payload' }],
        rawContentType: '',
      };
    }
  }

  const [token, csrf] = await Promise.all([
    includeAuth ? getAuthToken().catch(() => null) : Promise.resolve(null),
    attachCsrf ? getCsrfHeaders().catch(() => ({})) : Promise.resolve({}),
  ]);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(serializedBody && !(serializedBody instanceof FormData)
      ? { 'Content-Type': 'application/json; charset=utf-8' }
      : {}),
    ...csrf,
    ...((customHeaders as Record<string, string>) || {}),
  };

  if (token && token !== 'null' && token !== 'undefined' && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, {
      ...rest,
      method,
      credentials: 'include',
      headers,
      body: serializedBody,
    });
    return await parseSafeJsonResponse<T>(res);
  } catch (err: any) {
    const message = err?.message || 'Network request failed. Check your connection and try again.';
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      message,
      data: null,
      errors: [{ code: 'NETWORK_ERROR', message }],
      rawContentType: '',
    };
  }
}

/**
 * Convenience wrapper matching `cmsFetch` semantics: returns parsed data or throws
 * a clean, human-readable Error with no raw HTML leakage.
 */
export async function safeApiJson<T = any>(
  url: string,
  options: SafeApiFetchOptions = {}
): Promise<T> {
  const result = await safeApiFetch<T>(url, options);
  if (!result.ok || result.data === null) {
    const err = new Error(result.message) as Error & { code?: string; status?: number };
    err.code = result.code;
    err.status = result.status;
    throw err;
  }
  return result.data;
}

let inMemoryToken: string | null = null;
let authRefresher: (() => Promise<string | null>) | null = null;
let inflightRefresh: Promise<string | null> | null = null;

const DEFAULT_TIMEOUT_MS = 70_000;
const NO_REFRESH_PATHS = new Set([
  '/api/auth/signin',
  '/api/auth/signup',
  '/api/auth/refresh',
  '/api/auth/signout',
  '/api/auth/session',
  '/api/auth/resend-confirmation',
]);

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'REQUEST_FAILED') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setAuthRefresher(fn: (() => Promise<string | null>) | null) {
  authRefresher = fn;
}

function requestPath(url: string): string {
  try {
    return new URL(url, window.location.origin).pathname;
  } catch {
    return url.split('?')[0];
  }
}

function looksLikeHtml(text: string): boolean {
  const trimmed = text.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<head') || trimmed.startsWith('<body');
}

function friendlyStatusError(status: number): string {
  if (status === 413) return 'The uploaded file or request is too large for the server.';
  if (status === 429) return 'Too many requests right now. Wait a moment and try again.';
  if (status === 502 || status === 503) return 'The backend service is temporarily unavailable. Please try again.';
  if (status === 504) return 'The request timed out before the server finished responding. Please try again with a shorter prompt or fewer files.';
  if (status >= 500) return `The server encountered an unexpected error (${status}). Please try again.`;
  return `Request failed (${status}).`;
}

function buildRequestInit(init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers || {});
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const hasTimeoutSupport = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';
  const signal = init?.signal ?? (hasTimeoutSupport ? AbortSignal.timeout(DEFAULT_TIMEOUT_MS) : undefined);
  return {
    credentials: 'same-origin',
    ...init,
    headers,
    ...(signal ? { signal } : {}),
  };
}

async function tryRefreshAccessToken(): Promise<string | null> {
  if (!authRefresher) return null;
  if (!inflightRefresh) {
    inflightRefresh = authRefresher()
      .then(token => {
        setAuthToken(token);
        return token;
      })
      .catch(() => {
        setAuthToken(null);
        return null;
      })
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

function extractErrorFromParsed(parsed: unknown, status: number): { message: string; code: string } {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as {
      error?: unknown;
      message?: unknown;
      code?: unknown;
    };
    if (obj.error && typeof obj.error === 'object') {
      const errObj = obj.error as { message?: unknown; code?: unknown };
      const message = typeof errObj.message === 'string' && errObj.message.trim()
        ? errObj.message.trim()
        : friendlyStatusError(status);
      const code = typeof errObj.code === 'string' && errObj.code.trim()
        ? errObj.code.trim()
        : 'REQUEST_FAILED';
      return { message, code };
    }
    if (typeof obj.error === 'string' && obj.error.trim()) {
      const code = typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : 'REQUEST_FAILED';
      return { message: obj.error.trim(), code };
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      const code = typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : 'REQUEST_FAILED';
      return { message: obj.message.trim(), code };
    }
  }
  return { message: friendlyStatusError(status), code: 'REQUEST_FAILED' };
}

function parseJsonBody(rawText: string, status: number, ok: boolean): { ok: true; value: unknown } | { ok: false; error: ApiError } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: new ApiError(
        ok ? 'The server returned an empty response. Please try again.' : friendlyStatusError(status),
        status,
        ok ? 'EMPTY_RESPONSE' : 'HTTP_ERROR',
      ),
    };
  }
  if (looksLikeHtml(trimmed)) {
    return {
      ok: false,
      error: new ApiError(
        status === 504
          ? friendlyStatusError(504)
          : status >= 500
            ? friendlyStatusError(status)
            : 'The server returned a web page instead of JSON data. Verify API routing and deployment settings.',
        status,
        status === 504 ? 'TIMEOUT' : 'NON_JSON_HTML',
      ),
    };
  }
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return {
      ok: false,
      error: new ApiError(
        ok
          ? 'The server returned malformed JSON data. Please try again.'
          : friendlyStatusError(status),
        status,
        'INVALID_JSON_RESPONSE',
      ),
    };
  }
}

async function fetchWithRefresh(url: string, init?: RequestInit): Promise<Response> {
  const hadToken = Boolean(inMemoryToken);
  const path = requestPath(url);
  let response: Response;
  try {
    response = await fetch(url, buildRequestInit(init));
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ApiError(friendlyStatusError(504), 504, 'TIMEOUT');
    }
    throw new ApiError(
      err instanceof Error && err.message ? `Network error: ${err.message}` : 'Could not reach the StudyStein server.',
      0,
      'NETWORK_ERROR',
    );
  }

  if (response.status === 401 && hadToken && authRefresher && !NO_REFRESH_PATHS.has(path)) {
    const newToken = await tryRefreshAccessToken();
    if (newToken) {
      const retryHeaders = new Headers(init?.headers || {});
      retryHeaders.set('Authorization', `Bearer ${newToken}`);
      response = await fetch(url, buildRequestInit({ ...init, headers: retryHeaders }));
    }
  }
  return response;
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithRefresh(url, init);
  const rawText = await response.text();
  const parsedResult = parseJsonBody(rawText, response.status, response.ok);

  if (!parsedResult.ok) {
    throw parsedResult.error;
  }

  const parsed = parsedResult.value;
  const isEnvelope =
    typeof parsed === 'object' &&
    parsed !== null &&
    typeof (parsed as { success?: unknown }).success === 'boolean' &&
    'data' in parsed &&
    'error' in parsed;

  if (isEnvelope) {
    const envelope = parsed as { success: boolean; data: unknown; error: unknown };
    if (!envelope.success || !response.ok) {
      const { message, code } = extractErrorFromParsed(envelope, response.status);
      throw new ApiError(message, response.status, code);
    }
    return envelope.data as T;
  }

  if (!response.ok) {
    const { message, code } = extractErrorFromParsed(parsed, response.status);
    throw new ApiError(message, response.status, code);
  }

  return parsed as T;
}

export async function apiBlob(url: string, init?: RequestInit): Promise<Blob> {
  const response = await fetchWithRefresh(url, init);
  if (!response.ok) {
    const rawText = await response.text().catch(() => '');
    const parsedResult = parseJsonBody(rawText, response.status, false);
    if (!parsedResult.ok) {
      throw parsedResult.error;
    }
    const { message, code } = extractErrorFromParsed(parsedResult.value, response.status);
    throw new ApiError(message, response.status, code);
  }
  return response.blob();
}

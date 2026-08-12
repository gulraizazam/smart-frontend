/**
 * API client — thin fetch wrapper that:
 *   • unwraps the Laravel envelope { success, data, errors, message } → returns T
 *   • throws ApiError on non-2xx (or success:false), preserving status + field errors
 *   • emits a global "auth:expired" event on 401 so the auth provider can sign-out
 *
 * Supports two auth modes, selected at build time via `VITE_AUTH_MODE`:
 *
 *   cookie (recommended)
 *     — Request uses `credentials: 'include'`; Laravel session cookie
 *       authenticates the call. The XSRF-TOKEN cookie seeded by
 *       `/sanctum/csrf-cookie` is echoed back as `X-XSRF-TOKEN` on
 *       mutating requests. No token lives in sessionStorage.
 *   bearer (default, legacy)
 *     — Pulls a Sanctum PAT from sessionStorage and attaches it as
 *       `Authorization: Bearer …`. Kept for the mobile-app client and
 *       for rollback during the cookie-auth migration.
 *
 * Endpoint shape comes from app/Traits/ApiResponse.php — every API controller
 * returns the same envelope, so callers always type the unwrapped `data`.
 */

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export type AuthMode = 'cookie' | 'bearer' | 'passport';

/**
 * Resolves at module load.
 *
 *   cookie   — Sanctum SPA cookie session (default). No token in storage.
 *   bearer   — legacy Sanctum PAT in sessionStorage.
 *   passport — OAuth2 password grant via /api/v2/auth/login. Stores an
 *              access token + refresh token; the client silently refreshes
 *              on 401 before surfacing auth:expired. This is the mobile
 *              app's target mode.
 *
 * Defaults to `cookie` unless VITE_AUTH_MODE is set explicitly.
 */
const rawAuthMode = (import.meta.env.VITE_AUTH_MODE as string | undefined)?.toLowerCase();
export const AUTH_MODE: AuthMode =
  rawAuthMode === 'bearer' ? 'bearer' : rawAuthMode === 'passport' ? 'passport' : 'cookie';

/**
 * Cookie policy for fetches. Only cookie mode is stateful — it relies on the
 * Laravel session + XSRF-TOKEN cookies, so it must send them. Token modes
 * (bearer / passport) authenticate purely via the `Authorization` header and
 * must stay stateless: sending the session cookie makes Laravel treat the
 * call as cookie-authed and enforce CSRF, which breaks login with a "CSRF
 * token mismatch" when a stale session cookie is present.
 */
const CREDENTIALS: RequestCredentials = AUTH_MODE === 'cookie' ? 'include' : 'omit';

const TOKEN_KEY = 'smart.token';
// Legacy key: pre-rename tabs stored the PAT under this name. Read as a
// fallback so live sessions survive the rename; cleared on next set()/clear()
// so the migration completes silently on first write.
const LEGACY_TOKEN_KEY = 'cutera.token';

/**
 * Bearer PAT lives in localStorage so a new tab of the same origin picks up
 * the existing session — sessionStorage would be per-tab, and admins opening
 * a module in a new tab would land on the login screen. Prod runs against a
 * cross-domain API (frontend and backend on different registrable domains)
 * where Sanctum SPA cookie mode is not viable, so bearer mode is the
 * primary auth path and its ergonomics have to match a normal web session.
 *
 * A stale token still surfaces as 401 → `auth:expired` → `clear()`, so the
 * usual invalidation path is unaffected. sessionStorage is checked on read
 * as a migration fallback for tabs that were signed in before this change.
 */
export const tokenStore = {
  get(): string | null {
    return (
      localStorage.getItem(TOKEN_KEY) ??
      sessionStorage.getItem(TOKEN_KEY) ??
      localStorage.getItem(LEGACY_TOKEN_KEY) ??
      sessionStorage.getItem(LEGACY_TOKEN_KEY)
    );
  },
  set(token: string): void {
    localStorage.setItem(TOKEN_KEY, token);
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
  },
  clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
  },
};

const PASSPORT_ACCESS_KEY = 'smart.passport.access';
const PASSPORT_REFRESH_KEY = 'smart.passport.refresh';
const PASSPORT_EXPIRES_KEY = 'smart.passport.expires';
// Legacy passport keys — read as fallback so an in-flight OAuth session
// survives the rename. Cleared on next set()/clear().
const LEGACY_PASSPORT_ACCESS_KEY = 'cutera.passport.access';
const LEGACY_PASSPORT_REFRESH_KEY = 'cutera.passport.refresh';
const LEGACY_PASSPORT_EXPIRES_KEY = 'cutera.passport.expires';

export type PassportTokens = {
  accessToken: string;
  refreshToken: string;
  /** Absolute epoch-ms at which the access token expires. */
  expiresAt: number;
};

export const passportTokenStore = {
  get(): PassportTokens | null {
    const accessToken =
      sessionStorage.getItem(PASSPORT_ACCESS_KEY) ??
      sessionStorage.getItem(LEGACY_PASSPORT_ACCESS_KEY);
    const refreshToken =
      sessionStorage.getItem(PASSPORT_REFRESH_KEY) ??
      sessionStorage.getItem(LEGACY_PASSPORT_REFRESH_KEY);
    const expiresAtRaw =
      sessionStorage.getItem(PASSPORT_EXPIRES_KEY) ??
      sessionStorage.getItem(LEGACY_PASSPORT_EXPIRES_KEY);
    if (!accessToken || !refreshToken || !expiresAtRaw) return null;
    const expiresAt = Number.parseInt(expiresAtRaw, 10);
    if (!Number.isFinite(expiresAt)) return null;
    return { accessToken, refreshToken, expiresAt };
  },
  set(tokens: PassportTokens): void {
    sessionStorage.setItem(PASSPORT_ACCESS_KEY, tokens.accessToken);
    sessionStorage.setItem(PASSPORT_REFRESH_KEY, tokens.refreshToken);
    sessionStorage.setItem(PASSPORT_EXPIRES_KEY, String(tokens.expiresAt));
    sessionStorage.removeItem(LEGACY_PASSPORT_ACCESS_KEY);
    sessionStorage.removeItem(LEGACY_PASSPORT_REFRESH_KEY);
    sessionStorage.removeItem(LEGACY_PASSPORT_EXPIRES_KEY);
  },
  clear(): void {
    sessionStorage.removeItem(PASSPORT_ACCESS_KEY);
    sessionStorage.removeItem(PASSPORT_REFRESH_KEY);
    sessionStorage.removeItem(PASSPORT_EXPIRES_KEY);
    sessionStorage.removeItem(LEGACY_PASSPORT_ACCESS_KEY);
    sessionStorage.removeItem(LEGACY_PASSPORT_REFRESH_KEY);
    sessionStorage.removeItem(LEGACY_PASSPORT_EXPIRES_KEY);
  },
};

type Envelope<T> = {
  success: boolean;
  status: boolean;
  message: string;
  data: T | null;
  errors: Record<string, string[]> | string[] | [];
};

export class ApiError extends Error {
  public readonly status: number;
  public readonly errors: Record<string, string[]> | string[] | [];
  /** Server's original message, before the 5xx redaction below. */
  public readonly serverMessage: string;
  /**
   * Seconds until the operation can be retried, parsed from the
   * `Retry-After` response header. Present on 429 (throttle) and on
   * 423 (per-account lockout) responses from the login endpoint. Null
   * when the header is absent or malformed — callers should treat null
   * as "retry timing unknown, fall back to a generic message".
   */
  public readonly retryAfterSeconds: number | null;

  constructor(
    message: string,
    status: number,
    errors: ApiError['errors'] = [],
    retryAfterSeconds: number | null = null,
  ) {
    // 5xx messages can leak server internals (stack frames, SQL, hostnames)
    // when Laravel runs in debug mode. The server message is preserved on
    // `.serverMessage` for debugging; what flows to toasts/UI is generic.
    const safeMessage =
      status >= 500 ? 'Something went wrong on our end. Please try again.' : message;
    super(safeMessage);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.serverMessage = message;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** Field-keyed validation errors (422). */
  get fieldErrors(): Record<string, string[]> {
    if (this.errors && !Array.isArray(this.errors)) {
      return this.errors;
    }
    return {};
  }
}

/**
 * Parse a `Retry-After` header value. The HTTP spec allows either an
 * integer of seconds OR an HTTP-date. We support both. Returns null on
 * missing / unparseable values so callers can drop to a generic message.
 */
function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const asInt = Number.parseInt(value, 10);
  if (Number.isFinite(asInt) && asInt >= 0) return asInt;
  const asDate = Date.parse(value);
  if (Number.isFinite(asDate)) {
    return Math.max(0, Math.ceil((asDate - Date.now()) / 1000));
  }
  return null;
}

type RequestOptions = Omit<RequestInit, 'body' | 'method' | 'headers'> & {
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  /**
   * When true, return the raw JSON body instead of unwrapping `.data` from
   * the standard envelope. Use for legacy endpoints (e.g. `/api/leads/datatable`)
   * that return DataTables-style payloads with sibling fields like `meta`,
   * `permissions`, `active_filters` outside the envelope.
   */
  raw?: boolean;
};

/**
 * Read a cookie by name. Needed to forward the XSRF-TOKEN cookie
 * (seeded by `/sanctum/csrf-cookie`) back to Laravel as an
 * `X-XSRF-TOKEN` header so the CSRF middleware accepts mutating calls
 * made over a session cookie.
 */
function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const needle = `${name}=`;
  for (const chunk of document.cookie.split(';')) {
    const trimmed = chunk.trim();
    if (trimmed.startsWith(needle)) {
      return decodeURIComponent(trimmed.slice(needle.length));
    }
  }
  return null;
}

let csrfPromise: Promise<void> | null = null;

/**
 * Ensure the XSRF-TOKEN cookie is present before a mutating cookie-mode
 * call. Idempotent — multiple callers in the same tick share one fetch.
 * Pass `force` to re-seed even when a cookie already exists — used to
 * recover from a stale token that Laravel rejected with a 419.
 */
function ensureCsrfCookie(force = false): Promise<void> {
  if (AUTH_MODE !== 'cookie') return Promise.resolve();
  if (!force && readCookie('XSRF-TOKEN')) return Promise.resolve();
  if (csrfPromise) return csrfPromise;
  csrfPromise = fetch(`${BASE_URL}/sanctum/csrf-cookie`, {
    credentials: 'include',
  })
    .then(() => undefined)
    .finally(() => {
      csrfPromise = null;
    });
  return csrfPromise;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Single-flight refresh. Multiple 401s from concurrent requests will all
 * await the same /api/v2/auth/refresh call; whichever finishes first
 * updates the store, the others reuse the fresh access token.
 */
let passportRefreshPromise: Promise<PassportTokens | null> | null = null;

async function refreshPassportTokens(): Promise<PassportTokens | null> {
  const current = passportTokenStore.get();
  if (!current) return null;

  if (passportRefreshPromise) return passportRefreshPromise;

  passportRefreshPromise = fetch(`${BASE_URL}/api/v2/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: CREDENTIALS,
    body: JSON.stringify({ refresh_token: current.refreshToken }),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const body = (await r.json()) as Envelope<{
        access_token: string;
        refresh_token: string;
        expires_in: number;
      }>;
      if (!body.data?.access_token) return null;
      const tokens: PassportTokens = {
        accessToken: body.data.access_token,
        refreshToken: body.data.refresh_token,
        expiresAt: Date.now() + body.data.expires_in * 1000,
      };
      passportTokenStore.set(tokens);
      return tokens;
    })
    .catch(() => null)
    .finally(() => {
      passportRefreshPromise = null;
    });

  return passportRefreshPromise;
}

/**
 * A fresh URL-safe idempotency key. Sent on every mutating request so the
 * backend's EnsureIdempotency middleware (mounted on the money-write routes)
 * can replay a duplicate delivery instead of writing twice. Call sites that
 * want a STABLE key across user retries (e.g. plan create keyed on the
 * plan's random_id) pass their own `Idempotency-Key` header, which this
 * leaves untouched.
 */
function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through to the timestamp+random fallback
  }
  return `idk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

async function request<T>(
  method: string,
  path: string,
  opts: RequestOptions = {},
): Promise<T> {
  // Attach an Idempotency-Key to mutations unless the caller set one. Done
  // here (not in requestOnce) so the 419 CSRF-replay reuses the SAME key —
  // a retried write must dedupe against its first attempt, not look new.
  if (
    MUTATING_METHODS.has(method.toUpperCase()) &&
    !(opts.headers && 'Idempotency-Key' in opts.headers)
  ) {
    opts = {
      ...opts,
      headers: { ...(opts.headers ?? {}), 'Idempotency-Key': newIdempotencyKey() },
    };
  }
  return requestOnce<T>(method, path, opts, true);
}

async function requestOnce<T>(
  method: string,
  path: string,
  opts: RequestOptions,
  allowRefresh: boolean,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(opts.headers ?? {}),
  };

  if (AUTH_MODE === 'bearer') {
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  } else if (AUTH_MODE === 'passport') {
    const tokens = passportTokenStore.get();
    if (tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  } else if (MUTATING_METHODS.has(method.toUpperCase())) {
    // Cookie mode: seed the CSRF cookie then forward its value as a
    // header on any write. Laravel's VerifyCsrfToken middleware expects
    // `X-XSRF-TOKEN` (URL-decoded) to match the XSRF-TOKEN cookie.
    await ensureCsrfCookie();
    const xsrf = readCookie('XSRF-TOKEN');
    if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
  }

  let body: BodyInit | undefined;
  if (opts.body !== undefined && opts.body !== null) {
    if (opts.body instanceof FormData) {
      body = opts.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
  }

  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  const res = await fetch(url, {
    method,
    headers,
    body,
    signal: opts.signal,
    credentials: CREDENTIALS,
  });

  let json: Envelope<T> | null = null;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    // Non-JSON response — fall through to status-based error.
  }

  // A 419 on a cookie-mode write means the XSRF-TOKEN cookie went stale
  // (the Laravel session aged out while the tab sat idle) — the CSRF
  // middleware rejects it as "CSRF token mismatch". Re-seed a fresh token
  // and replay the write once before surfacing it; the common case is a
  // long-idle tab whose session is still valid.
  if (
    res.status === 419 &&
    AUTH_MODE === 'cookie' &&
    allowRefresh &&
    MUTATING_METHODS.has(method.toUpperCase())
  ) {
    await ensureCsrfCookie(true);
    return requestOnce<T>(method, path, opts, false);
  }

  if (res.status === 401 && AUTH_MODE === 'passport' && allowRefresh) {
    const refreshed = await refreshPassportTokens();
    if (refreshed) {
      return requestOnce<T>(method, path, opts, false);
    }
  }

  // 401 (no/expired auth) or a 419 that survived the re-seed (session
  // truly dead) → drop the user to login rather than leaving them stuck.
  if (res.status === 401 || res.status === 419) {
    window.dispatchEvent(new CustomEvent('auth:expired'));
  }

  // Two envelope shapes are in play across the legacy Laravel app:
  //   ApiResponse       → { success: true|false, status, message, data, errors }
  //   SimpleApiResponse → { status: true|false, message, data }
  // The former has a `success` key; the latter only `status`. Without this
  // fallback, SimpleApiResponse failures returned HTTP 200 were being
  // treated as successes (e.g. "Child records exist, unable to delete"
  // came back silent, the dialog closed cleanly, operator saw nothing).
  const envelopeFailure =
    json !== null &&
    (json.success === false ||
      (json.success === undefined && (json as { status?: unknown }).status === false));

  if (!res.ok || envelopeFailure) {
    const message = json?.message ?? `Request failed (${res.status})`;
    const retryAfterSeconds = parseRetryAfter(res.headers.get('Retry-After'));
    throw new ApiError(message, res.status, json?.errors ?? [], retryAfterSeconds);
  }

  if (opts.raw) {
    return (json as unknown) as T;
  }

  // Success — return unwrapped data. Some endpoints legitimately return
  // null data (e.g. delete operations); cast accordingly.
  return (json?.data ?? null) as T;
}

export const api = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('PATCH', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};

/**
 * Trigger a binary file download (XLSX, PDF, etc) from a JSON-mode
 * endpoint. Bypasses the envelope unwrap because the response is the
 * file itself, not `{ success, data, ... }`. Honours the same auth +
 * CSRF dance as the JSON requests so cookie-mode SPA exports just work.
 *
 * Filename precedence: explicit `filename` arg → `Content-Disposition`
 * `filename=` directive → fallback `download.bin`. Errors surface as
 * `ApiError` so callers can route them through their existing toast.
 */
export async function downloadBlob(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  filename?: string,
): Promise<void> {
  const headers: Record<string, string> = {
    Accept:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream, */*',
  };

  if (AUTH_MODE === 'bearer') {
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  } else if (AUTH_MODE === 'passport') {
    const tokens = passportTokenStore.get();
    if (tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  } else if (method === 'POST') {
    await ensureCsrfCookie();
    const xsrf = readCookie('XSRF-TOKEN');
    if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
  }

  let payload: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  const res = await fetch(url, {
    method,
    headers,
    body: payload,
    credentials: CREDENTIALS,
  });

  if (!res.ok) {
    // Server may still return JSON envelope for errors even though we
    // asked for a binary; try to surface its message if so.
    let message = `Download failed (${res.status})`;
    try {
      const j = (await res.clone().json()) as { message?: string };
      if (j?.message) message = j.message;
    } catch {
      /* not JSON — keep the generic message */
    }
    throw new ApiError(message, res.status, []);
  }

  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') ?? '';
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  const resolved =
    filename ??
    (match ? decodeURIComponent(match[1]) : `download${extensionForMime(blob.type)}`);

  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = resolved;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after a tick so Safari has time to start the download.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * Pick a file extension from a response's MIME type for the download-name
 * fallback. Only used when neither an explicit filename nor a readable
 * `Content-Disposition` is available (e.g. a cross-origin export whose
 * header the server didn't expose) — without it the browser saves an
 * unopenable `download.bin` even though the bytes are a valid xlsx/pdf.
 */
function extensionForMime(mime: string): string {
  const type = mime.split(';')[0].trim().toLowerCase();
  switch (type) {
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return '.xlsx';
    case 'application/vnd.ms-excel':
      return '.xls';
    case 'application/pdf':
      return '.pdf';
    case 'text/csv':
      return '.csv';
    case 'application/zip':
      return '.zip';
    default:
      return '.bin';
  }
}

/**
 * Lower-level helper for endpoints that don't return the JSON envelope
 * (HTML views, inline blob previews). Forwards the same auth + CSRF
 * handling as `request()` so callers don't have to rebuild it. Returns
 * the raw `Response` — caller decides whether to read it as `.text()`,
 * `.blob()`, or `.json()`. Emits `auth:expired` on 401 just like the
 * envelope path.
 *
 * Does not perform passport-mode token refresh on 401 — endpoints that
 * need that should go through the `api.*` helpers.
 */
export async function apiFetch(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(opts.headers ?? {}),
  };

  if (AUTH_MODE === 'bearer') {
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  } else if (AUTH_MODE === 'passport') {
    const tokens = passportTokenStore.get();
    if (tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  } else if (MUTATING_METHODS.has(method.toUpperCase())) {
    await ensureCsrfCookie();
    const xsrf = readCookie('XSRF-TOKEN');
    if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;
  }

  let body: BodyInit | undefined;
  if (opts.body !== undefined && opts.body !== null) {
    if (opts.body instanceof FormData) {
      body = opts.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
  }

  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  const res = await fetch(url, {
    method,
    headers,
    body,
    signal: opts.signal,
    credentials: CREDENTIALS,
  });

  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent('auth:expired'));
  }

  return res;
}

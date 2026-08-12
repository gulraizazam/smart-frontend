import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api, ApiError, downloadBlob, tokenStore } from './api';

describe('tokenStore', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('round-trips token through localStorage', () => {
    expect(tokenStore.get()).toBeNull();
    tokenStore.set('abc123');
    expect(tokenStore.get()).toBe('abc123');
    // Regression: token must land in localStorage (survives a new tab),
    // never sessionStorage (per-tab). A prior version stored it in
    // sessionStorage, which logged admins out when they opened a module
    // in a new tab.
    expect(localStorage.getItem('smart.token')).toBe('abc123');
    expect(sessionStorage.getItem('smart.token')).toBeNull();
    tokenStore.clear();
    expect(tokenStore.get()).toBeNull();
  });

  it('migrates a legacy sessionStorage token on read', () => {
    // Existing signed-in tabs from before the fix keep their token in
    // sessionStorage; the store must still find it so those tabs don't
    // silently sign out until the user re-logs.
    sessionStorage.setItem('smart.token', 'legacy');
    expect(tokenStore.get()).toBe('legacy');
  });

  it('reads a pre-rename token stored under the legacy cutera.token key', () => {
    // Live sessions minted before the cutera→smart rename still have their
    // PAT under localStorage['cutera.token']. The store falls back to it so
    // admins with an active session are not silently logged out by the rename.
    localStorage.setItem('cutera.token', 'legacy-name');
    expect(tokenStore.get()).toBe('legacy-name');
  });

  it('set() migrates a legacy-key token onto the new key and clears the old', () => {
    // First write after the rename should hoist the legacy blob over so the
    // legacy key does not linger as a stale mirror.
    localStorage.setItem('cutera.token', 'legacy-name');
    tokenStore.set('fresh');
    expect(localStorage.getItem('smart.token')).toBe('fresh');
    expect(localStorage.getItem('cutera.token')).toBeNull();
  });

  it('clear() wipes both new-key and legacy-key copies (both storages)', () => {
    localStorage.setItem('smart.token', 'new-a');
    sessionStorage.setItem('smart.token', 'new-b');
    localStorage.setItem('cutera.token', 'legacy-a');
    sessionStorage.setItem('cutera.token', 'legacy-b');
    tokenStore.clear();
    expect(localStorage.getItem('smart.token')).toBeNull();
    expect(sessionStorage.getItem('smart.token')).toBeNull();
    expect(localStorage.getItem('cutera.token')).toBeNull();
    expect(sessionStorage.getItem('cutera.token')).toBeNull();
  });
});

describe('ApiError', () => {
  it('exposes status and field errors', () => {
    const err = new ApiError('Validation failed', 422, { name: ['Required'] });
    expect(err.status).toBe(422);
    expect(err.fieldErrors).toEqual({ name: ['Required'] });
    expect(err.message).toBe('Validation failed');
  });

  it('returns an empty object from fieldErrors when errors is an array', () => {
    const err = new ApiError('Generic', 500, []);
    expect(err.fieldErrors).toEqual({});
  });

  it('handles missing errors gracefully', () => {
    const err = new ApiError('No body', 500);
    expect(err.fieldErrors).toEqual({});
    expect(err.errors).toEqual([]);
  });
});

describe('api client — envelope unwrapping', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mockJson = (status: number, body: unknown) => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  };

  it('unwraps the standard envelope and returns inner data', async () => {
    mockJson(200, { success: true, status: true, message: 'ok', data: { id: 1, name: 'X' }, errors: [] });
    const result = await api.get<{ id: number; name: string }>('/api/test');
    expect(result).toEqual({ id: 1, name: 'X' });
  });

  it('returns the raw body when raw:true is set', async () => {
    // Simulates leads/datatable shape where data sits alongside meta.
    mockJson(200, { data: [{ id: 1 }], meta: { total: 100 }, permissions: {} });
    const result = await api.post<{ data: unknown[]; meta: unknown }>('/api/leads/datatable', {}, { raw: true });
    expect(result).toEqual({ data: [{ id: 1 }], meta: { total: 100 }, permissions: {} });
  });

  it('throws ApiError on non-2xx with status, message, and fieldErrors mapped', async () => {
    mockJson(422, { message: 'Lead name is required.', errors: { name: ['Lead name is required.'] } });
    let caught: unknown;
    try {
      await api.post('/api/leads', {});
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(422);
    expect((caught as ApiError).message).toBe('Lead name is required.');
    expect((caught as ApiError).fieldErrors.name).toEqual(['Lead name is required.']);
  });

  it('throws ApiError when the envelope says success:false even on 200', async () => {
    mockJson(200, { success: false, status: false, message: 'Phone exists', data: null, errors: [] });
    await expect(api.post('/api/leads', {})).rejects.toMatchObject({
      message: 'Phone exists',
      status: 200,
    });
  });

  it('attaches Authorization header when a token is present', async () => {
    tokenStore.set('test-token');
    mockJson(200, { success: true, message: '', data: null, errors: [] });
    await api.get('/api/me');
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const headers = call[1].headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-token');
  });

  it('skips Authorization when no token is set', async () => {
    mockJson(200, { success: true, message: '', data: null, errors: [] });
    await api.get('/api/public');
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const headers = call[1].headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('dispatches auth:expired event on 401', async () => {
    const listener = vi.fn();
    window.addEventListener('auth:expired', listener);
    mockJson(401, { message: 'Invalid Token.' });
    await expect(api.get('/api/leads')).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalled();
    window.removeEventListener('auth:expired', listener);
  });

  it('serialises JSON body with correct Content-Type', async () => {
    mockJson(200, { success: true, message: '', data: null, errors: [] });
    await api.post('/api/leads', { name: 'X', phone: '0301' });
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const headers = call[1].headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(call[1].body).toBe(JSON.stringify({ name: 'X', phone: '0301' }));
  });
});

// Cookie-auth CSRF recovery. The shared test env forces VITE_AUTH_MODE=bearer
// (vitest.config.ts), so these stub it to `cookie` and re-import the module
// fresh — AUTH_MODE resolves once at module load — to exercise the 419 path.
describe('api client — cookie-mode CSRF recovery (419)', () => {
  const json419 = () =>
    new Response(JSON.stringify({ message: 'CSRF token mismatch.' }), {
      status: 419,
      headers: { 'Content-Type': 'application/json' },
    });

  beforeEach(() => {
    vi.stubEnv('VITE_AUTH_MODE', 'cookie');
    vi.resetModules();
    localStorage.clear();
    sessionStorage.clear();
    // A token IS present but stale — so the pre-write seed short-circuits and
    // the first fetch is the write itself (not a csrf prefetch).
    document.cookie = 'XSRF-TOKEN=stale; path=/';
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    document.cookie = 'XSRF-TOKEN=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  it('re-seeds the CSRF token and replays the write once on a 419', async () => {
    const { api } = await import('./api');
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock
      .mockResolvedValueOnce(json419()) // 1: write rejected
      .mockResolvedValueOnce(new Response(null, { status: 204 })) // 2: /sanctum/csrf-cookie re-seed
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, message: 'ok', data: { id: 7 }, errors: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ); // 3: replayed write succeeds

    const result = await api.post<{ id: number }>('/api/treatments', { foo: 'bar' });

    expect(result).toEqual({ id: 7 });
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('/sanctum/csrf-cookie'))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up and dispatches auth:expired after a second 419', async () => {
    const { api, ApiError } = await import('./api');
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    const listener = vi.fn();
    window.addEventListener('auth:expired', listener);
    fetchMock
      .mockResolvedValueOnce(json419()) // 1: write rejected
      .mockResolvedValueOnce(new Response(null, { status: 204 })) // 2: re-seed
      .mockResolvedValueOnce(json419()); // 3: replayed write still rejected → session dead

    await expect(api.post('/api/treatments', {})).rejects.toBeInstanceOf(ApiError);
    expect(listener).toHaveBeenCalled();
    window.removeEventListener('auth:expired', listener);
  });

  it('does not retry a GET 419 (only mutating writes carry CSRF)', async () => {
    const { api, ApiError } = await import('./api');
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(json419());
    await expect(api.get('/api/treatments')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1); // no re-seed, no replay
  });
});

describe('downloadBlob — filename resolution', () => {
  let downloadName: string | undefined;
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    downloadName = undefined;
    vi.stubGlobal('fetch', vi.fn());
    // jsdom implements neither object URLs nor anchor-driven downloads.
    URL.createObjectURL = vi.fn(() => 'blob:mock');
    URL.revokeObjectURL = vi.fn();
    clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloadName = this.download;
      });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clickSpy.mockRestore();
  });

  const mockFile = (mime: string, contentDisposition?: string) => {
    const headers: Record<string, string> = { 'Content-Type': mime };
    if (contentDisposition) headers['Content-Disposition'] = contentDisposition;
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response('file-bytes', { status: 200, headers }),
    );
  };

  it('prefers an explicit filename argument over everything else', async () => {
    mockFile('application/pdf', 'attachment; filename="server-name.pdf"');
    await downloadBlob('GET', '/api/x/export', undefined, 'explicit.xlsx');
    expect(downloadName).toBe('explicit.xlsx');
  });

  it('uses the Content-Disposition filename when no explicit name is given', async () => {
    mockFile(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'attachment; filename="non-converted-report-2026-01-01-to-2026-02-01.xlsx"',
    );
    await downloadBlob('GET', '/api/reports/arrived-not-converted/export');
    expect(downloadName).toBe('non-converted-report-2026-01-01-to-2026-02-01.xlsx');
  });

  it('derives .xlsx from the MIME type when Content-Disposition is unreadable (cross-origin)', async () => {
    // No Content-Disposition header — mirrors a cross-origin export whose
    // header the server never exposed. Must NOT become an unopenable .bin.
    mockFile('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    await downloadBlob('GET', '/api/reports/arrived-not-converted/export');
    expect(downloadName).toBe('download.xlsx');
  });

  it('derives .pdf from the MIME type when no filename is available', async () => {
    mockFile('application/pdf');
    await downloadBlob('GET', '/api/reports/arrived-not-converted/export');
    expect(downloadName).toBe('download.pdf');
  });

  it('falls back to .bin only for an unknown content type', async () => {
    mockFile('application/octet-stream');
    await downloadBlob('GET', '/api/x/export');
    expect(downloadName).toBe('download.bin');
  });
});

describe('api client — Idempotency-Key', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const ok = () =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, status: true, data: {}, errors: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

  const headersOf = (callIndex = 0): Record<string, string> =>
    ((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[callIndex][1] as RequestInit)
      .headers as Record<string, string>;

  it('attaches an Idempotency-Key to a mutating request (POST)', async () => {
    ok();
    await api.post('/api/treatments', { x: 1 });
    expect(headersOf()['Idempotency-Key']).toMatch(/^.{8,128}$/);
  });

  it('does NOT attach an Idempotency-Key to a GET', async () => {
    ok();
    await api.get('/api/treatments');
    expect(headersOf()['Idempotency-Key']).toBeUndefined();
  });

  it('preserves a caller-supplied Idempotency-Key (stable-key call sites)', async () => {
    ok();
    await api.post('/api/packages/savepackages', { random_id: 'RID9' }, {
      headers: { 'Idempotency-Key': 'plan-create-RID9' },
    });
    expect(headersOf()['Idempotency-Key']).toBe('plan-create-RID9');
  });
});

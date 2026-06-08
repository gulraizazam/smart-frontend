import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the Sentry SDK so tests are deterministic + offline. The hoisted object
// keeps the same spies across vi.resetModules() so monitoring always sees them.
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  client: undefined as unknown,
}));

vi.mock('@sentry/react', () => ({
  init: sentry.init,
  captureException: sentry.captureException,
  getClient: () => sentry.client,
  reactRouterV7BrowserTracingIntegration: vi.fn(() => ({ name: 'rr7' })),
  wrapCreateBrowserRouterV7: vi.fn((fn: unknown) => fn),
}));

// DSN is read at module-eval, so load monitoring fresh per case. Load ApiError
// from the SAME post-reset registry so `instanceof ApiError` matches inside it.
async function loadFresh(dsn?: string) {
  vi.resetModules();
  vi.unstubAllEnvs();
  if (dsn !== undefined) vi.stubEnv('VITE_SENTRY_DSN', dsn);
  const mod = await import('@/lib/monitoring');
  const { ApiError } = await import('@/lib/api');
  const apiError = (status: number) =>
    Object.assign(Object.create(ApiError.prototype), { status }) as InstanceType<typeof ApiError>;
  return { ...mod, apiError };
}

beforeEach(() => {
  sentry.init.mockClear();
  sentry.captureException.mockClear();
  sentry.client = undefined;
});

describe('initMonitoring', () => {
  it('no-ops without a DSN', async () => {
    const { initMonitoring } = await loadFresh('');
    initMonitoring();
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it('inits PII-safe: sendDefaultPii off, replay off, commit as release', async () => {
    const { initMonitoring } = await loadFresh('https://k@o0.ingest.sentry.io/1');
    initMonitoring();
    expect(sentry.init).toHaveBeenCalledTimes(1);
    const opts = sentry.init.mock.calls[0][0] as Record<string, unknown>;
    expect(opts.sendDefaultPii).toBe(false);
    expect(opts.replaysSessionSampleRate).toBe(0);
    expect(opts.replaysOnErrorSampleRate).toBe(0);
    expect(opts.release).toBe('dev'); // vitest stamps __APP_COMMIT__ = 'dev'
  });
});

describe('beforeSend — PII + noise gate', () => {
  it('drops expected ApiError statuses (401/403/419/422/429), keeps 5xx', async () => {
    const { __beforeSend, apiError } = await loadFresh('x');
    const evt = () => ({ exception: { values: [] } });
    for (const s of [401, 403, 419, 422, 429]) {
      expect(__beforeSend(evt() as never, { originalException: apiError(s) } as never)).toBeNull();
    }
    expect(__beforeSend(evt() as never, { originalException: apiError(500) } as never)).not.toBeNull();
  });

  it('redacts PII + strips url query, auth headers, cookies, body', async () => {
    const { __beforeSend } = await loadFresh('x');
    const event = {
      message: 'failed for patient a@b.com',
      request: {
        url: '/patients/9?cnic=3520112345671',
        headers: { Authorization: 'Bearer x', 'X-XSRF-TOKEN': 'y' },
        cookies: { s: '1' },
        data: { secret: 1 },
      },
      exception: { values: [{ value: 'cnic 3520112345671 phone 03001234567' }] },
    };
    const out = __beforeSend(event as never, {} as never) as unknown as typeof event;
    expect(out.message).toBe('failed for patient [email]');
    expect(out.request.url).toBe('/patients/9');
    expect(out.request.headers.Authorization).toBeUndefined();
    expect(out.request.headers['X-XSRF-TOKEN']).toBeUndefined();
    expect(out.request.cookies).toBeUndefined();
    expect(out.request.data).toBeUndefined();
    expect(out.exception.values[0].value).toBe('cnic [cnic] phone [phone]');
  });
});

describe('redactPii', () => {
  it('tags cnic, email, phone', async () => {
    const { redactPii } = await loadFresh('x');
    expect(redactPii('3520112345671')).toBe('[cnic]');
    expect(redactPii('a@b.com')).toBe('[email]');
    expect(redactPii('03001234567')).toBe('[phone]');
  });
});

describe('beforeBreadcrumb', () => {
  it('strips url query + redacts message', async () => {
    const { __beforeBreadcrumb } = await loadFresh('x');
    const out = __beforeBreadcrumb(
      { message: 'a@b.com', data: { url: '/x?cnic=3520112345671' } } as never,
    ) as unknown as { message: string; data: { url: string } };
    expect(out.message).toBe('[email]');
    expect(out.data.url).toBe('/x');
  });
});

describe('captureError', () => {
  it('no-ops until init, then forwards with extra context', async () => {
    const { captureError } = await loadFresh('x');
    captureError(new Error('a'));
    expect(sentry.captureException).not.toHaveBeenCalled();
    sentry.client = {}; // simulate an initialised client
    captureError(new Error('b'), { foo: 1 });
    expect(sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { extra: { foo: 1 } });
  });
});

describe('isExpectedApiError', () => {
  it('true for 401/403/419/422/429; false for 5xx and non-ApiError', async () => {
    const { isExpectedApiError, apiError } = await loadFresh('x');
    for (const s of [401, 403, 419, 422, 429]) expect(isExpectedApiError(apiError(s))).toBe(true);
    expect(isExpectedApiError(apiError(500))).toBe(false);
    expect(isExpectedApiError(new Error('x'))).toBe(false);
    expect(isExpectedApiError(null)).toBe(false);
  });
});

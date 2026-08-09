import { describe, it, expect } from 'vitest';
import {
  redactPii,
  isExpectedApiError,
  isMonitoringActive,
  initMonitoring,
  captureError,
  __beforeSend,
  __beforeBreadcrumb,
  wrapCreateBrowserRouter,
} from '@/lib/monitoring';
import { ApiError } from '@/lib/api';

const apiError = (status: number) =>
  Object.assign(Object.create(ApiError.prototype), { status }) as InstanceType<typeof ApiError>;

describe('redactPii', () => {
  it('tags cnic, email, phone', () => {
    expect(redactPii('3520112345671')).toBe('[cnic]');
    expect(redactPii('a@b.com')).toBe('[email]');
    expect(redactPii('03001234567')).toBe('[phone]');
  });
});

describe('isExpectedApiError', () => {
  it('true for 401/403/419/422/429; false for 5xx and non-ApiError', () => {
    for (const s of [401, 403, 419, 422, 429]) expect(isExpectedApiError(apiError(s))).toBe(true);
    expect(isExpectedApiError(apiError(500))).toBe(false);
    expect(isExpectedApiError(new Error('x'))).toBe(false);
    expect(isExpectedApiError(null)).toBe(false);
  });
});

describe('monitoring shim (Sentry removed)', () => {
  it('isMonitoringActive is always false', () => {
    expect(isMonitoringActive()).toBe(false);
  });

  it('initMonitoring is a no-op that does not throw', () => {
    expect(() => initMonitoring()).not.toThrow();
  });

  it('captureError is a no-op that does not throw', () => {
    expect(() => captureError(new Error('x'))).not.toThrow();
    expect(() => captureError(new Error('y'), { foo: 1 })).not.toThrow();
  });

  it('__beforeSend and __beforeBreadcrumb pass through unchanged', () => {
    const evt = { message: 'hi' };
    const crumb = { message: 'hi', data: { url: '/x' } };
    expect(__beforeSend(evt, {})).toBe(evt);
    expect(__beforeBreadcrumb(crumb)).toBe(crumb);
  });

  it('wrapCreateBrowserRouter returns the router factory unchanged (identity)', () => {
    const fake = () => 'router';
    expect(wrapCreateBrowserRouter(fake)).toBe(fake);
  });
});

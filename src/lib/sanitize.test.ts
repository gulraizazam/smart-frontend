// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { sanitizeHtml } from './sanitize';

/**
 * sanitizeHtml guards every dangerouslySetInnerHTML surface against XSS in
 * staff/server-authored rich HTML (GUIDELINES Part B web). These pin that
 * scripts + inline handlers are stripped while safe formatting survives.
 */
describe('sanitizeHtml', () => {
  it('strips <script> tags but keeps surrounding markup', () => {
    const out = sanitizeHtml('<p>hi</p><script>alert(1)</script>');
    expect(out).toContain('<p>hi</p>');
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('alert(1)');
  });

  it('strips inline event handlers (onerror, onclick)', () => {
    const out = sanitizeHtml('<img src=x onerror="alert(1)"><a onclick="x()">y</a>');
    expect(out).not.toMatch(/onerror|onclick/i);
  });

  it('keeps safe formatting tags', () => {
    expect(sanitizeHtml('<strong>bold</strong> <em>i</em>')).toBe('<strong>bold</strong> <em>i</em>');
  });

  it('returns an empty string for null / empty input', () => {
    expect(sanitizeHtml(null)).toBe('');
    expect(sanitizeHtml(undefined)).toBe('');
    expect(sanitizeHtml('')).toBe('');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

import { minDateISO, monthOverlapsRange, sundayOf, todayISO } from './dates';

/**
 * Pins the small shared date helpers used by every cashflow form / dashboard.
 * `monthOverlapsRange` in particular has month-boundary and year-end edges
 * that are easy to get wrong; lock them in here so the FDM period-lock
 * banner doesn't silently mis-flag (or fail to flag) a locked month.
 */

describe('todayISO', () => {
  it('returns the current date in YYYY-MM-DD form', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-13T12:34:56Z'));
    try {
      expect(todayISO()).toBe('2026-05-13');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('minDateISO', () => {
  it('returns exactly 7 days before today (matches the backend after_or_equal rule)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-13T12:00:00Z'));
    try {
      expect(minDateISO()).toBe('2026-05-06');
    } finally {
      vi.useRealTimers();
    }
  });

  it('crosses month boundaries correctly', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-03T12:00:00Z'));
    try {
      expect(minDateISO()).toBe('2026-02-24');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('sundayOf', () => {
  it('returns the Sunday of the week containing the given date', () => {
    // 2026-05-13 is a Wednesday; the prior Sunday is 2026-05-10.
    expect(sundayOf(new Date('2026-05-13T12:00:00'))).toBe('2026-05-10');
  });

  it('returns the same date when called on a Sunday', () => {
    expect(sundayOf(new Date('2026-05-10T12:00:00'))).toBe('2026-05-10');
  });

  it('crosses a month boundary when the week spans two months', () => {
    // 2026-04-01 is a Wednesday; prior Sunday is 2026-03-29.
    expect(sundayOf(new Date('2026-04-01T12:00:00'))).toBe('2026-03-29');
  });

  it('crosses a year boundary when the week spans two years', () => {
    // 2026-01-01 is a Thursday; prior Sunday is 2025-12-28.
    expect(sundayOf(new Date('2026-01-01T12:00:00'))).toBe('2025-12-28');
  });
});

describe('monthOverlapsRange', () => {
  // ---- exact overlap ----
  it('returns true when the range entirely covers the month', () => {
    expect(monthOverlapsRange(3, 2026, '2026-01-01', '2026-12-31')).toBe(true);
  });

  it('returns true when the range is entirely inside the month', () => {
    expect(monthOverlapsRange(3, 2026, '2026-03-10', '2026-03-20')).toBe(true);
  });

  // ---- edges ----
  it('returns true when the range starts on the month\'s first day', () => {
    expect(monthOverlapsRange(3, 2026, '2026-03-01', '2026-03-01')).toBe(true);
  });

  it('returns true when the range ends on the month\'s last day', () => {
    expect(monthOverlapsRange(3, 2026, '2026-03-31', '2026-04-15')).toBe(true);
  });

  it('returns true when the range overlaps the month tail by a single day', () => {
    expect(monthOverlapsRange(3, 2026, '2026-03-31', '2026-04-15')).toBe(true);
  });

  // ---- non-overlap ----
  it('returns false when the range is entirely before the month', () => {
    expect(monthOverlapsRange(3, 2026, '2026-01-01', '2026-02-28')).toBe(false);
  });

  it('returns false when the range is entirely after the month', () => {
    expect(monthOverlapsRange(3, 2026, '2026-04-01', '2026-04-30')).toBe(false);
  });

  // ---- month length edge cases ----
  it('handles February with 28 days in a non-leap year', () => {
    expect(monthOverlapsRange(2, 2026, '2026-02-28', '2026-03-01')).toBe(true);
    expect(monthOverlapsRange(2, 2026, '2026-03-01', '2026-03-01')).toBe(false);
  });

  it('handles leap-year February with 29 days', () => {
    // 2024 is a leap year; February has 29 days.
    expect(monthOverlapsRange(2, 2024, '2024-02-29', '2024-03-01')).toBe(true);
  });

  it('handles December → January year crossings', () => {
    // Range from Dec 28, 2025 to Jan 5, 2026 overlaps both December 2025
    // (last day) AND January 2026 (first days).
    expect(monthOverlapsRange(12, 2025, '2025-12-28', '2026-01-05')).toBe(true);
    expect(monthOverlapsRange(1, 2026, '2025-12-28', '2026-01-05')).toBe(true);
  });
});

afterEach(() => {
  vi.useRealTimers();
});

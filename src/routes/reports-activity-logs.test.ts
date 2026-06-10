// Pin the Activity Logs report's quick-filter date math against the LOCAL
// clock. The presets set `today` to local midnight, so formatting with
// toISOString() (UTC) rolled the day back for users east of GMT — the
// "Today" filter then fetched YESTERDAY's rows. We force a UTC+5 zone here
// so a regression to toISOString() turns this red.
process.env.TZ = 'Asia/Karachi';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { rangeForPreset } from './reports-activity-logs';

describe('rangeForPreset (Asia/Karachi, UTC+5)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('"today" returns the LOCAL date, not the UTC-shifted previous day', () => {
    vi.useFakeTimers();
    // 2026-06-09 02:00 Karachi == 2026-06-08 21:00 UTC. Local midnight of
    // that day is 2026-06-08 19:00 UTC, so the old toISOString() path
    // produced '2026-06-08' — the bug.
    vi.setSystemTime(new Date('2026-06-08T21:00:00Z'));

    expect(rangeForPreset('today')).toEqual({ from: '2026-06-09', to: '2026-06-09' });
  });

  it('"yesterday" is the local day before today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-08T21:00:00Z'));

    expect(rangeForPreset('yesterday')).toEqual({ from: '2026-06-08', to: '2026-06-08' });
  });

  it('"last7" spans the local today and the six prior local days', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-08T21:00:00Z'));

    expect(rangeForPreset('last7')).toEqual({ from: '2026-06-03', to: '2026-06-09' });
  });
});

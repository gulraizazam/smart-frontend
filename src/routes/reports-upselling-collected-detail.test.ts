import { describe, expect, it } from 'vitest';

import { monthLabel } from './reports-upselling-collected-detail';

describe('Collected detail — month label', () => {
  it('renders a YYYY-MM as a human month + year', () => {
    expect(monthLabel('2026-06')).toBe('June 2026');
  });

  it('echoes an unparseable value back instead of "Invalid Date"', () => {
    expect(monthLabel('xx')).toBe('xx');
  });
});

import { describe, expect, it } from 'vitest';

import { collectedRatio, monthLabel, monthRange, rankByCollected, shiftMonth, upsellDrilldownLinks } from './reports-upselling';

/**
 * Pure display/period logic for the report. The heavy cash-allocation math is
 * pinned on the backend (CollectedAllocator / UpsellCollectedBuilder); these
 * cover the per-row derivations and the shared month filter.
 */
describe('Upselling report — helpers', () => {
  it('collectedRatio is the collected % of booked, rounded', () => {
    expect(collectedRatio(100, 50)).toBe(50);
    expect(collectedRatio(80, 60)).toBe(75);
    expect(collectedRatio(100, 130)).toBe(130); // over-collection can exceed 100%
  });

  it('collectedRatio is null when nothing was booked', () => {
    expect(collectedRatio(0, 0)).toBeNull();
    expect(collectedRatio(0, 25)).toBeNull();
  });

  it('monthLabel renders a YYYY-MM as a human month + year', () => {
    expect(monthLabel('2026-05')).toBe('May 2026');
    expect(monthLabel('not-a-month')).toBe('not-a-month');
  });

  it('monthRange turns a month into its first/last calendar day (drives the Booked query)', () => {
    expect(monthRange('2026-05')).toEqual({ from: '2026-05-01', to: '2026-05-31' });
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' }); // non-leap
    expect(monthRange('2026-06')).toEqual({ from: '2026-06-01', to: '2026-06-30' }); // 30-day month
  });

  describe('shiftMonth (the navigator arrows)', () => {
    it('steps a month forward and back', () => {
      expect(shiftMonth('2026-06', 1)).toBe('2026-07');
      expect(shiftMonth('2026-06', -1)).toBe('2026-05');
    });

    it('rolls the year over at Dec/Jan', () => {
      expect(shiftMonth('2026-12', 1)).toBe('2027-01');
      expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    });

    it('clamps at max — cannot step past the current month', () => {
      expect(shiftMonth('2026-06', 1, '2026-06')).toBe('2026-06'); // already at the cap → unchanged
      expect(shiftMonth('2026-05', 1, '2026-06')).toBe('2026-06'); // up to the cap is allowed
      expect(shiftMonth('2026-06', -1, '2026-06')).toBe('2026-05'); // backward is never clamped
    });
  });

  /**
   * Regression: the doctor-name link used to point at the COLLECTED ledger,
   * which is empty until cash arrives — so clicking a doctor with booked-but-
   * uncollected upsells opened a blank page. The doctor link must open the
   * upsold-SERVICES detail (date-range based); only the Collected amount goes
   * to the cash ledger (month based).
   */
  describe('upsellDrilldownLinks (row drill-downs)', () => {
    it('doctor link opens the upsold-services detail for the month range', () => {
      const { doctorHref } = upsellDrilldownLinks({ month: '2026-06', centreIds: [] });
      expect(doctorHref(42)).toBe('/reports/upselling/doctor/42?from=2026-06-01&to=2026-06-30');
    });

    it('collected link opens the cash ledger for the month', () => {
      const { collectedHref } = upsellDrilldownLinks({ month: '2026-06', centreIds: [] });
      expect(collectedHref(42)).toBe('/reports/upselling/collected/42?month=2026-06');
    });

    it('threads the selected centres onto both links', () => {
      const { doctorHref, collectedHref } = upsellDrilldownLinks({ month: '2026-05', centreIds: [3, 5] });
      // URLSearchParams encodes the comma as %2C; the detail pages split on ','.
      expect(doctorHref(7)).toBe('/reports/upselling/doctor/7?from=2026-05-01&to=2026-05-31&centres=3%2C5');
      expect(collectedHref(7)).toBe('/reports/upselling/collected/7?month=2026-05&centres=3%2C5');
    });
  });

  describe('rankByCollected (the combined table order)', () => {
    it('sorts doctors by Collected, highest first', () => {
      const rows = [
        { doctor_id: 1, collected_amount: 100 },
        { doctor_id: 2, collected_amount: 500 },
        { doctor_id: 3, collected_amount: 250 },
      ];
      expect(rankByCollected(rows).map((r) => r.doctor_id)).toEqual([2, 3, 1]);
    });

    it('does not mutate the input array', () => {
      const rows = [
        { doctor_id: 1, collected_amount: 1 },
        { doctor_id: 2, collected_amount: 9 },
      ];
      rankByCollected(rows);
      expect(rows.map((r) => r.doctor_id)).toEqual([1, 2]); // original order preserved
    });
  });
});

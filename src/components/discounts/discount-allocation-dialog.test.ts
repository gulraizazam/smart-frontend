import { describe, expect, it } from 'vitest';

import { buildSimpleAllocationPayload, type DraftAllocation } from './discount-allocation-dialog';

/**
 * Pins the simple-allocation save payload. The regression: simple Fixed/
 * Percentage allocations were tagged slug='custom', which routed them through
 * the operator-entered, percentage-oriented validation that rejected fixed
 * rupee amounts on a plan ("limit exceed"). They must be 'default' (auto-apply).
 */
describe('buildSimpleAllocationPayload', () => {
  const draft: DraftAllocation = {
    key: 'k1',
    locationId: 3,
    locationName: 'Johar Town',
    isConfigurable: false,
    type: 'Fixed',
    amount: 1000,
    serviceIds: [10, 11],
  };

  it('tags the allocation as default (auto-apply), never custom', () => {
    const payload = buildSimpleAllocationPayload(7, draft);
    expect(payload.allocation_slug).toBe('default');
  });

  it('carries the per-centre type, amount, services and discount id', () => {
    const payload = buildSimpleAllocationPayload(7, draft);
    expect(payload).toMatchObject({
      discount_id: 7,
      location_id: 3,
      allocation_type: 'Fixed',
      allocation_amount: 1000,
      service_ids: [10, 11],
    });
  });

  it('defaults service_ids to an empty array when none are picked', () => {
    const payload = buildSimpleAllocationPayload(7, { ...draft, serviceIds: undefined });
    expect(payload.service_ids).toEqual([]);
  });
});

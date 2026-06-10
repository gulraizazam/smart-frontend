import { describe, it, expect } from 'vitest';
import { buildSimpleAllocationPayload } from './discount-allocation-dialog';

/**
 * `allocation_slug` is what distinguishes a fixed/percentage auto-rate
 * ('default') from an operator-set cap ('custom' — "up to X%"). The plan-side
 * custom Type/Value fields and the server's cap enforcement only engage when
 * this is 'custom', so the threading from the allocation form is pinned here.
 * A plain fixed/percentage rate must stay 'default' (guards against the old
 * bug where every simple allocation was tagged 'custom').
 */
describe('buildSimpleAllocationPayload', () => {
  const base = {
    key: 'k1',
    locationId: 3,
    locationName: 'Centre A',
    isConfigurable: false as const,
    amount: 50,
    serviceIds: [10, 11],
    serviceCount: 2,
  };

  it('sends slug "custom" for a custom (up-to cap) allocation', () => {
    const body = buildSimpleAllocationPayload(7, { ...base, type: 'Percentage', slug: 'custom' });
    expect(body).toMatchObject({
      discount_id: 7,
      location_id: 3,
      allocation_type: 'Percentage',
      allocation_amount: 50,
      allocation_slug: 'custom',
      service_ids: [10, 11],
    });
  });

  it('sends slug "default" for a plain percentage rate', () => {
    const body = buildSimpleAllocationPayload(7, { ...base, type: 'Percentage', slug: 'default' });
    expect(body.allocation_slug).toBe('default');
  });

  it('sends slug "default" for a fixed rate', () => {
    const body = buildSimpleAllocationPayload(7, { ...base, type: 'Fixed', slug: 'default', amount: 500 });
    expect(body.allocation_slug).toBe('default');
    expect(body.allocation_type).toBe('Fixed');
  });

  it('defaults slug to "default" when a draft omits it (back-compat)', () => {
    const body = buildSimpleAllocationPayload(7, { ...base, type: 'Percentage' });
    expect(body.allocation_slug).toBe('default');
  });

  it('falls back service_ids to an empty array when absent', () => {
    const { serviceIds: _omit, ...noSvc } = base;
    void _omit;
    const body = buildSimpleAllocationPayload(7, { ...noSvc, type: 'Percentage', slug: 'default' });
    expect(body.service_ids).toEqual([]);
  });
});

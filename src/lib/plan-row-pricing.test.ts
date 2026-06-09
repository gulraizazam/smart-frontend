import { describe, expect, it } from 'vitest';
import { deriveRowPricing } from './plan-row-pricing';

/**
 * Pins the crm2-parity rule for the Regular/Discount columns: both come
 * from the stored `package_bundles` row (service_price / discount_price),
 * NEVER from the live catalog. This is the invariant that fixes the
 * overloaded-`bundle_id` collision (a single-service line whose id also
 * exists as a bundles.id must not show that bundle's catalog price).
 */
describe('deriveRowPricing', () => {
  it('is collision-immune: ignores any live catalog value, returns stored service_price/discount_price', () => {
    // Simulates the bug shape: the row ALSO carries an unrelated catalog
    // bundle (services_price 49,980) because bundle_id collided with a
    // bundles.id. The helper must return the stored 34,986 / 0, not 49,980.
    const rowWithStrayCatalog = {
      service_price: 34986,
      discount_price: 0,
      bundle: { services_price: 49980, price: 34986 },
      services_price: 49980,
    };
    expect(deriveRowPricing(rowWithStrayCatalog)).toEqual({
      regularPrice: 34986,
      discountDelta: 0,
    });
  });

  it('uses the raw stored discount_price, not a computed regular-minus-net delta', () => {
    // Prod plan 50602: service_price 14,995, discount_price 30 (the raw
    // stored markdown). crm2 shows Discount = 30, not 14,995 − net.
    expect(deriveRowPricing({ service_price: 14995, discount_price: 30 })).toEqual({
      regularPrice: 14995,
      discountDelta: 30,
    });
  });

  it('coerces string-serialized decimals to numbers', () => {
    expect(deriveRowPricing({ service_price: '14995.00', discount_price: '30.00' })).toEqual({
      regularPrice: 14995,
      discountDelta: 30,
    });
  });

  it('treats null/undefined as zero', () => {
    expect(deriveRowPricing({ service_price: null, discount_price: undefined })).toEqual({
      regularPrice: 0,
      discountDelta: 0,
    });
    expect(deriveRowPricing({})).toEqual({ regularPrice: 0, discountDelta: 0 });
  });

  it('passes through a genuine zero', () => {
    expect(deriveRowPricing({ service_price: 0, discount_price: 0 })).toEqual({
      regularPrice: 0,
      discountDelta: 0,
    });
  });
});

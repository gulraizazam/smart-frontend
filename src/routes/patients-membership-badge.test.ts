// test-sync: no-subject — behaviour-scoped test (covers a feature flow, not one source file)
import { describe, expect, it } from 'vitest';
import { membershipBadge } from './patients';

/**
 * The patients list shows a per-tier membership chip: Gold tiers read
 * "Gold Member" in gold, Student reads "Student Member" in blue, and any
 * other tier falls back to its own name (or plain "Member") in blue.
 */
describe('membershipBadge', () => {
  it('labels Gold Membership as a gold "Gold Member" chip', () => {
    expect(membershipBadge('Gold Membership')).toEqual({ label: 'Gold Member', variant: 'warning' });
  });

  it('treats Renewal - Gold Membership as Gold too', () => {
    expect(membershipBadge('Renewal - Gold Membership')).toEqual({
      label: 'Gold Member',
      variant: 'warning',
    });
  });

  it('labels Student Membership as a blue "Student Member" chip', () => {
    expect(membershipBadge('Student Membership')).toEqual({
      label: 'Student Member',
      variant: 'brand',
    });
  });

  it('falls back to the raw type name in blue for other tiers', () => {
    expect(membershipBadge('VIP Membership')).toEqual({ label: 'VIP Membership', variant: 'brand' });
  });

  it('falls back to a plain "Member" when the type is missing', () => {
    expect(membershipBadge(null)).toEqual({ label: 'Member', variant: 'brand' });
    expect(membershipBadge(undefined)).toEqual({ label: 'Member', variant: 'brand' });
  });
});

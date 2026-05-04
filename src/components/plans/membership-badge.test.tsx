import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MembershipBadge, type MembershipInfo } from './membership-badge';

/**
 * MembershipBadge renders the Gold / Student / Referral / etc. pill on
 * the patient row in the plans datatable and the patient header. The
 * three-way Active / Inactive / Expired status semantics are
 * load-bearing — operators decide whether to apply a member discount
 * based on this badge — and have regressed twice:
 *
 *   1. Inactive memberships (never-activated, end_date NULL) wrongly
 *      rendered as "Expired" because the original code collapsed NULL
 *      end_date into the past-date branch. A patient who'd bought a
 *      student card but hadn't paid would visually look like their
 *      card had once been valid and then lapsed — totally wrong.
 *   2. Type label shifted between "Membership" and "Member"
 *      depending on copy reviews. Pinned to "Member" because the
 *      badge describes the PATIENT, not the product.
 *
 * These tests pin both. PlanDatatableResource.formatMembership is the
 * upstream source of the typed shape — its unit test would belong on
 * the Laravel side.
 */
describe('MembershipBadge', () => {
  const make = (overrides: Partial<MembershipInfo> = {}): MembershipInfo => ({
    type: 'Gold Membership',
    code: 'GA0001',
    status: 'Active',
    is_referral: false,
    end_date: '2027-05-02',
    ...overrides,
  });

  it('renames "Membership" to "Member" so the label describes the patient, not the product', () => {
    render(<MembershipBadge membership={make({ type: 'Gold Membership' })} />);
    expect(screen.getByText('Gold Member')).toBeInTheDocument();
    expect(screen.queryByText('Gold Membership')).not.toBeInTheDocument();
  });

  it('handles "Renewal-Gold" / "Renewal-Student" prefixes', () => {
    render(<MembershipBadge membership={make({ type: 'Renewal-Student Membership' })} />);
    expect(screen.getByText('Renewal-Student Member')).toBeInTheDocument();
  });

  it('renders "Ref" instead of the underlying type for referrals (referrals are always Gold-tier)', () => {
    render(<MembershipBadge membership={make({ type: 'Gold Membership', is_referral: true })} />);
    expect(screen.getByText('Ref')).toBeInTheDocument();
    expect(screen.queryByText('Gold Member')).not.toBeInTheDocument();
  });

  it('shows the assigned membership code as a chip', () => {
    render(<MembershipBadge membership={make({ code: 'CA0443' })} />);
    expect(screen.getByText('CA0443')).toBeInTheDocument();
  });

  it('omits the code chip when no code is assigned', () => {
    render(<MembershipBadge membership={make({ code: null })} />);
    expect(screen.queryByText(/^[A-Z]{2}\d{4}$/)).not.toBeInTheDocument();
  });

  it('tooltip suffix says "expires <date>" for an Active card with future end_date', () => {
    render(<MembershipBadge membership={make({ status: 'Active', end_date: '2027-05-02' })} />);
    const pill = screen.getByText('Gold Member').closest('span[title]');
    expect(pill?.getAttribute('title')).toMatch(/expires .+, 2027/);
  });

  it('tooltip suffix says "expired <date>" for an Expired card', () => {
    render(<MembershipBadge membership={make({ status: 'Expired', end_date: '2024-04-15' })} />);
    const pill = screen.getByText('Gold Member').closest('span[title]');
    expect(pill?.getAttribute('title')).toMatch(/expired .+, 2024/);
  });

  it('tooltip suffix says "not activated yet" for an Inactive (never-activated) card — NOT "expired"', () => {
    // The bug: NULL end_date collapsed into "Expired". Pin "not
    // activated yet" so a never-paid student membership doesn't look
    // like a lapsed Gold to an operator scanning the patient list.
    render(<MembershipBadge membership={make({ status: 'Inactive', end_date: null })} />);
    const pill = screen.getByText('Gold Member').closest('span[title]');
    expect(pill?.getAttribute('title')).toContain('not activated yet');
    expect(pill?.getAttribute('title')).not.toContain('expired');
  });

  it('Inactive without an end_date still renders the badge — does not throw', () => {
    // Defensive: end_date is optional in the typed shape; legacy rows
    // sometimes omit it entirely. Component must still render the
    // pill (with no expiry suffix).
    render(<MembershipBadge membership={make({ status: 'Inactive', end_date: undefined })} />);
    expect(screen.getByText('Gold Member')).toBeInTheDocument();
  });
});

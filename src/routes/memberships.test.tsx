import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the new "Consumption history" row action on the Memberships list: it
 * shows for an assigned card only when the user holds `memberships.detail.view`
 * (the same gate the backend endpoint enforces), and is hidden otherwise.
 */

const { mockHas, rowState } = vi.hoisted(() => ({
  mockHas: vi.fn<(g: string) => boolean>(),
  rowState: { isReferral: false },
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: mockHas, hasAny: () => false, list: [], isSuperAdmin: false }),
}));

const membershipRow = {
  id: 1,
  code: 'GOLD-001',
  active: true,
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  membership_type_id: 'Gold Membership',
  membership_type_id_raw: 5,
  is_student_membership: false,
  patient: 'Jane Doe',
  patient_id: 99,
  patient_phone: '+923001234567',
  is_referral: false,
  assigned_at: '2026-01-01',
  created_at: '2026-01-01',
};

vi.mock('@/lib/memberships-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/memberships-api')>('@/lib/memberships-api');
  return {
    ...actual,
    useMembershipsDatatable: () => ({
      data: {
        data: [{ ...membershipRow, is_referral: rowState.isReferral }],
        meta: { total: 1, page: 1 },
        permissions: {},
        filter_values: { membershipType: {} },
      },
      isLoading: false,
      isFetching: false,
    }),
  };
});

// Child dialogs fetch their own data on open — stub them to keep this a unit test.
vi.mock('@/components/memberships/membership-form-dialog', () => ({ MembershipFormDialog: () => null }));
vi.mock('@/components/memberships/membership-bulk-codes-dialog', () => ({ MembershipBulkCodesDialog: () => null }));
vi.mock('@/components/memberships/membership-consumption-dialog', () => ({ MembershipConsumptionDialog: () => null }));

import MembershipsPage from './memberships';

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <MembershipsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function grant(...gates: string[]) {
  const set = new Set(gates);
  mockHas.mockImplementation((g: string) => set.has(g));
}

afterEach(() => {
  mockHas.mockReset();
  rowState.isReferral = false;
});

describe('MembershipsPage — consumption action gating', () => {
  it('shows the Consumption history action for an assigned card with memberships.detail.view', () => {
    grant('memberships.list.view', 'memberships.detail.view');
    renderPage();
    expect(screen.getAllByText('GOLD-001').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Consumption history' })).toBeInTheDocument();
  });

  it('hides the Consumption history action without memberships.detail.view', () => {
    grant('memberships.list.view'); // view list, but not detail
    renderPage();
    expect(screen.getAllByText('GOLD-001').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Consumption history' })).toBeNull();
  });

  it('shows the patient name with a copyable C-id and phone alongside it', () => {
    grant('memberships.list.view');
    renderPage();
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    // C-id is rendered as a click-to-copy button.
    expect(screen.getByRole('button', { name: /Copy patient id C-99/ })).toBeInTheDocument();
    // Phone shows next to it, also click-to-copy.
    expect(screen.getByRole('button', { name: /Copy phone number/ })).toBeInTheDocument();
    expect(screen.getAllByText('+923001234567').length).toBeGreaterThan(0);
  });

  it('shows a Ref badge for referral patients', () => {
    rowState.isReferral = true;
    grant('memberships.list.view');
    renderPage();
    expect(screen.getByText('Ref')).toBeInTheDocument();
  });

  it('does not show a Ref badge for a non-referral patient', () => {
    grant('memberships.list.view');
    renderPage();
    expect(screen.queryByText('Ref')).toBeNull();
  });
});

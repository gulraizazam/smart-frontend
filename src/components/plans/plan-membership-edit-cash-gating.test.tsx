// test-sync: no-subject — behaviour-scoped test (covers a feature flow, not one source file)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Cash gating on the membership edit dialog. The rule (matches the regular
 * plan dialog + the backend): recording a NEW payment is allowed for anyone
 * who can edit the plan (plans.edit), while editing/deleting payments already
 * on the ledger needs the cash-edit/delete perms. FDM has plans.edit but no
 * cash perms — so they must see "Add payment" (no blocking banner) yet get no
 * edit pencil on recorded payments.
 */

const { editMock, createMock } = vi.hoisted(() => ({
  editMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  createMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/plan-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/plan-api')>('@/lib/plan-api');
  return {
    ...actual,
    fetchPlanEditData: editMock,
    fetchPlanCreateData: createMock,
    updateMembershipPlan: vi.fn(),
    deletePackageAdvance: vi.fn(),
  };
});

import { PlanMembershipEditDialog } from './plan-membership-edit-dialog';

// A part-paid Gold membership: total 10,000, one recorded payment of 4,000 →
// 6,000 outstanding, so the add-payment section is in scope.
const EDIT_DATA = {
  package: { id: 1, patient_id: 5, location_id: 2, appointment_id: 9 },
  packagebundles: [
    {
      tax_including_price: 10000,
      membership_type_id: 3,
      membership_type_name: 'Gold Membership',
      membership_code: 'CA-1',
    },
  ],
  packageadvances: [
    { id: 77, cash_flow: 'in', cash_amount: 4000, is_cancel: 0, is_adjustment: 0 },
  ],
  is_settled: false,
};

const CREATE_DATA = { paymentmodes: { 1: 'Cash' } };

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  editMock.mockReset();
  createMock.mockReset();
});

describe('PlanMembershipEditDialog cash gating', () => {
  it('lets a record-payment role take the outstanding payment without an edit-cash perm', async () => {
    editMock.mockResolvedValue(EDIT_DATA);
    createMock.mockResolvedValue(CREATE_DATA);

    render(
      wrap(
        <PlanMembershipEditDialog
          packageId={1}
          open
          onOpenChange={() => {}}
          canRecordPayment
          canEditExistingCash={false}
          canDeleteCash={false}
        />,
      ),
    );

    // Add-payment section is shown…
    expect(await screen.findByText('Add payment')).toBeInTheDocument();
    // …and the old "your role doesn't allow recording payments" banner is gone.
    expect(screen.queryByText(/doesn't allow recording/i)).not.toBeInTheDocument();
    // Recorded payments stay read-only: no edit pencil.
    expect(screen.queryByRole('button', { name: /edit payment/i })).not.toBeInTheDocument();
  });

  it('shows the blocking notice only when the role cannot record payments', async () => {
    editMock.mockResolvedValue(EDIT_DATA);
    createMock.mockResolvedValue(CREATE_DATA);

    render(
      wrap(
        <PlanMembershipEditDialog
          packageId={1}
          open
          onOpenChange={() => {}}
          canRecordPayment={false}
          canEditExistingCash={false}
          canDeleteCash={false}
        />,
      ),
    );

    await waitFor(() => expect(editMock).toHaveBeenCalled());
    expect(await screen.findByText(/doesn't allow recording/i)).toBeInTheDocument();
    expect(screen.queryByText('Add payment')).not.toBeInTheDocument();
  });
});

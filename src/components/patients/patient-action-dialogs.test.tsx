import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the Add-referral dialog's behaviour, which had regressed:
 *
 *   1. The submit posted `{ code }`, but the backend AddReferralRequest
 *      requires `membership_code` — every save 422'd. Test pins the field.
 *   2. Success/failure produced NO visible message — the dialog just
 *      closed. Tests pin the success + error toasts.
 *   3. The invalidation used a numeric patientId key, but the patient
 *      detail query keys its id as a STRING (from useParams), so the
 *      refresh never matched and the page stayed stale until reload.
 *      Test pins the prefix-key invalidation that fixes real-time refresh.
 *   4. The "X of 2 used" hint must disable submit when limit_reached.
 */

const { getMock, postMock, toastSuccess, toastError } = vi.hoisted(() => ({
  getMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  postMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, get: getMock, post: postMock } };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: toastSuccess, error: toastError },
}));

// Strip the 250ms debounce so the count lookup fires synchronously on type.
vi.mock('@/lib/use-debounced-value', () => ({
  useDebouncedValue: (v: unknown) => v,
}));

import { ApiError } from '@/lib/api';
import { AddReferralDialog } from './patient-action-dialogs';

function renderWithClient(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
  return { invalidateSpy };
}

afterEach(() => {
  getMock.mockReset();
  postMock.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

describe('AddReferralDialog', () => {
  it('posts { membership_code }, toasts success, and invalidates the patient detail query', async () => {
    getMock.mockResolvedValue({ code: 'CA4850', count: 0, max: 2, limit_reached: false });
    postMock.mockResolvedValue({});

    const { invalidateSpy } = renderWithClient(
      <AddReferralDialog patientId={42} open onOpenChange={() => {}} />,
    );

    fireEvent.change(screen.getByLabelText(/Parent membership code/i), {
      target: { value: 'ca4850' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add referral/i }));

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith('/api/patients/42/addreferral', {
      membership_code: 'CA4850',
    });

    // Success confirmation toast.
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Referral added.'));

    // Prefix key — matches the detail query whose id is a string, so the
    // referral shows without a manual reload.
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['patients', 'detail'] });
  });

  it('toasts the server rejection message verbatim on failure', async () => {
    getMock.mockResolvedValue({ code: 'CA4850', count: 0, max: 2, limit_reached: false });
    postMock.mockRejectedValue(
      new ApiError('Referrals can only be created for Gold Membership type.', 422, []),
    );

    renderWithClient(<AddReferralDialog patientId={42} open onOpenChange={() => {}} />);

    fireEvent.change(screen.getByLabelText(/Parent membership code/i), {
      target: { value: 'CA4850' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add referral/i }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Referrals can only be created for Gold Membership type.',
      ),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('disables submit and warns when the code already has its max referrals', async () => {
    getMock.mockResolvedValue({ code: 'CA4850', count: 2, max: 2, limit_reached: true });

    renderWithClient(<AddReferralDialog patientId={42} open onOpenChange={() => {}} />);

    fireEvent.change(screen.getByLabelText(/Parent membership code/i), {
      target: { value: 'CA4850' },
    });

    expect(await screen.findByText(/Limit reached — 2 of 2 referrals used\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add referral/i })).toBeDisabled();
    expect(postMock).not.toHaveBeenCalled();
  });
});

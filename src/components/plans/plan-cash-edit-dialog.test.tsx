import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PlanCashEditDialog } from './plan-cash-edit-dialog';

/**
 * PlanCashEditDialog edits one package_advances row. Two behaviours matter:
 *   1. Save stays DISABLED until a field actually moves off the loaded value
 *      — without this the button armed the moment the form hydrated and an
 *      idle click re-posted the same payload.
 *   2. Per-field permission gates render the field read-only (not hidden) so
 *      an operator without edit rights still sees the current value.
 */
const { getMock, putMock } = vi.hoisted(() => ({ getMock: vi.fn(), putMock: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: { get: getMock, put: putMock, post: vi.fn(), delete: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

const EDIT_RESP = {
  pack_adv_info: { id: 50, cash_amount: 1000, payment_mode_id: 2, created_at: '2026-05-01T10:00:00Z' },
  package_id: 9,
  paymentmodes: [{ id: 1, name: 'Cash' }, { id: 2, name: 'Card' }],
};

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { qc, ui: <QueryClientProvider client={qc}>{children}</QueryClientProvider> };
}

afterEach(() => {
  getMock.mockReset();
  putMock.mockReset();
});

describe('PlanCashEditDialog', () => {
  it('hydrates from the loaded row and keeps Save disabled until something changes, then PUTs the edited payload', async () => {
    getMock.mockResolvedValue(EDIT_RESP);
    putMock.mockResolvedValue({});

    render(wrap(<PlanCashEditDialog packageId={9} advanceId={50} open onOpenChange={vi.fn()} />).ui);

    const amount = await screen.findByDisplayValue('1000');
    const save = screen.getByRole('button', { name: /save/i });
    // Hydrated but unchanged -> Save is inert (no idle re-post).
    expect(save).toBeDisabled();

    fireEvent.change(amount, { target: { value: '1200' } });
    expect(save).toBeEnabled();

    fireEvent.click(save);
    // mutate() runs the mutationFn in a microtask — await the PUT.
    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith('/api/packages/edit_cash/store', {
        package_advances_id: 50,
        package_id: 9,
        payment_mode_id: 2,
        cash_amount: 1200,
        created_at: '2026-05-01',
      }),
    );
  });

  it('renders the amount field read-only when the amount permission is withheld', async () => {
    getMock.mockResolvedValue(EDIT_RESP);
    render(
      wrap(
        <PlanCashEditDialog
          packageId={9}
          advanceId={50}
          open
          onOpenChange={vi.fn()}
          permissions={{ paymentMode: true, amount: false, date: true }}
        />,
      ).ui,
    );
    const amount = await screen.findByDisplayValue('1000');
    expect(amount).toHaveAttribute('readonly');
  });

  it('invalidates the real global list key (plans-global) after an edit so paid/outstanding refresh', async () => {
    getMock.mockResolvedValue(EDIT_RESP);
    putMock.mockResolvedValue({});

    const { qc, ui } = wrap(
      <PlanCashEditDialog packageId={9} advanceId={50} open onOpenChange={vi.fn()} />,
    );
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    render(ui);

    const amount = await screen.findByDisplayValue('1000');
    fireEvent.change(amount, { target: { value: '1200' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(putMock).toHaveBeenCalled());

    const keys = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    // The global plans list is keyed ['plans-global', ...]; the old
    // ['plans','global'] matched nothing and left the list stale.
    expect(keys).toContain(JSON.stringify(['plans-global']));
    expect(keys).not.toContain(JSON.stringify(['plans', 'global']));
    // Also refresh the open edit dialog's form-data so membership/plan edit
    // totals reconcile after a payment edit (the membership dialog doesn't
    // refetch on its own).
    expect(keys).toContain(JSON.stringify(['plans', 'edit', 'form-data', 9]));
  });
});

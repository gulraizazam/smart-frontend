import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the lock-period dialog (Plan A Phase 1):
 *   - Pre-populates with the previous calendar month + current year.
 *   - Submit calls `lockPeriod(month, year)` with the chosen values.
 *   - Server validation errors surface via the form-dialog-mutation flow
 *     (the standard `useFormDialogMutation` wires this up — we just check
 *     that the dialog renders the correct title and that lockPeriod is
 *     invoked with the right shape).
 */

const { lockPeriodMock } = vi.hoisted(() => ({
  lockPeriodMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(
    () => Promise.resolve({ id: 1, month: 1, year: 2025 }),
  ),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    lockPeriod: lockPeriodMock,
  };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { PeriodLockFormDialog } from './period-lock-form-dialog';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  lockPeriodMock.mockReset();
  lockPeriodMock.mockImplementation(() => Promise.resolve({ id: 1, month: 1, year: 2025 }));
});

describe('PeriodLockFormDialog', () => {
  it('renders the dialog title and the two field labels', async () => {
    render(wrap(<PeriodLockFormDialog open onOpenChange={() => {}} />));

    expect(await screen.findByText('Lock a period')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Month/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Year/i)).toBeInTheDocument();
  });

  it('submits with the user-picked month and year', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(wrap(<PeriodLockFormDialog open onOpenChange={onOpenChange} />));

    // Switch month away from the default so the form is dirty.
    const month = screen.getByLabelText(/^Month/i);
    await user.selectOptions(month, '3');

    await user.click(screen.getByRole('button', { name: /Lock period/i }));

    await waitFor(() => {
      expect(lockPeriodMock).toHaveBeenCalled();
    });
    const args = lockPeriodMock.mock.calls[0]!;
    expect(args[0]).toBe(3);
    // Year is whatever year the dropdown defaulted to (current calendar year).
    expect(typeof args[1]).toBe('number');

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('keeps the submit button disabled until the form is dirty', async () => {
    render(wrap(<PeriodLockFormDialog open onOpenChange={() => {}} />));

    const submit = await screen.findByRole('button', { name: /Lock period/i });
    expect(submit).toBeDisabled();
  });
});

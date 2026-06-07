import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PlanLogDialog } from './plan-log-dialog';

/**
 * PlanLogDialog is the read-only finance audit log. Pinned behaviour:
 * an empty log shows a clear empty state; flag badges are derived from
 * 0/1/'1'/bool fields via the truthy coercion; and each detail_log entry
 * renders an old → new diff.
 */
const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: { get: getMock, post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => getMock.mockReset());

describe('PlanLogDialog', () => {
  it('shows the empty state when there are no log entries', async () => {
    getMock.mockResolvedValue({ patient: null, plan_id: 5, type: 'payment', finance_log: [] });
    render(wrap(<PlanLogDialog planId={5} patientId={3} open onOpenChange={vi.fn()} />));
    expect(await screen.findByText(/no log entries recorded/i)).toBeInTheDocument();
  });

  it('renders flag badges (truthy 0/1 coercion) and the per-field old → new diff', async () => {
    getMock.mockResolvedValue({
      patient: { id: 3, name: 'Alice' },
      plan_id: 5,
      type: 'payment',
      finance_log: [
        {
          sr_no: 1, id: 9, action: 'edit', table: 'package_advances', user: 1,
          cash_flow: 'out', cash_amount: 500, refund: 1, cancel: 0, delete: 0,
          payment_mode_id: 2, location_id: 1, created_at: null, updated_at: null,
          detail_log: [{ field: 'cash_amount', old: 100, new: 200 }],
        },
      ],
    });
    render(wrap(<PlanLogDialog planId={5} patientId={3} open onOpenChange={vi.fn()} />));

    expect(await screen.findByText('Cash out')).toBeInTheDocument();
    expect(screen.getByText('Refund')).toBeInTheDocument();   // refund: 1 -> truthy
    expect(screen.queryByText('Cancelled')).not.toBeInTheDocument(); // cancel: 0 -> falsy
    expect(screen.getByText('100')).toBeInTheDocument();       // old value
    expect(screen.getByText('200')).toBeInTheDocument();       // new value
  });
});

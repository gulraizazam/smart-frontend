import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * The drill-in modal must speak the same money vocabulary as the panel
 * strip: "Collectable" (owed) + "Prepaid at risk" — not the old
 * "Recoverable"/"Prepaid" headers.
 */

const { listMock } = vi.hoisted(() => ({
  listMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/management-dashboard/api', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/management-dashboard/api')>(
      '@/lib/management-dashboard/api',
    );
  return { ...actual, mdApi: { ...actual.mdApi, atRiskList: listMock } };
});

import { AtRiskPatientsModal } from './at-risk-patients-modal';

const ROW = {
  patient_id: 1,
  patient_name: 'Jane Doe',
  phone: null,
  last_visit_date: '2026-04-01',
  lifetime_visits: 3,
  last_doctor_name: 'Dr X',
  primary_signal: 'abandoned_package',
  priority: 'high',
  signals: ['abandoned_package'],
  days_overdue: null,
  threshold_days: null,
  overdue_multiplier: null,
  median_gap_days: null,
  no_show_since: 0,
  cancelled_since: 0,
  last_broken_date: null,
  value_tier: 'vip',
  recoverable_value: 5000,
  prepaid_unused: 3000,
  unbilled_commitment: 5000,
  abandoned_package_count: 1,
  trailing_12mo_spend: 20000,
};

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => listMock.mockReset());

describe('AtRiskPatientsModal money headers', () => {
  it('uses Collectable / Prepaid at risk — not the old Recoverable wording', async () => {
    listMock.mockResolvedValue({
      rows: [ROW],
      signal_counts: { abandoned_package: 1, cadence_break: 0, broken_commitment: 0, priority_high: 1 },
      total_count: 1,
    });

    render(wrap(<AtRiskPatientsModal open onOpenChange={() => {}} branchId={7} branchName="Branch A" />));

    expect(await screen.findByText('Collectable')).toBeInTheDocument();
    expect(screen.getByText('Prepaid at risk')).toBeInTheDocument();
    expect(screen.queryByText('Recoverable')).not.toBeInTheDocument();
    // Subtitle no longer claims a single (inaccurate) "last 6mo" window.
    expect(screen.queryByText(/last 6mo/i)).not.toBeInTheDocument();
  });
});

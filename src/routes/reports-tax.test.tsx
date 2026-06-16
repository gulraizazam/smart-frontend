import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/**
 * Pins the Tax Calculation Report's displayed value-set to match the legacy
 * crm2 Blade report (Shahid, 2026-06-16). Both surfaces share one backend and
 * an identical payload — only what they render differs. This locks the two
 * crm2-parity edits:
 *   ADD  — "Tax to be paid" (actual_taxable_invoiced × tax%) + "Achieved exempt".
 *   DROP — refund per-mode breakdown, "Target taxable", "Max possible exempt",
 *          the verification-mismatch alert, and the distribution Totals footer.
 */

// Distinct numbers so each assertion targets a unique rendered string.
const FIXTURE = {
  parameters: {
    date_from: '2026-01-01',
    date_to: '2026-01-31',
    location_ids: [1],
    bank_taxable_percent: 30,
    cash_percent: 5,
    consultation_amount: 1500,
    tax_percent: 13,
    max_invoices_per_day: 2,
  },
  capacity: {
    working_days: 22,
    invoice_days_per_patient: 11,
    max_invoices_per_patient: 22,
    max_exempt_per_patient: 33000,
  },
  totals: {
    bank: { total: 600000, count: 250 },
    card: { total: 300000, count: 150 },
    cash: { total: 50000, count: 100, percent_used: 5, amount_used: 2500 },
    refunds: { total: 20000, count: 40, bank: 1234, card: 2345, cash: 3456 },
    bank_plus_card: 900000,
    grand_total: 880000,
  },
  pool: {
    total: 800000,
    exempt_percent: 70,
    taxable_percent: 30,
    target_exempt: 560000,
    target_taxable: 240000,
    actual_taxable_invoiced: 100000,
    target_range: { min: 540000, max: 580000, min_percent: 68, max_percent: 72 },
    taxable_range: { min: 240000, max: 240000, min_percent: 28, max_percent: 32 },
  },
  feasibility: {
    max_possible_exempt: 770000,
    max_possible_percent: 99,
    target_percent: 70,
    target_range: '68-72%',
    is_achievable: true,
    shortfall: 0,
  },
  patient_distribution: [
    {
      patient_id: 12345,
      pool_share: 50000,
      category: 'capped' as const,
      exempt_percent: 66,
      exempt_amount: 33000,
      taxable_amount: 17000,
    },
  ],
  exempt_invoices: [],
  taxable_invoices: [],
  summary: {
    total_patients: 120,
    total_pool: 800000,
    total_exempt_calculated: 560000,
    total_exempt_invoiced: 500000,
    exempt_remainder: 0,
    total_taxable_calculated: 240000,
    total_taxable_invoiced: 100000,
    taxable_remainder: 0,
    exempt_percent: 70,
    taxable_percent: 30,
    total_exempt_invoices: 365,
    total_taxable_invoices: 185,
    total_invoices: 550,
    // Deliberately mismatched — proves the verification alert is GONE even
    // when the backend reports a mismatch.
    verification: { pool_total: 800000, total_invoiced: 600000, total_remainders: 0, sum: 600000, match: false },
  },
};

vi.mock('@/lib/reports/tax-api', () => ({
  calculateTaxAmounts: vi.fn(() => Promise.resolve(FIXTURE)),
  buildLegacyDateRange: () => '01/01/2026 - 01/31/2026',
  toBody: () => ({}),
}));
vi.mock('@/lib/reports/general-sales-api', () => ({
  fetchGeneralSalesFilters: () =>
    Promise.resolve({ locations: [{ id: 1, name: 'Centre 1' }], services: [], doctors: [], users: [], genders: [] }),
}));
vi.mock('@/lib/use-centre-filter-state', () => {
  // Stable references — a fresh array each render would retrigger the page's
  // "reset results when inputs change" effect and wipe the calculation.
  const centreIds = [1];
  const setCentreIds = vi.fn();
  return {
    useCentreFilterState: () => ({ centreIds, setCentreIds, centresLocked: false }),
  };
});
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));
vi.mock('@/lib/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(() => 'pending-toast-id'),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/lib/api', () => ({
  downloadBlob: vi.fn(() => Promise.resolve()),
  ApiError: class ApiError extends Error {},
}));
// Isolate from the filter UI — the result panel is what we're pinning.
vi.mock('@/components/filters/centres-pill', () => ({ CentresPill: () => null }));
vi.mock('@/components/filters/filter-pill', () => ({ FilterPill: () => null }));
vi.mock('@/components/filters/date-range-picker', () => ({
  DateRangePicker: () => null,
  formatDateRangeLabel: () => 'range',
}));

import TaxCalculationReportPage from './reports-tax';
import { downloadBlob } from '@/lib/api';
import { toast } from '@/lib/toast';

async function renderAndCalculate() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TaxCalculationReportPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: /calculate/i }));
  await waitFor(() => expect(screen.getByText('Pool & targets')).toBeInTheDocument());
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Tax Calculation Report — crm2 value parity', () => {
  it('shows "Tax to be paid" computed as actual taxable invoiced × tax%', async () => {
    await renderAndCalculate();
    expect(screen.getByText('Tax to be paid (13%)')).toBeInTheDocument();
    // 100000 × 13% = 13000 — unique value, matched by its grouping (the
    // currency symbol/whitespace varies by ICU build, so match the number).
    expect(screen.getByText(/13,000/)).toBeInTheDocument();
  });

  it('shows "Achieved exempt" with the invoiced exempt total', async () => {
    await renderAndCalculate();
    expect(screen.getByText('Achieved exempt (70%)')).toBeInTheDocument();
    // total_exempt_invoiced = 500000, shown here and in the hero tile.
    expect(screen.getAllByText(/500,000/).length).toBeGreaterThan(0);
  });

  it('labels actual taxable invoiced with its percentage', async () => {
    await renderAndCalculate();
    expect(screen.getByText('Actual taxable invoiced (30%)')).toBeInTheDocument();
  });

  it('drops the crm2-absent extras (target taxable, max possible, verification, refund breakdown, totals footer)', async () => {
    await renderAndCalculate();
    expect(screen.queryByText(/Target taxable/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Max possible exempt/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Verification mismatch/i)).not.toBeInTheDocument();
    // Refund per-mode breakdown used the unique refund.bank value 1234.
    expect(screen.queryByText(/1,234/)).not.toBeInTheDocument();
    // Patient-distribution footer was the only "Totals" cell.
    expect(screen.queryByText('Totals')).not.toBeInTheDocument();
  });

  it('feasibility badge no longer carries the "max %" suffix', async () => {
    await renderAndCalculate();
    // Exact match — would fail if the "· max 99%" suffix were still appended.
    expect(screen.getByText('Target achievable')).toBeInTheDocument();
    expect(screen.queryByText(/max 99%/i)).not.toBeInTheDocument();
  });
});

describe('Tax Calculation Report — invoice ZIP feedback', () => {
  it('shows a "please wait" toast and starts the download when Invoice ZIP is clicked', async () => {
    await renderAndCalculate();

    await userEvent.click(screen.getByRole('button', { name: /invoice zip/i }));

    // Operator gets immediate feedback that the (slow) ZIP build started…
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringMatching(/please wait/i),
      expect.any(Number),
    );
    // …and the download request is actually fired.
    expect(downloadBlob).toHaveBeenCalledWith(
      'POST',
      '/api/invoices/download-invoices-zip',
      expect.anything(),
    );
  });
});

describe('Tax Calculation Report — Excel export feedback', () => {
  it('shows a "please wait" toast and starts the download when Excel is clicked', async () => {
    await renderAndCalculate();

    await userEvent.click(screen.getByRole('button', { name: /excel/i }));

    // The Excel export is heavy for big months, so the operator gets the same
    // immediate "please wait" feedback as the ZIP rather than a frozen button…
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringMatching(/please wait/i),
      expect.any(Number),
    );
    // …and the export request is actually fired.
    expect(downloadBlob).toHaveBeenCalledWith(
      'POST',
      '/api/invoices/export-exempt',
      expect.anything(),
    );
  });
});

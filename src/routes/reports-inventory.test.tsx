import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import { formatCurrency } from '@/lib/format';
import type { DoctorSalesResponse, SalesResponse } from '@/lib/reports/inventory-api';
import { DoctorSalesResult, SalesResult } from './reports-inventory';

/**
 * Pins the cash / card / bank-transfer breakdown shown under the Inventory
 * Sales report — same shape as the General Sales Report's totals panel. The
 * figures come from the server's `totals` (net revenue per payment mode), so
 * the breakdown is independent of the table's client-side search filter.
 *
 * Assertions are scoped to the breakdown <dl> (the labels and some amounts
 * also appear in the detail table above) and compare normalized <dd> text so
 * the Intl non-breaking space in currency output doesn't break the match.
 */

function salesResponse(): SalesResponse {
  return {
    rows: [
      {
        order_id: 5001,
        location_name: 'Lahore',
        order_date: '2026-06-01T10:00:00',
        patient_id: 1,
        patient_phone: '03001234567',
        purchased_by: 'Ayesha',
        product_name: 'Serum',
        quantity: '1',
        payment_mode: 1,
        total_revenue: 1000,
      },
    ],
    totals: { cash: 1000, card: 2000, bank_transfer: 3000, overall: 6000 },
    meta: { count: 1 },
  };
}

const noop = () => {};
// SalesResult's patient cell renders a react-router <Link>, so renders need
// a router context.
const renderSales = (ui: ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);
const norm = (s: string | null | undefined) => (s ?? '').replace(/ /g, ' ').trim();
const money = (n: number) => norm(formatCurrency(n));

function breakdown(container: HTMLElement): HTMLElement {
  const dl = container.querySelector('dl');
  if (!dl) throw new Error('breakdown <dl> not rendered');
  return dl as HTMLElement;
}

// The amount in the breakdown row carrying `label` (the row's <dd>), normalized.
function amountFor(dl: HTMLElement, label: string): string {
  const row = within(dl).getByText(label).closest('div')!;
  return norm(row.querySelector('dd')?.textContent);
}

describe('Inventory Sales report — payment breakdown', () => {
  it('renders Cash / Card / Bank transfer / Total from the server totals', () => {
    const { container } = renderSales(
      <SalesResult data={salesResponse()} isPending={false} search="" setSearch={noop} />,
    );
    const dl = breakdown(container);

    expect(amountFor(dl, 'Cash')).toBe(money(1000));
    expect(amountFor(dl, 'Card')).toBe(money(2000));
    expect(amountFor(dl, 'Bank transfer')).toBe(money(3000));
    expect(amountFor(dl, 'Total')).toBe(money(6000));
  });

  it('falls back to summing cash+card+bank when overall is absent', () => {
    const resp = salesResponse();
    delete (resp.totals as { overall?: number }).overall;

    const { container } = renderSales(
      <SalesResult data={resp} isPending={false} search="" setSearch={noop} />,
    );
    expect(amountFor(breakdown(container), 'Total')).toBe(money(6000));
  });

  it('shows the patient name, copyable C-id and phone in the patient column', () => {
    renderSales(<SalesResult data={salesResponse()} isPending={false} search="" setSearch={noop} />);
    // Name (links to the patient), the copyable C-id, and the phone (rendered
    // by PatientCell → CopyableId + PhoneLink, both click-to-copy).
    expect(screen.getByText('Ayesha')).toBeInTheDocument();
    expect(screen.getByText(/C-1\b/)).toBeInTheDocument();
    expect(screen.getAllByText(/03001234567/).length).toBeGreaterThan(0);
  });

  it('omits the breakdown when there are no rows', () => {
    const empty: SalesResponse = {
      rows: [],
      totals: { cash: 0, card: 0, bank_transfer: 0, overall: 0 },
      meta: { count: 0 },
    };
    const { container } = renderSales(
      <SalesResult data={empty} isPending={false} search="" setSearch={noop} />,
    );
    expect(container.querySelector('dl')).toBeNull();
  });
});

/**
 * Pins the "Total products sold" footer on the Doctor Sales report: it sums
 * the product quantities (and revenue) across the visible doctor groups so an
 * operator can see, at a glance, how many units were sold. Summed client-side
 * from the filtered rows, so the footer tracks the doctor search filter.
 */
function doctorSalesResponse(): DoctorSalesResponse {
  return {
    rows: [
      {
        doctor_name: 'Dr Hira',
        grand_total: 1500,
        product_sales: [
          { product_name: 'Serum', total_quantity: 2, subtotal: 1000, order_dates: ['2026-06-01'] },
          { product_name: 'Mask', total_quantity: 3, subtotal: 500, order_dates: ['2026-06-02'] },
        ],
      },
      {
        doctor_name: 'Dr Zehra',
        grand_total: 800,
        product_sales: [
          { product_name: 'Serum', total_quantity: 4, subtotal: 800, order_dates: ['2026-06-03'] },
        ],
      },
    ],
    totals: { overall: 2300 },
    meta: { count: 2 },
  };
}

function totalRow(): HTMLElement {
  return screen.getByText('Total products sold').closest('tr') as HTMLElement;
}

describe('Inventory Doctor Sales report — total products sold', () => {
  it('sums product quantity and revenue across all doctors at the bottom', () => {
    render(
      <DoctorSalesResult data={doctorSalesResponse()} isPending={false} search="" setSearch={noop} />,
    );
    const row = within(totalRow());
    // 2 + 3 + 4 = 9 units across both doctors.
    expect(row.getByText('9')).toBeInTheDocument();
    // 1500 + 800 = 2300 revenue.
    expect(row.getByText((c) => norm(c) === money(2300))).toBeInTheDocument();
  });

  it('tracks the doctor search filter (only the visible doctor is summed)', () => {
    render(
      <DoctorSalesResult data={doctorSalesResponse()} isPending={false} search="zehra" setSearch={noop} />,
    );
    // Only Dr Zehra is visible → 4 units, not 9.
    expect(within(totalRow()).getByText('4')).toBeInTheDocument();
  });

  it('shows no total row when there are no doctor rows', () => {
    const empty: DoctorSalesResponse = { rows: [], totals: { overall: 0 }, meta: { count: 0 } };
    render(<DoctorSalesResult data={empty} isPending={false} search="" setSearch={noop} />);
    expect(screen.queryByText('Total products sold')).toBeNull();
  });
});

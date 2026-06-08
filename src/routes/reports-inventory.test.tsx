import { describe, expect, it } from 'vitest';
import { render, within } from '@testing-library/react';
import { formatCurrency } from '@/lib/format';
import type { SalesResponse } from '@/lib/reports/inventory-api';
import { SalesResult } from './reports-inventory';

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
    const { container } = render(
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

    const { container } = render(
      <SalesResult data={resp} isPending={false} search="" setSearch={noop} />,
    );
    expect(amountFor(breakdown(container), 'Total')).toBe(money(6000));
  });

  it('omits the breakdown when there are no rows', () => {
    const empty: SalesResponse = {
      rows: [],
      totals: { cash: 0, card: 0, bank_transfer: 0, overall: 0 },
      meta: { count: 0 },
    };
    const { container } = render(
      <SalesResult data={empty} isPending={false} search="" setSearch={noop} />,
    );
    expect(container.querySelector('dl')).toBeNull();
  });
});

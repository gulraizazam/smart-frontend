import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PaymentHistoryList, type PackageAdvance } from './payment-history-list';

/**
 * PaymentHistoryList renders the package_advances ledger on the plan detail
 * and edit surfaces. Three rules are load-bearing and easy to regress:
 *   1. The legacy 0-amount cash-in placeholder row (written on every
 *      consumption whether or not money moved) must be HIDDEN — it carries
 *      no information and just clutters the history.
 *   2. Edit/Delete are offered ONLY on cash-in rows that are neither
 *      cancelled nor settled (the same gate the legacy form used).
 *   3. Flag booleans arrive as true | 1 | '1' from different endpoints, so
 *      the truthy coercion must accept all three.
 */
describe('PaymentHistoryList', () => {
  const adv = (o: Partial<PackageAdvance>): PackageAdvance => ({
    id: 1,
    cash_flow: 'in',
    cash_amount: 1000,
    ...o,
  });

  it('hides the 0-amount cash-in placeholder row', () => {
    render(
      <PaymentHistoryList
        advances={[
          adv({ id: 1, cash_flow: 'in', cash_amount: 0 }),
          adv({ id: 2, cash_flow: 'in', cash_amount: 1500 }),
        ]}
      />,
    );
    // Only the real 1,500 row survives; the 0.00 placeholder is filtered.
    expect(screen.getByText('+1,500.00')).toBeInTheDocument();
    expect(screen.queryByText('+0.00')).not.toBeInTheDocument();
  });

  it('shows the empty message when every row is filtered out', () => {
    render(
      <PaymentHistoryList
        advances={[adv({ cash_flow: 'in', cash_amount: 0 })]}
        emptyMessage="Nothing here"
      />,
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });

  it('offers Edit + Delete on a plain cash-in row', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<PaymentHistoryList advances={[adv({ id: 5 })]} onEdit={onEdit} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: /edit payment/i }));
    fireEvent.click(screen.getByRole('button', { name: /delete payment/i }));
    expect(onEdit).toHaveBeenCalledWith(5);
    expect(onDelete).toHaveBeenCalledWith(5);
  });

  it('withholds Edit/Delete on settled, cancelled, and cash-out rows', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <PaymentHistoryList
        advances={[
          adv({ id: 1, is_setteled: 1 }),       // settled (legacy 0/1)
          adv({ id: 2, is_cancel: '1' }),        // cancelled (string flag)
          adv({ id: 3, cash_flow: 'out' }),      // cash-out
        ]}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    );
    expect(screen.queryByRole('button', { name: /edit payment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete payment/i })).not.toBeInTheDocument();
  });

  it('flips Delete to an Undo affordance for a row marked for removal', () => {
    render(
      <PaymentHistoryList
        advances={[adv({ id: 8 })]}
        onDelete={vi.fn()}
        pendingRemovedIds={new Set([8])}
      />,
    );
    expect(screen.getByRole('button', { name: /undo removal/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete payment/i })).not.toBeInTheDocument();
  });
});

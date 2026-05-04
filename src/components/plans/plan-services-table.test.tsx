import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { PlanServicesTable, type PlanServiceRow } from './plan-services-table';

/**
 * The table renders both the plan detail dialog (read-only with
 * consumed + sold-by) and the plan create/edit dialog (with
 * row-action + total footer). Both surfaces flatten their data into
 * `PlanServiceRow[]` and the same column layout/order/formatting
 * applies.
 *
 * Regressions pinned here:
 *
 *   • Pre-Tax → Subtotal rename (matches invoice PDF wording — drifted
 *     once already and operators had to mentally translate between the
 *     plan dialog and the invoice).
 *   • Bundle session children render indented (`↳`) and are EXCLUDED
 *     from the footer Total — counting them double-counts because the
 *     parent's totalPrice already includes them. The legacy admin
 *     hand-rolled this and silently double-counted on a few screens.
 *   • Configurable Buy/Get group anchor: the synthesised header row
 *     carries the discount name + the trash; child rows of the group
 *     do not get individual trash icons (deleting any tears down the
 *     whole group server-side). Without this, an operator could click
 *     a child trash, get a 400, and not know why.
 *   • Pending-removal rows render struck-through and dimmed AND are
 *     excluded from the footer Total, so the operator sees the
 *     post-Update-plan figure live as they stage removals.
 */
describe('PlanServicesTable', () => {
  const baseRow = (overrides: Partial<PlanServiceRow> = {}): PlanServiceRow => ({
    id: 1,
    serviceName: 'Service A',
    regularPrice: 1000,
    discountDelta: 0,
    preTaxAmount: 854.7,
    taxPrice: 145.3,
    totalPrice: 1000,
    ...overrides,
  });

  it('renders the standard columns including the renamed "Subtotal" header', () => {
    render(<PlanServicesTable rows={[baseRow()]} />);
    expect(screen.getByText('Service')).toBeInTheDocument();
    expect(screen.getByText('Regular')).toBeInTheDocument();
    expect(screen.getByText('Discount')).toBeInTheDocument();
    // Subtotal MUST be the column name — pinned to match the invoice
    // PDF (`invoice_pdf.blade.php`) so operators read the same word
    // across the plan dialog and the invoice they hand the patient.
    expect(screen.getByText('Subtotal')).toBeInTheDocument();
    expect(screen.getByText('Tax')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    // The OLD label must not co-exist — drifting back would silently
    // confuse operators.
    expect(screen.queryByText('Pre-Tax')).not.toBeInTheDocument();
  });

  it('renders an empty-state message when no rows', () => {
    render(<PlanServicesTable rows={[]} emptyMessage="Nothing here." />);
    expect(screen.getByText('Nothing here.')).toBeInTheDocument();
  });

  it('shows a footer Total summing only top-level rows when showTotalFooter is set', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ id: 1, totalPrice: 1000 }), baseRow({ id: 2, totalPrice: 500 })]}
        showTotalFooter
      />,
    );
    // "Total" appears twice — column header + footer label. The
    // footer is the only one that renders "1,500.00" so checking
    // the sum is the precise pin here.
    expect(screen.getByText('1,500.00')).toBeInTheDocument();
  });

  it('excludes child rows (parentRowId set) from the footer Total — children are slices, parent already includes them', () => {
    // Parent total = 1000, child slices sum to 1000 again. If children
    // were included, the footer would show 2,000 — wrong. Pin 1,000.
    render(
      <PlanServicesTable
        rows={[
          baseRow({ id: 'parent', totalPrice: 1000 }),
          baseRow({ id: 'c1', totalPrice: 500, parentRowId: 'parent' }),
          baseRow({ id: 'c2', totalPrice: 500, parentRowId: 'parent' }),
        ]}
        showTotalFooter
      />,
    );
    const footerTotal = screen.getAllByText('1,000.00');
    // Parent row + footer = 2 instances. NOT 4 (which would mean
    // children leaked into the sum).
    expect(footerTotal.length).toBeGreaterThanOrEqual(2);
  });

  it('excludes pending-removal rows from the footer Total so the figure reflects post-save state', () => {
    render(
      <PlanServicesTable
        rows={[
          baseRow({ id: 1, totalPrice: 1000 }),
          baseRow({ id: 2, totalPrice: 500, isPendingRemoval: true }),
        ]}
        showTotalFooter
      />,
    );
    // 1000 (kept) + 500 (pending removal, excluded) = 1000 total.
    // If the footer reads 1,500 the regression is back. "1,500.00"
    // must be absent from the document entirely; "1,000.00" appears
    // on both the kept row and the footer.
    expect(screen.queryByText('1,500.00')).not.toBeInTheDocument();
    expect(screen.getAllByText('1,000.00').length).toBeGreaterThanOrEqual(2);
  });

  it('renders bundle session children with the ↳ indent marker', () => {
    render(
      <PlanServicesTable
        rows={[
          baseRow({ id: 'p', serviceName: 'Bundle' }),
          baseRow({ id: 'c', serviceName: 'Session 1', parentRowId: 'p' }),
        ]}
      />,
    );
    expect(screen.getByText('Session 1')).toBeInTheDocument();
    // ↳ marker is rendered inside the child row's service cell.
    expect(screen.getAllByText('↳').length).toBeGreaterThan(0);
  });

  it('renders a synthesized group anchor row carrying the discount name for configurable Buy/Get groups', () => {
    // groupId = same string on N rows → table inserts a single
    // anchor row above them that shows the discount name. The trash
    // on that anchor tears down the whole group; child rows of the
    // group do NOT get individual trash icons.
    const onAction = vi.fn();
    render(
      <PlanServicesTable
        rows={[
          baseRow({ id: 1, groupId: 'cfg_AB', groupName: 'Buy 1 Get 1 Free' }),
          baseRow({ id: 2, groupId: 'cfg_AB', groupName: 'Buy 1 Get 1 Free' }),
        ]}
        renderRowAction={(r) => (
          <button onClick={() => onAction(r.id)} aria-label={`Remove ${r.id}`}>
            X
          </button>
        )}
      />,
    );
    expect(screen.getByText('Buy 1 Get 1 Free')).toBeInTheDocument();
    expect(screen.getByText('· 2 services')).toBeInTheDocument();
    // Group anchor renders the trash for the FIRST row's id.
    // Children render no individual trash buttons (mirrors the
    // server-side cascade rule).
    expect(screen.getByLabelText('Remove 1')).toBeInTheDocument();
    expect(screen.queryByLabelText('Remove 2')).not.toBeInTheDocument();
  });

  it('renders FREE pill for percentage 100% discount', () => {
    render(
      <PlanServicesTable
        rows={[
          baseRow({
            discountDelta: 100,
            discountType: 'Percentage',
            totalPrice: 0,
          }),
        ]}
      />,
    );
    expect(screen.getByText('FREE')).toBeInTheDocument();
  });

  it('renders "−X% Off" for percentage <100', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ discountDelta: 20, discountType: 'Percentage' })]}
      />,
    );
    expect(screen.getByText(/−20% Off/)).toBeInTheDocument();
  });

  it('renders "−PKR <amount>" for fixed-amount discount', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ discountDelta: 500, discountType: 'Fixed' })]}
      />,
    );
    expect(screen.getByText(/−PKR 500\.00/)).toBeInTheDocument();
  });

  it('renders FREE pill for legacy "complimentory" type spelling', () => {
    // Legacy data has the misspelt 'complimentory' — both spellings
    // must resolve to the FREE branch so historical rows render
    // correctly.
    render(
      <PlanServicesTable
        rows={[
          baseRow({
            discountDelta: 1000,
            discountType: 'complimentory',
            totalPrice: 0,
          }),
        ]}
      />,
    );
    expect(screen.getByText('FREE')).toBeInTheDocument();
  });

  it('renders a sold-by edit pencil only when canEditSoldBy is true', () => {
    const onEdit = vi.fn();
    render(
      <PlanServicesTable
        rows={[
          baseRow({ id: 1, soldByName: 'Dr. A', canEditSoldBy: true }),
          baseRow({ id: 2, soldByName: 'Dr. B', canEditSoldBy: false }),
        ]}
        showSoldBy
        onEditSoldBy={onEdit}
      />,
    );
    expect(screen.getAllByLabelText('Reassign sold by')).toHaveLength(1);
  });

  it('shows "All consumed" badge when bundle aggregate has consumed === sessionCount', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ consumedCount: 3, sessionCount: 3 })]}
        showConsumed
      />,
    );
    expect(screen.getByText('All consumed')).toBeInTheDocument();
  });

  it('shows "X / N consumed" mid-progress', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ consumedCount: 1, sessionCount: 3 })]}
        showConsumed
      />,
    );
    expect(screen.getByText('1 / 3 consumed')).toBeInTheDocument();
  });

  it('shows "Pending" when zero sessions consumed', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ consumedCount: 0, sessionCount: 3 })]}
        showConsumed
      />,
    );
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('applies strikethrough styling to a pending-removal row', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ id: 1, isPendingRemoval: true, serviceName: 'Marked' })]}
      />,
    );
    const row = screen.getByText('Marked').closest('tr');
    expect(row?.className).toMatch(/line-through/);
  });

  it('renders a "1st" chip on a configurable BUY row (consumptionOrder=1)', () => {
    // Closes gap G3 — backend rejects out-of-order consumes with a
    // 4xx, but the SPA never told the operator the order. Pin the
    // chip + its tooltip wording so a future refactor that drops
    // the badge rendering fails here loudly.
    render(
      <PlanServicesTable
        rows={[
          baseRow({
            id: 1,
            serviceName: 'Aqualyx (BUY)',
            groupId: 'cfg_X',
            groupName: 'BOGO',
            consumptionOrder: 1,
          }),
          baseRow({ id: 2, groupId: 'cfg_X', consumptionOrder: 2 }),
        ]}
      />,
    );
    expect(screen.getByText('1st')).toBeInTheDocument();
    expect(screen.getByText('2nd')).toBeInTheDocument();
    expect(
      screen.getByTitle(/BUY — must be consumed first/),
    ).toBeInTheDocument();
  });

  it('renders "3rd" chip with "Complimentary GET" tooltip for consumptionOrder=3', () => {
    render(
      <PlanServicesTable
        rows={[baseRow({ groupId: 'cfg_Y', consumptionOrder: 3 })]}
      />,
    );
    expect(screen.getByText('3rd')).toBeInTheDocument();
    expect(screen.getByTitle(/Complimentary GET/)).toBeInTheDocument();
  });

  it('does NOT render the consumption-order chip on rows without consumptionOrder set', () => {
    render(<PlanServicesTable rows={[baseRow({ id: 1, serviceName: 'Solo' })]} />);
    expect(screen.queryByText('1st')).not.toBeInTheDocument();
    expect(screen.queryByText('2nd')).not.toBeInTheDocument();
    expect(screen.queryByText('3rd')).not.toBeInTheDocument();
  });

  it('groups the discount header trash in a separate row from the BUY/GET children', () => {
    // The group anchor is an additional `<tr>` above the row that
    // declared the groupId. Pinning the row count makes a regression
    // (e.g. dropping the anchor and putting the trash inline) loud.
    render(
      <PlanServicesTable
        rows={[
          baseRow({ id: 1, groupId: 'cfg_X', groupName: 'BOGO' }),
          baseRow({ id: 2, groupId: 'cfg_X', groupName: 'BOGO' }),
        ]}
        renderRowAction={() => <button aria-label="row-action">X</button>}
      />,
    );
    const table = screen.getByRole('table');
    const dataRows = within(table).getAllByRole('row');
    // 1 header + 1 anchor + 2 child rows = 4
    expect(dataRows).toHaveLength(4);
  });
});

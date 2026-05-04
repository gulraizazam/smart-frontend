import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConfigurableDiscountPreview } from './configurable-discount-preview';
import type { ConfigurablePreviewRow } from '@/lib/plan-api';

/**
 * The preview card that surfaces the BUY/GET breakdown of a
 * configurable discount BEFORE the operator clicks Add row. Closes
 * gap G1 — `preview_rows` was being fetched from the backend but
 * never rendered, so configurable discounts felt like a black box
 * that silently materialised N rows on commit.
 *
 * Pinned because the preview UX is the operator's only chance to
 * sanity-check a multi-row addition. A regression that drops the
 * preview brings back the silent-materialise problem.
 */
describe('ConfigurableDiscountPreview', () => {
  const makeRow = (overrides: Partial<ConfigurablePreviewRow> = {}): ConfigurablePreviewRow => ({
    service_id: 1,
    service_name: 'Service',
    service_price: 1000,
    net_amount: 1000,
    discount_type: '-',
    row_type: 'buy',
    ...overrides,
  });

  it('returns null when rows is undefined — caller doesnt have to guard', () => {
    const { container } = render(<ConfigurableDiscountPreview rows={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('returns null when rows is empty', () => {
    const { container } = render(<ConfigurableDiscountPreview rows={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the discount name in the header', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[makeRow()]}
        discountName="Buy 1 Get 1 Free"
      />,
    );
    expect(screen.getByText('Buy 1 Get 1 Free')).toBeInTheDocument();
  });

  it('falls back to "Configurable discount" when no name supplied', () => {
    render(<ConfigurableDiscountPreview rows={[makeRow()]} />);
    expect(screen.getByText('Configurable discount')).toBeInTheDocument();
  });

  it('counts BUY and GET rows separately in the header', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[
          makeRow({ row_type: 'buy' }),
          makeRow({ row_type: 'get' }),
          makeRow({ row_type: 'get' }),
        ]}
      />,
    );
    // Header reads "1 BUY + 2 GET = 3 rows on commit". Anchor on the
    // exact count breakdown so any future drift is caught (an off-by-
    // one would silently mislead the operator about how many rows
    // commit creates).
    expect(screen.getByText(/1 BUY \+ 2 GET = 3 rows on commit/)).toBeInTheDocument();
  });

  it('singular "row on commit" wording for a single row', () => {
    render(<ConfigurableDiscountPreview rows={[makeRow()]} />);
    expect(screen.getByText(/= 1 row on commit/)).toBeInTheDocument();
  });

  it('renders BUY and GET badges with the correct labels per row', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[
          makeRow({ row_type: 'buy', service_name: 'Aqualyx' }),
          makeRow({ row_type: 'get', service_name: 'Aqualyx', discount_type: 'Complimentary' }),
        ]}
      />,
    );
    // Each row gets a tiny BUY/GET pill in its first cell.
    expect(screen.getByText('BUY')).toBeInTheDocument();
    // GET appears in both the header (as part of "1 BUY + 1 GET") and
    // the row badge — at least one match.
    expect(screen.getAllByText(/GET/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Aqualyx')).toHaveLength(2);
  });

  it('renders FREE pill for Complimentary discount type (and the legacy "complimentory" misspelling)', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[
          makeRow({ row_type: 'get', discount_type: 'Complimentary' }),
          makeRow({ row_type: 'get', discount_type: 'complimentory' }),
        ]}
      />,
    );
    // Both rows render the FREE pill — pinning the case-insensitive
    // "compliment" substring match so legacy data still reads
    // correctly.
    expect(screen.getAllByText('FREE')).toHaveLength(2);
  });

  it('renders dash for non-discount BUY rows', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[makeRow({ row_type: 'buy', discount_type: '-' })]}
      />,
    );
    // Discount cell on a BUY row is "—" since the BUY pays full price.
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('sums net amounts into a Total on commit footer', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[
          makeRow({ row_type: 'buy', net_amount: 1000 }),
          makeRow({ row_type: 'get', net_amount: 0 }),
          makeRow({ row_type: 'get', net_amount: 250 }),
        ]}
      />,
    );
    expect(screen.getByText('Total on commit')).toBeInTheDocument();
    // 1000 + 0 + 250 = 1,250.00
    expect(screen.getByText('1,250.00')).toBeInTheDocument();
  });

  it('formats prices to 2 decimal places', () => {
    render(
      <ConfigurableDiscountPreview
        rows={[makeRow({ service_price: 1234.5, net_amount: 1234.5 })]}
      />,
    );
    expect(screen.getAllByText('1,234.50').length).toBeGreaterThanOrEqual(2);
  });

  it('accepts string-typed prices (backend returns strings sometimes)', () => {
    // The backend serialises decimals as strings on some endpoints —
    // the component must coerce without throwing or NaN-ing.
    render(
      <ConfigurableDiscountPreview
        rows={[makeRow({ service_price: '1500', net_amount: '1200' })]}
      />,
    );
    expect(screen.getByText('1,500.00')).toBeInTheDocument();
    expect(screen.getAllByText('1,200.00').length).toBeGreaterThanOrEqual(2);
  });
});

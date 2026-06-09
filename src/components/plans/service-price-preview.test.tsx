import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ServicePricePreview } from './service-price-preview';

/**
 * Inline price read-out under the plan row builder. Surfaces the service's
 * list price the moment it's picked and the server's after-discount figure
 * once a discount is chosen — the gut-check operators previously only got
 * AFTER a row was added to the staged table.
 *
 * Pinned because the whole point is the at-a-glance "price -> discounted
 * price" signal: a regression that drops the after-discount branch (or shows
 * it when no discount actually applies) silently misleads on money.
 *
 * Amounts are asserted via regex on the numeric part (comma grouping)
 * rather than the full string — the currency symbol/spacing comes from Intl
 * (`formatCurrency`, PKR → "Rs 1,000", whole rupees) and varies by ICU
 * build, but the grouping contract is stable.
 */
describe('ServicePricePreview', () => {
  it('renders nothing when no service is picked (price null)', () => {
    const { container } = render(<ServicePricePreview price={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows only the list price when no discount is applied', () => {
    render(<ServicePricePreview price={1000} />);
    expect(screen.getByText('Price')).toBeInTheDocument();
    expect(screen.getByText(/1,000/)).toBeInTheDocument();
    expect(screen.queryByText('After discount')).not.toBeInTheDocument();
  });

  it('shows the struck-through list price and the after-discount figure when a discount lowers it', () => {
    render(<ServicePricePreview price={1000} discountedNet={800} />);
    expect(screen.getByText('After discount')).toBeInTheDocument();
    expect(screen.getByText(/800/)).toBeInTheDocument();
    // The original price is struck through — the visual cue a discount applied.
    expect(screen.getByText(/1,000/).className).toContain('line-through');
  });

  it('does NOT show after-discount when the net equals the list price (no real discount)', () => {
    render(<ServicePricePreview price={1000} discountedNet={1000} />);
    expect(screen.queryByText('After discount')).not.toBeInTheDocument();
    expect(screen.getByText(/1,000/).className).not.toContain('line-through');
  });

  it('treats a null discountedNet as no discount', () => {
    render(<ServicePricePreview price={1000} discountedNet={null} />);
    expect(screen.queryByText('After discount')).not.toBeInTheDocument();
  });

  it('renders nothing for an unparseable price (NaN) instead of an em-dash', () => {
    // Guards the regression where the dropdown row arrived without a price
    // column: Number(undefined) === NaN previously rendered "Price —".
    const { container } = render(<ServicePricePreview price={NaN} />);
    expect(container).toBeEmptyDOMElement();
  });
});

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ServicePricePreview } from './service-price-preview';

/**
 * Inline price read-out under the plan row builder. Surfaces the service's
 * list price the moment it's picked and — once a discount applies — a tidy
 * "Regular (struck) / Price / Save Rs X (Y% off)" read-out, the gut-check
 * operators previously only got AFTER a row was added to the staged table.
 *
 * Pinned because the whole point is the at-a-glance money signal: a
 * regression that drops the savings, mis-computes the rate, or shows the
 * discount branch when none applies silently misleads on money.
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

  it('renders nothing for an unparseable price (NaN) instead of an em-dash', () => {
    // Guards the regression where the dropdown row arrived without a price
    // column: Number(undefined) === NaN previously rendered "Price —".
    const { container } = render(<ServicePricePreview price={NaN} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows only the list price when no discount is applied', () => {
    const { container } = render(<ServicePricePreview price={1000} />);
    expect(container.textContent).toMatch(/Price/);
    expect(container.textContent).toMatch(/1,000/);
    // No savings, no struck-through regular when nothing is discounted.
    expect(container.textContent).not.toMatch(/Save/);
    expect(container.textContent).not.toMatch(/Regular/);
    expect(container.querySelector('.line-through')).toBeNull();
  });

  it('strikes the regular price and shows the payable price + savings when a discount lowers it', () => {
    const { container } = render(<ServicePricePreview price={1000} discountedNet={800} />);
    // Regular price struck through — the visual cue a discount applied.
    const struck = container.querySelector('.line-through');
    expect(struck?.textContent).toMatch(/1,000/);
    // Discounted price shown.
    expect(container.textContent).toMatch(/Price/);
    expect(container.textContent).toMatch(/800/);
    // Savings: amount + whole-number rate (no trailing ".0").
    expect(container.textContent).toMatch(/Save/);
    expect(container.textContent).toMatch(/200/);
    expect(container.textContent).toMatch(/20% off/);
  });

  it('renders a whole-number rate without trailing decimals (30% off)', () => {
    const { container } = render(<ServicePricePreview price={10000} discountedNet={7000} />);
    expect(container.textContent).toMatch(/30% off/);
  });

  it('renders a fractional rate to one decimal (15.5% off)', () => {
    const { container } = render(<ServicePricePreview price={1000} discountedNet={845} />); // saved 155 → 15.5%
    expect(container.textContent).toMatch(/15\.5% off/);
  });

  it('does NOT show a discount read-out when the net equals the list price (no real discount)', () => {
    const { container } = render(<ServicePricePreview price={1000} discountedNet={1000} />);
    expect(container.textContent).not.toMatch(/Save/);
    expect(container.querySelector('.line-through')).toBeNull();
  });

  it('treats a null discountedNet as no discount', () => {
    const { container } = render(<ServicePricePreview price={1000} discountedNet={null} />);
    expect(container.textContent).not.toMatch(/Save/);
  });
});

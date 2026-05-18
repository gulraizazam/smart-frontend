import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CurrencyFigure } from './currency-figure';

/**
 * Pins CurrencyFigure as THE shared "quiet currency" renderer for the
 * cash-flow workspace (rail rows + ledger header). If the symbol/value
 * split or muting changes here, both surfaces change together — that is
 * the point of the shared component.
 */
describe('CurrencyFigure', () => {
  it('splits into a muted symbol and a bold value', () => {
    render(<CurrencyFigure amount={98501} />);
    const symbol = screen.getByText('Rs');
    const value = screen.getByText('98,501');
    // Two distinct elements, not one "Rs 98,501" string.
    expect(symbol).not.toBe(value);
    expect(symbol.className).toMatch(/text-fg-subtle/);
    expect(symbol.className).toMatch(/font-normal/);
    expect(value.className).toMatch(/font-semibold/);
  });

  it('puts tone on the number, never the symbol', () => {
    render(
      <CurrencyFigure amount={-500} valueClassName="text-warning" />,
    );
    expect(screen.getByText('-500').className).toMatch(/text-warning/);
    // The minus sign rides with the value; the symbol stays quiet.
    expect(screen.getByText('Rs').className).not.toMatch(/text-warning/);
  });

  it('forwards size overrides without losing the base classes', () => {
    render(
      <CurrencyFigure
        amount={1200}
        symbolClassName="text-[13px]"
        valueClassName="text-[20px]"
      />,
    );
    const symbol = screen.getByText('Rs');
    const value = screen.getByText('1,200');
    expect(symbol.className).toMatch(/text-\[13px\]/);
    expect(symbol.className).toMatch(/text-fg-subtle/);
    expect(value.className).toMatch(/text-\[20px\]/);
    expect(value.className).toMatch(/font-semibold/);
  });

  it('renders only an em dash for null / NaN — no empty symbol', () => {
    const { container, rerender } = render(<CurrencyFigure amount={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(container.textContent).toBe('—');
    rerender(<CurrencyFigure amount={Number.NaN} />);
    expect(container.textContent).toBe('—');
  });
});

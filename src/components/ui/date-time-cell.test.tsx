import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DateTimeCell } from './date-time-cell';

/**
 * Pins DateTimeCell as THE one date-column renderer (single source of
 * truth via formatTableDate). If these change, every data table's date
 * column changes — that is intentional and the whole point.
 */
describe('DateTimeCell', () => {
  it('renders compact date + muted time for an ISO datetime (stacked)', () => {
    render(<DateTimeCell value="2026-04-06T13:36:27Z" />);
    expect(screen.getByText(/Apr 6, 26/)).toBeInTheDocument();
    // a time line is present (locale-formatted, AM/PM)
    expect(screen.getByText(/(AM|PM)/)).toBeInTheDocument();
  });

  it('renders date only (no time) for a bare YYYY-MM-DD column', () => {
    const { container } = render(<DateTimeCell value="2026-05-13" />);
    expect(screen.getByText('May 13, 26')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/(AM|PM)/);
  });

  it('respects dateOnly even when the value carries a time', () => {
    const { container } = render(
      <DateTimeCell value="2026-04-06T13:36:27Z" dateOnly />,
    );
    expect(screen.getByText('Apr 6, 26')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/(AM|PM)/);
  });

  it('inline mode joins date and time on one line with a dot', () => {
    const { container } = render(
      <DateTimeCell value="2026-04-06T13:36:27Z" inline />,
    );
    expect(container.textContent).toMatch(/Apr 6, 26 · /);
  });

  it('renders an em dash for null / empty', () => {
    render(<DateTimeCell value={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CalendarDays } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { FilterPill } from './filter-pill';

/**
 * FilterPill has three display states:
 *   1. active        — a user-set `value`: accent, value text, Clear (×)
 *   2. resolved-only  — no `value` but a `resolvedValue` (a backend
 *                       default, e.g. month-to-date): muted value text,
 *                       chevron, *no* Clear (nothing to clear)
 *   3. empty          — neither: the label + chevron
 * State 2 is what lets a page fold a redundant "Period — …" caption
 * into the pill (see cashflow-vendors). These tests pin all three.
 */
function noop() {}

describe('FilterPill', () => {
  it('active: shows the user value, exposes Clear, and ignores resolvedValue', () => {
    render(
      <FilterPill
        icon={CalendarDays}
        label="Date range"
        value="Apr 1 → Apr 17, 26"
        resolvedValue="May 1 → May 17, 26"
        onClear={noop}
        popover={<div>PICKER</div>}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Date range: Apr 1 → Apr 17, 26' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Apr 1 → Apr 17, 26')).toBeInTheDocument();
    // The resolved default must not leak through once a real filter is set.
    expect(screen.queryByText('May 1 → May 17, 26')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Clear Date range' }),
    ).toBeInTheDocument();
  });

  it('resolved-only: surfaces the resolved window, no Clear, still opens the popover', async () => {
    const user = userEvent.setup();
    render(
      <FilterPill
        icon={CalendarDays}
        label="Date range"
        value={undefined}
        resolvedValue="May 1 → May 17, 26"
        onClear={noop}
        popover={<div>PICKER BODY</div>}
      />,
    );

    // The resolved default reads as the pill's value…
    expect(screen.getByText('May 1 → May 17, 26')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Date range: May 1 → May 17, 26' }),
    ).toBeInTheDocument();
    // …but it isn't a user filter, so there's nothing to clear.
    expect(
      screen.queryByRole('button', { name: 'Clear Date range' }),
    ).not.toBeInTheDocument();
    // Still actionable: clicking opens the picker so the user can set one.
    expect(screen.queryByText('PICKER BODY')).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Date range: May 1 → May 17, 26' }),
    );
    expect(await screen.findByText('PICKER BODY')).toBeInTheDocument();
  });

  it('empty: falls back to the label when neither value nor resolvedValue is set', () => {
    render(
      <FilterPill
        icon={CalendarDays}
        label="Date range"
        value={undefined}
        onClear={noop}
        popover={<div>PICKER</div>}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Date range' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Clear Date range' }),
    ).not.toBeInTheDocument();
  });
});

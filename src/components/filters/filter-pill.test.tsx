import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CalendarDays, Stethoscope } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { FilterPill, SearchableSelectField, SearchableSelectPill } from './filter-pill';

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

/**
 * The select2-style searchable single-select used for the report shelves'
 * doctor / service / user dropdowns (replaces the plain native <select>).
 */
describe('SearchableSelectPill', () => {
  const OPTIONS = [
    { id: 1, name: 'Dr Khunsha Khalid' },
    { id: 2, name: 'Dr Hira Nazir' },
    { id: 3, name: 'Dr Zehra Batool' },
  ];

  it('shows the label when unset and the selected name when set', () => {
    const { rerender } = render(
      <SearchableSelectPill icon={Stethoscope} label="Doctor" options={OPTIONS} value="" onChange={noop} />,
    );
    expect(screen.getByRole('button', { name: 'Doctor' })).toBeInTheDocument();

    rerender(
      <SearchableSelectPill icon={Stethoscope} label="Doctor" options={OPTIONS} value="2" onChange={noop} />,
    );
    expect(screen.getByRole('button', { name: /Dr Hira Nazir/ })).toBeInTheDocument();
  });

  it('filters options by the search box and selects by id', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SearchableSelectPill icon={Stethoscope} label="Doctor" options={OPTIONS} value="" onChange={onChange} />,
    );

    await user.click(screen.getByRole('button', { name: 'Doctor' }));
    await user.type(await screen.findByPlaceholderText(/search doctor/i), 'zehra');

    expect(screen.getByRole('option', { name: /Dr Zehra Batool/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Dr Hira Nazir/ })).toBeNull();

    await user.click(screen.getByRole('option', { name: /Dr Zehra Batool/ }));
    expect(onChange).toHaveBeenCalledWith('3');
  });

  it('when removable + empty, exposes Remove (for "+ Add filter" shelves) and fires onRemove', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(
      <SearchableSelectPill
        icon={Stethoscope}
        label="Doctor"
        options={OPTIONS}
        value=""
        onChange={noop}
        removable
        onRemove={onRemove}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Remove Doctor filter' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('once a value is set, shows Clear (not Remove) so the pill stays on the shelf', () => {
    render(
      <SearchableSelectPill
        icon={Stethoscope}
        label="Doctor"
        options={OPTIONS}
        value="2"
        onChange={noop}
        removable
        onRemove={noop}
      />,
    );

    expect(screen.getByRole('button', { name: 'Clear Doctor' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Doctor filter' })).toBeNull();
  });
});

/**
 * The field-style (full-width) searchable single-select used for the Activity
 * Logs report's labeled EVENT TYPE / ACTOR columns.
 */
describe('SearchableSelectField', () => {
  const OPTS = [
    { id: 5, name: 'Aliya Raza' },
    { id: 6, name: 'Bilal Khan' },
  ];

  it('shows the placeholder when unset and the selected name when set', () => {
    const { rerender } = render(
      <SearchableSelectField options={OPTS} value="" onChange={noop} placeholder="All" />,
    );
    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();

    rerender(<SearchableSelectField options={OPTS} value="6" onChange={noop} placeholder="All" />);
    expect(screen.getByRole('button', { name: 'Bilal Khan' })).toBeInTheDocument();
  });

  it('searches and selects an option by id', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SearchableSelectField options={OPTS} value="" onChange={onChange} placeholder="All events" />);

    await user.click(screen.getByRole('button', { name: 'All events' }));
    await user.type(await screen.findByPlaceholderText(/search/i), 'bil');
    await user.click(screen.getByRole('option', { name: 'Bilal Khan' }));

    expect(onChange).toHaveBeenCalledWith('6');
  });
});

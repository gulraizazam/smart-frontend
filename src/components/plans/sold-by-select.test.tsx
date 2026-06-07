import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SoldBySelect } from './sold-by-select';

/**
 * SoldBySelect is the single picker for the "Sold by" attribution on every
 * Add-row surface. The load-bearing behaviour is the empty-state guard: a
 * "no eligible staff" warning is a factual claim about attribution being
 * impossible, so it must appear ONLY when we actually know that — never
 * while the candidate list is still loading or before a centre is picked
 * (disabled). Surfacing it early would be a false alarm the operator can't act on.
 *
 * `Select` (ui/select) renders the real <option>s into a hidden native
 * <select> carrying the `aria-label`, so we drive/read it via getByLabelText.
 */
describe('SoldBySelect', () => {
  const users = { '7': 'Dr. Aziz', '9': 'Dr. Bano' };

  it('renders one option per eligible candidate and reports the picked id', () => {
    const onChange = vi.fn();
    render(<SoldBySelect users={users} value="" onChange={onChange} />);
    expect(screen.getByText('Dr. Aziz')).toBeInTheDocument();
    expect(screen.getByText('Dr. Bano')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Sold by'), { target: { value: '9' } });
    expect(onChange).toHaveBeenCalledWith('9');
  });

  it('warns "no eligible staff" and disables the select ONLY when truly empty (not loading, not disabled)', () => {
    render(<SoldBySelect users={{}} value="" onChange={vi.fn()} />);
    expect(screen.getByText(/no eligible staff at this centre/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Sold by')).toBeDisabled();
  });

  it('does NOT warn while the candidate list is still loading', () => {
    render(<SoldBySelect users={{}} value="" onChange={vi.fn()} loading />);
    expect(screen.queryByText(/no eligible staff/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sold by')).toBeDisabled();
  });

  it('does NOT warn before a centre is picked (disabled)', () => {
    render(<SoldBySelect users={{}} value="" onChange={vi.fn()} disabled />);
    expect(screen.queryByText(/no eligible staff/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sold by')).toBeDisabled();
  });

  it('marks the field required with an asterisk', () => {
    render(<SoldBySelect users={users} value="" onChange={vi.fn()} required />);
    expect(screen.getByText('*')).toBeInTheDocument();
  });
});

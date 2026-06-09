import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DoctorFilterPill } from './doctor-filter-pill';

/**
 * DoctorFilterPill is a thin wrapper over SearchableSelectPill with the Doctor
 * icon/label — used by the report shelves' "All doctors" filter. Pins that it
 * forwards options/value/onChange (search + select) to the shared pill.
 */
const DOCTORS = [
  { id: 10, name: 'Dr Saad Ali' },
  { id: 11, name: 'Dr Mariyam Khan' },
];

describe('DoctorFilterPill', () => {
  it('shows "Doctor" when unset and the doctor name when selected', () => {
    const { rerender } = render(<DoctorFilterPill doctors={DOCTORS} value="" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Doctor' })).toBeInTheDocument();

    rerender(<DoctorFilterPill doctors={DOCTORS} value="11" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Dr Mariyam Khan/ })).toBeInTheDocument();
  });

  it('searches and selects a doctor by id', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DoctorFilterPill doctors={DOCTORS} value="" onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Doctor' }));
    await user.type(await screen.findByPlaceholderText(/search doctor/i), 'saad');

    await user.click(screen.getByRole('option', { name: /Dr Saad Ali/ }));
    expect(onChange).toHaveBeenCalledWith('10');
  });
});

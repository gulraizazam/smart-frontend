import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CentresPill } from './centres-pill';

/**
 * The shared pill now backs every report screen's centre filter. Pins the
 * single-centre LOCK contract the user asked for CRM-wide: a single-centre
 * user sees their centre, no "All centres", and no interactive control.
 */
describe('CentresPill', () => {
  const options = [
    { id: 7, name: 'CUTERA Johar Town Lahore' },
    { id: 9, name: 'CUTERA F-7 Islamabad' },
  ];

  it('locked: shows the assigned centre, no "All centres", no control', () => {
    render(
      <CentresPill
        options={options}
        value={[7]}
        onChange={vi.fn()}
        loading={false}
        locked
      />,
    );

    expect(screen.getByText('CUTERA Johar Town Lahore')).toBeInTheDocument();
    expect(screen.queryByText(/all centres/i)).not.toBeInTheDocument();
    // No popover trigger / interactive button in the locked state.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('unlocked + empty value: defaults to the "All centres" trigger', () => {
    render(
      <CentresPill
        options={options}
        value={[]}
        onChange={vi.fn()}
        loading={false}
      />,
    );

    expect(screen.getByText('All centres')).toBeInTheDocument();
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('locked falls back gracefully when the centre is not in options yet', () => {
    render(
      <CentresPill options={[]} value={[7]} onChange={vi.fn()} loading={false} locked />,
    );

    expect(screen.getByText('Your centre')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

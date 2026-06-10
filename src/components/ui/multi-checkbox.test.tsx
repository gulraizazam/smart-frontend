import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MultiCheckbox } from './multi-checkbox';

/**
 * Shared inline multi-select (toggle pills) used for the "Staff roles" /
 * centres pickers across the user, doctor, and discount forms. Pinned
 * because the type-preservation (numbers stay numbers) and the disabled
 * guard are the contract those forms rely on for correct submission.
 */
const OPTIONS = [
  { id: 1, name: 'Administrator' },
  { id: 2, name: 'CSR' },
  { id: 3, name: 'FDM' },
];

describe('MultiCheckbox', () => {
  it('renders every option as a toggle', () => {
    render(<MultiCheckbox<number> options={OPTIONS} value={[]} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Administrator' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'CSR' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'FDM' })).toBeInTheDocument();
  });

  it('adds an id (kept as a number) when an unselected option is clicked', () => {
    const onChange = vi.fn();
    render(<MultiCheckbox<number> options={OPTIONS} value={[1]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'FDM' }));
    const next = onChange.mock.calls[0][0];
    expect(next).toContain(1);
    expect(next).toContain(3);
    // Numbers must stay numbers — the forms submit role IDs as integers.
    expect(next.every((v: unknown) => typeof v === 'number')).toBe(true);
  });

  it('removes an id when a selected option is clicked again', () => {
    const onChange = vi.fn();
    render(<MultiCheckbox<number> options={OPTIONS} value={[1, 2]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'CSR' }));
    expect(onChange.mock.calls[0][0]).toEqual([1]);
  });

  it('does not toggle when disabled', () => {
    const onChange = vi.fn();
    render(<MultiCheckbox<number> options={OPTIONS} value={[]} onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole('button', { name: 'CSR' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows the empty label when there are no options', () => {
    render(<MultiCheckbox<number> options={[]} value={[]} onChange={() => {}} emptyLabel="No roles available." />);
    expect(screen.getByText('No roles available.')).toBeInTheDocument();
  });

  it('preserves string ids for string-typed options', () => {
    const onChange = vi.fn();
    const strOpts = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }];
    render(<MultiCheckbox<string> options={strOpts} value={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));
    expect(onChange.mock.calls[0][0]).toEqual(['a']);
  });
});

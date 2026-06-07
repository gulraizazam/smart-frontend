import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PatientPicker } from './patient-picker';
import type { PatientSearchResult } from '@/lib/plan-api';

/**
 * PatientPicker is the shared async patient search on every create-plan
 * surface. Behaviour pinned: it only queries once 2+ chars are typed,
 * selecting a result reports the chosen patient (and closes), an empty
 * result set shows "No matches", and a chosen patient renders as a chip
 * that × clears back to null.
 */
const { searchMock } = vi.hoisted(() => ({ searchMock: vi.fn() }));
vi.mock('@/lib/plan-api', () => ({ searchPatients: searchMock }));
// Strip the 250ms debounce so a typed query reaches the search at once.
vi.mock('@/lib/use-debounced-value', () => ({ useDebouncedValue: (v: string) => v }));

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => searchMock.mockReset());

const ALICE: PatientSearchResult = { id: 1, name: 'Alice Khan', phone: '0300-1234567' };

describe('PatientPicker', () => {
  it('searches once 2+ chars are typed and reports the chosen patient', async () => {
    searchMock.mockResolvedValue([ALICE]);
    const onChange = vi.fn();
    render(wrap(<PatientPicker value={null} onChange={onChange} />));

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'al' } });
    fireEvent.click(await screen.findByRole('button', { name: /Alice Khan/i }));
    expect(onChange).toHaveBeenCalledWith(ALICE);
  });

  it('shows "No matches" when the search returns nothing', async () => {
    searchMock.mockResolvedValue([]);
    render(wrap(<PatientPicker value={null} onChange={vi.fn()} />));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zz' } });
    expect(await screen.findByText(/no matches/i)).toBeInTheDocument();
  });

  it('does NOT search for a query under 2 characters', () => {
    render(wrap(<PatientPicker value={null} onChange={vi.fn()} />));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'a' } });
    expect(searchMock).not.toHaveBeenCalled();
  });

  it('renders the selected patient as a chip and clears it on ×', () => {
    const onChange = vi.fn();
    render(wrap(<PatientPicker value={ALICE} onChange={onChange} />));
    expect(screen.getByText('Alice Khan')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /clear patient/i }));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});

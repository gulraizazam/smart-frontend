import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FdmBranchPicker } from './fdm-branch-picker';

/**
 * The FDM branch picker is shared by the dashboard FDM tab and the standalone
 * Front Desk Cash page. It enforces single-branch selection: one branch is
 * locked (name only, no dropdown), many branches give a switchable <select>,
 * and none shows a clear "No branches assigned" message.
 */
function renderPicker(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('FdmBranchPicker', () => {
  it('locks to the single assigned branch (name only, no dropdown)', () => {
    renderPicker(
      <FdmBranchPicker
        branches={[{ id: 3, name: 'Bahadurabad' }]}
        selectedBranchId={3}
        onChange={vi.fn()}
        loading={false}
      />,
    );
    expect(screen.getByText('Bahadurabad')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('renders a switchable dropdown for a multi-branch FDM and reports the pick', async () => {
    const onChange = vi.fn();
    renderPicker(
      <FdmBranchPicker
        branches={[
          { id: 3, name: 'Bahadurabad' },
          { id: 5, name: 'DHA' },
        ]}
        selectedBranchId={3}
        onChange={onChange}
        loading={false}
      />,
    );
    const select = screen.getByRole('combobox');
    expect(select).toHaveValue('3');

    await userEvent.selectOptions(select, '5');
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it('shows "No branches assigned" when the user has none', () => {
    renderPicker(
      <FdmBranchPicker branches={[]} selectedBranchId={null} onChange={vi.fn()} loading={false} />,
    );
    expect(screen.getByText('No branches assigned')).toBeInTheDocument();
  });
});

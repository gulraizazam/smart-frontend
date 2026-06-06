import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ListPageHeader } from './list-page-header';

describe('ListPageHeader', () => {
  it('renders the title as the page heading', () => {
    render(<ListPageHeader title="Doctor Upselling Report" />);
    expect(screen.getByRole('heading', { name: 'Doctor Upselling Report' })).toBeInTheDocument();
  });

  it('shows the total count when positive, hides it at zero', () => {
    const { rerender } = render(<ListPageHeader title="Plans" total={1234} />);
    expect(screen.getByText('1,234')).toBeInTheDocument();
    expect(screen.getByText('total')).toBeInTheDocument();

    rerender(<ListPageHeader title="Plans" total={0} />);
    expect(screen.queryByText('total')).not.toBeInTheDocument();
  });

  it('renders the subtitle on its own line beneath the title', () => {
    render(<ListPageHeader title="Report" subtitle="Booked vs Collected for the month." />);
    expect(screen.getByText('Booked vs Collected for the month.')).toBeInTheDocument();
  });

  it('renders the actions slot', () => {
    render(<ListPageHeader title="Report" actions={<button>Load report</button>} />);
    expect(screen.getByRole('button', { name: 'Load report' })).toBeInTheDocument();
  });
});

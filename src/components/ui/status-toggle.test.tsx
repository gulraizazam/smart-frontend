import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusToggle } from './status-toggle';

describe('StatusToggle', () => {
  it('is an accessible switch reflecting active state', async () => {
    const onToggle = vi.fn();
    render(<StatusToggle active onToggle={onToggle} />);

    const sw = screen.getByRole('switch', { name: 'Deactivate' });
    expect(sw).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(sw);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('reads as off / Activate when inactive', () => {
    render(<StatusToggle active={false} onToggle={vi.fn()} />);

    const sw = screen.getByRole('switch', { name: 'Activate' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('accepts an accessible-name override', () => {
    render(
      <StatusToggle active onToggle={vi.fn()} label="Toggle eligibility for Jane" />,
    );
    expect(
      screen.getByRole('switch', { name: 'Toggle eligibility for Jane' }),
    ).toBeInTheDocument();
  });

  it('is disabled and inert while pending', async () => {
    const onToggle = vi.fn();
    render(<StatusToggle active onToggle={onToggle} pending />);

    const sw = screen.getByRole('switch', { name: 'Deactivate' });
    expect(sw).toBeDisabled();

    await userEvent.click(sw);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

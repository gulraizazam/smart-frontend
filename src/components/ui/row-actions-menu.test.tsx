import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Eye, Pencil, Trash2 } from 'lucide-react';
import { RowActionsMenu } from './row-actions-menu';

describe('RowActionsMenu', () => {
  it('renders nothing when every action is hidden (no empty kebab)', () => {
    const { container } = render(
      <RowActionsMenu
        actions={[
          { icon: Eye, label: 'View', onClick: vi.fn(), hidden: true },
          { icon: Pencil, label: 'Edit', onClick: vi.fn(), hidden: true },
        ]}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows only the visible actions and fires the selected handler', async () => {
    const user = userEvent.setup();
    const onView = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <RowActionsMenu
        label="Actions for Jane"
        actions={[
          { icon: Eye, label: 'View', onClick: onView },
          { icon: Pencil, label: 'Edit', onClick: onEdit, hidden: true }, // gated out
          { icon: Trash2, label: 'Delete', destructive: true, onClick: onDelete },
        ]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Actions for Jane' }));

    // Hidden action never makes it into the menu.
    expect(screen.queryByText('Edit')).not.toBeInTheDocument();
    expect(screen.getByText('View')).toBeInTheDocument();

    await user.click(await screen.findByText('Delete'));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();
  });

  it('renders a submenu action as a nested trigger', async () => {
    const user = userEvent.setup();
    render(
      <RowActionsMenu
        actions={[
          { icon: Eye, label: 'View', onClick: vi.fn() },
          {
            icon: Pencil,
            label: 'Change status',
            submenu: [
              { label: 'New', onSelect: vi.fn() },
              { label: 'Contacted', onSelect: vi.fn() },
            ],
          },
        ]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Row actions' }));
    // The submenu surfaces as its own (expandable) trigger in the menu.
    expect(await screen.findByText('Change status')).toBeInTheDocument();
  });
});

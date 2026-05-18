import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

/**
 * The "esc" chip in the palette search bar used to be a decorative
 * `<kbd>` — users clicked it to dismiss and nothing happened. It is now
 * a real button that closes the palette exactly like the Esc key.
 */

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));

vi.mock('@/lib/page-frecency', () => ({
  getTopPaths: () => [],
  recordVisit: vi.fn(),
  subscribeFrecency: () => () => {},
}));

import { CommandPalette } from './command-palette';

afterEach(() => {
  vi.clearAllMocks();
});

describe('CommandPalette — esc chip', () => {
  it('clicking the "esc" chip dismisses the palette like the Esc key', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <MemoryRouter>
        <CommandPalette open onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );

    const escChip = screen.getByRole('button', { name: /close \(esc\)/i });
    await user.click(escChip);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('CommandPalette — footer', () => {
  it('does not leak internal "Sprint" roadmap jargon; keeps the key legend', () => {
    render(
      <MemoryRouter>
        <CommandPalette open onOpenChange={vi.fn()} />
      </MemoryRouter>,
    );

    // Internal sprint-planning text must not ship to end users.
    expect(screen.queryByText(/sprint/i)).toBeNull();
    expect(screen.queryByText(/patient\/lead search/i)).toBeNull();
    // The functional keyboard legend stays (clearer "to …" phrasing).
    expect(screen.getByText('to navigate')).toBeInTheDocument();
    expect(screen.getByText('to open')).toBeInTheDocument();
  });
});

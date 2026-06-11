import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { permissionsMock } = vi.hoisted(() => ({
  permissionsMock: vi.fn<(slug: string) => boolean>(() => true),
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsMock(slug),
    hasAny: () => true,
    list: [],
  }),
}));

vi.mock('@/components/whatsapp/inbox', () => ({
  WhatsAppInbox: () => <div data-testid="inbox" />,
}));

import WhatsAppPage from './whatsapp';

describe('WhatsAppPage', () => {
  it('renders the inbox for users with whatsapp.inbox.view', () => {
    permissionsMock.mockImplementation((slug) => slug === 'whatsapp.inbox.view');
    render(<WhatsAppPage />);

    expect(screen.getByTestId('inbox')).toBeInTheDocument();
  });

  it('shows the no-permission notice without whatsapp.inbox.view', () => {
    permissionsMock.mockImplementation(() => false);
    render(<WhatsAppPage />);

    expect(screen.queryByTestId('inbox')).not.toBeInTheDocument();
    expect(screen.getByText(/don't have permission to view the WhatsApp inbox/)).toBeInTheDocument();
  });
});

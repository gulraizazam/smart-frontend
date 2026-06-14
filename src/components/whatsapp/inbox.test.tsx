import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { WhatsappConversation, WhatsappMessage } from '@/lib/whatsapp-api';

const {
  conversationsMock,
  threadMock,
  replyMutateMock,
  replyMediaMutateMock,
  markReadMutateMock,
  permissionsMock,
  apiFetchMock,
} = vi.hoisted(() => ({
  conversationsMock: vi.fn(),
  threadMock: vi.fn(),
  replyMutateMock: vi.fn(),
  replyMediaMutateMock: vi.fn(),
  markReadMutateMock: vi.fn(),
  permissionsMock: vi.fn<(slug: string) => boolean>(() => true),
  apiFetchMock: vi.fn(),
}));

vi.mock('@/lib/api', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/api')>();
  return { ...actual, apiFetch: apiFetchMock };
});

// opus-recorder is loaded lazily by the voice recorder; mock it so the
// record → stop → send flow runs deterministically without a real mic.
vi.mock('opus-recorder', () => {
  class MockRecorder {
    ondataavailable: ((d: Uint8Array) => void) | null = null;
    start = () => Promise.resolve();
    stop = () => this.ondataavailable?.(new Uint8Array([1, 2, 3]));
  }
  return { default: MockRecorder };
});

vi.mock('@/lib/whatsapp-api', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/whatsapp-api')>();
  return {
    ...actual,
    useWhatsappConversations: conversationsMock,
    useWhatsappThread: threadMock,
    useWhatsappReply: () => ({ mutate: replyMutateMock, isPending: false }),
    useWhatsappReplyMedia: () => ({ mutate: replyMediaMutateMock, isPending: false }),
    useMarkConversationRead: () => ({ mutate: markReadMutateMock }),
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsMock(slug),
    hasAny: () => true,
    list: [],
  }),
}));

import { WhatsAppInbox } from './inbox';

function message(overrides: Partial<WhatsappMessage> = {}): WhatsappMessage {
  return {
    id: 1,
    direction: 'inbound',
    type: 'text',
    body: 'Hello, I want to book a consultation',
    status: 'received',
    media_url: null,
    created_at: '2026-06-10 11:00:00',
    ...overrides,
  };
}

function conversation(overrides: Partial<WhatsappConversation> = {}): WhatsappConversation {
  return {
    id: 1,
    wa_id: '923001234567',
    profile_name: 'Ayesha Khan',
    patient_id: null,
    last_inbound_at: '2026-06-10 11:00:00',
    last_read_at: null,
    window_open: true,
    window_expires_at: '2026-06-11 11:00:00',
    unread_count: 2,
    last_message: message(),
    ...overrides,
  };
}

function renderInbox(conversations: WhatsappConversation[], messages: WhatsappMessage[] = []) {
  conversationsMock.mockReturnValue({
    data: { data: conversations, meta: { current_page: 1, last_page: 1, total: conversations.length } },
    isPending: false,
  });
  threadMock.mockReturnValue({
    data: conversations.length
      ? { conversation: conversations[0], messages }
      : undefined,
    isPending: false,
  });

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return render(<WhatsAppInbox />, { wrapper });
}

// Fixtures use absolute timestamps; the window pill and day separators compute
// against the real clock, so freeze Date (only Date — userEvent needs real
// timers) or the open-window assertions expire as calendar time passes.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-10T12:00:00') });
  URL.createObjectURL = vi.fn(() => 'blob:mock-url');
  URL.revokeObjectURL = vi.fn();
});

afterAll(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.clearAllMocks();
  permissionsMock.mockImplementation(() => true);
});

describe('WhatsAppInbox', () => {
  it('lists conversations with unread badge and open-window pill', () => {
    renderInbox([conversation()]);

    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByText('Hello, I want to book a consultation')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument(); // unread badge
    expect(screen.getByText(/Open ·/)).toBeInTheDocument();
  });

  it('opening an unread conversation marks it read and shows the thread', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation()],
      [message(), message({ id: 2, direction: 'outbound', body: 'Sure! What day suits you?', status: 'read' })],
    );

    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(markReadMutateMock).toHaveBeenCalledWith(1);
    expect(screen.getByText('Sure! What day suits you?')).toBeInTheDocument();
    expect(screen.getByLabelText('Read')).toBeInTheDocument(); // double-tick on the read reply
    expect(screen.getByRole('textbox', { name: 'Reply message' })).toBeEnabled();
  });

  it('Enter sends the trimmed reply', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    const box = screen.getByRole('textbox', { name: 'Reply message' });
    await user.type(box, '  See you at 5pm  {Enter}');

    expect(replyMutateMock).toHaveBeenCalledTimes(1);
    expect(replyMutateMock.mock.calls[0][0]).toBe('See you at 5pm');
  });

  it('locks the composer when the 24h window is closed', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ window_open: false, window_expires_at: null, unread_count: 0 })],
      [message()],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.queryByRole('textbox', { name: 'Reply message' })).not.toBeInTheDocument();
    expect(screen.getByText(/It reopens when the customer messages again/)).toBeInTheDocument();
  });

  it('hides the composer entirely without the reply permission', async () => {
    permissionsMock.mockImplementation((slug) => slug !== 'whatsapp.inbox.reply');
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.queryByRole('textbox', { name: 'Reply message' })).not.toBeInTheDocument();
    expect(screen.queryByText(/It reopens when the customer messages again/)).not.toBeInTheDocument();
  });

  it('shows an empty state when there are no conversations', () => {
    renderInbox([]);

    expect(screen.getByText('No conversations yet.')).toBeInTheDocument();
  });

  it('renders an inbound image attachment fetched through the authenticated api', async () => {
    apiFetchMock.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['imgbytes'], { type: 'image/jpeg' })),
    } as unknown as Response);

    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [
        message({
          id: 9,
          type: 'image',
          body: 'My skin concern',
          media_url: '/api/whatsapp/conversations/1/media/9',
        }),
      ],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    const img = await screen.findByRole('img', { name: 'My skin concern' });
    expect(img).toHaveAttribute('src', 'blob:mock-url');
    expect(apiFetchMock).toHaveBeenCalledWith('GET', '/api/whatsapp/conversations/1/media/9');
    // Caption renders under the image.
    expect(screen.getByText('My skin concern')).toBeInTheDocument();
  });

  it('records a voice note and sends it as a media reply', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    // Start recording → the recording bar appears.
    await user.click(screen.getByRole('button', { name: 'Record voice note' }));
    expect(await screen.findByText(/Recording/)).toBeInTheDocument();

    // Stop → review bar with a Send button.
    await user.click(screen.getByRole('button', { name: 'Stop recording' }));
    await user.click(await screen.findByRole('button', { name: 'Send voice note' }));

    expect(replyMediaMutateMock).toHaveBeenCalledTimes(1);
    expect(replyMediaMutateMock.mock.calls[0][0]).toBeInstanceOf(Blob);
  });
});

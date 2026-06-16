import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import type { WhatsappConversation, WhatsappMessage } from '@/lib/whatsapp-api';

const {
  conversationsMock,
  threadMock,
  replyMutateMock,
  replyMediaMutateMock,
  typingMutateMock,
  reactMutateMock,
  loadOlderMutateMock,
  markReadMutateMock,
  markUnreadMutateMock,
  assignMutateMock,
  retryMutateMock,
  cannedListMock,
  cannedCreateMock,
  cannedUpdateMock,
  cannedDeleteMock,
  tagsListMock,
  tagConvMock,
  untagConvMock,
  createTagMock,
  notesListMock,
  addNoteMock,
  deleteNoteMock,
  fetchNextPageMock,
  healthMock,
  qualityMock,
  permissionsMock,
  apiFetchMock,
} = vi.hoisted(() => ({
  conversationsMock: vi.fn(),
  threadMock: vi.fn(),
  replyMutateMock: vi.fn(),
  replyMediaMutateMock: vi.fn(),
  typingMutateMock: vi.fn(),
  reactMutateMock: vi.fn(),
  loadOlderMutateMock: vi.fn(),
  markReadMutateMock: vi.fn(),
  markUnreadMutateMock: vi.fn(),
  assignMutateMock: vi.fn(),
  retryMutateMock: vi.fn(),
  cannedListMock: vi.fn(() => ({ data: [] as unknown[] })),
  cannedCreateMock: vi.fn(),
  cannedUpdateMock: vi.fn(),
  cannedDeleteMock: vi.fn(),
  tagsListMock: vi.fn(() => ({ data: [] as unknown[] })),
  tagConvMock: vi.fn(),
  untagConvMock: vi.fn(),
  createTagMock: vi.fn(),
  notesListMock: vi.fn(() => ({ data: [] as unknown[], isPending: false })),
  addNoteMock: vi.fn(),
  deleteNoteMock: vi.fn(),
  fetchNextPageMock: vi.fn(),
  healthMock: vi.fn(() => ({ data: { healthy: true } })),
  qualityMock: vi.fn(() => ({
    data: {
      quality_rating: 'GREEN' as 'GREEN' | 'YELLOW' | 'RED' | null,
      display_phone_number: '+92 311 1113366' as string | null,
    },
  })),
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
    useWhatsappTyping: () => ({ mutate: typingMutateMock }),
    useWhatsappReact: () => ({ mutate: reactMutateMock, isPending: false }),
    useLoadOlderMessages: () => ({ mutate: loadOlderMutateMock, isPending: false }),
    useWhatsappReplyMedia: () => ({ mutate: replyMediaMutateMock, isPending: false }),
    useMarkConversationRead: () => ({ mutate: markReadMutateMock }),
    useMarkConversationUnread: () => ({ mutate: markUnreadMutateMock, isPending: false }),
    useAssignConversation: () => ({ mutate: assignMutateMock, isPending: false }),
    useRetryMessage: () => ({ mutate: retryMutateMock, isPending: false }),
    useCannedReplies: () => cannedListMock(),
    useCreateCannedReply: () => ({ mutate: cannedCreateMock, isPending: false }),
    useUpdateCannedReply: () => ({ mutate: cannedUpdateMock, isPending: false }),
    useDeleteCannedReply: () => ({ mutate: cannedDeleteMock, isPending: false }),
    useTags: () => tagsListMock(),
    useTagConversation: () => ({ mutate: tagConvMock }),
    useUntagConversation: () => ({ mutate: untagConvMock }),
    useCreateTag: () => ({ mutate: createTagMock, isPending: false }),
    useNotes: () => notesListMock(),
    useAddNote: () => ({ mutate: addNoteMock, isPending: false }),
    useDeleteNote: () => ({ mutate: deleteNoteMock }),
    useWhatsappHealth: () => healthMock(),
    useWhatsappNumberQuality: () => qualityMock(),
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsMock(slug),
    hasAny: () => true,
    list: [],
  }),
}));

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { id: 7, name: 'Me' } }),
}));

import { WhatsAppInbox } from './inbox';

function message(overrides: Partial<WhatsappMessage> = {}): WhatsappMessage {
  return {
    id: 1,
    wamid: `wamid.${overrides.id ?? 1}`,
    direction: 'inbound',
    type: 'text',
    body: 'Hello, I want to book a consultation',
    status: 'received',
    media_url: null,
    reaction_to: null,
    reply_to: null,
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
    opted_out: false,
    tags: [],
    muted: false,
    patient: null,
    assigned_to: null,
    unread_count: 2,
    notes_count: 0,
    last_message: message(),
    ...overrides,
  };
}

function infinite(conversations: WhatsappConversation[], lastPage = 1, windowClosedCount = 0) {
  return {
    data: {
      pages: [{
        data: conversations,
        meta: { current_page: 1, last_page: lastPage, total: conversations.length, window_closed_count: windowClosedCount },
      }],
    },
    isPending: false,
    hasNextPage: lastPage > 1,
    isFetchingNextPage: false,
    fetchNextPage: fetchNextPageMock,
  };
}

function renderInbox(
  conversations: WhatsappConversation[],
  messages: WhatsappMessage[] = [],
  threadExtra: { has_more?: boolean; total?: number } = {},
) {
  conversationsMock.mockReturnValue(infinite(conversations));
  threadMock.mockReturnValue({
    data: conversations.length
      ? { conversation: conversations[0], messages, has_more: false, total: messages.length, ...threadExtra }
      : undefined,
    isPending: false,
  });

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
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
  cannedListMock.mockReturnValue({ data: [] }); // clearAllMocks keeps return overrides
  tagsListMock.mockReturnValue({ data: [] });
  notesListMock.mockReturnValue({ data: [], isPending: false });
  healthMock.mockReturnValue({ data: { healthy: true } });
  qualityMock.mockReturnValue({ data: { quality_rating: 'GREEN', display_phone_number: '+92 311 1113366' } });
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
    expect(replyMutateMock.mock.calls[0][0]).toEqual({ message: 'See you at 5pm', replyToWamid: undefined });
  });

  it('pings the typing indicator when the agent starts composing', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.type(screen.getByRole('textbox', { name: 'Reply message' }), 'Hi');
    expect(typingMutateMock).toHaveBeenCalled();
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

    expect(screen.getByText('No active conversations.')).toBeInTheDocument();
  });

  it('shows the number quality rating in the header', () => {
    renderInbox([conversation()]);
    expect(screen.getByText('Number health: High')).toBeInTheDocument();
  });

  it('maps a poor rating to "Low"', () => {
    qualityMock.mockReturnValue({ data: { quality_rating: 'RED', display_phone_number: '+92 311 1113366' } });
    renderInbox([conversation()]);
    expect(screen.getByText('Number health: Low')).toBeInTheDocument();
  });

  it('hides the quality badge when the rating is unknown', () => {
    qualityMock.mockReturnValue({ data: { quality_rating: null, display_phone_number: null } });
    renderInbox([conversation()]);
    expect(screen.queryByText(/Number health/)).not.toBeInTheDocument();
  });

  it('puts the app-wide "Enable alerts" opt-in in the page header, not the conversation list', () => {
    // Stub the Notification API so the (otherwise jsdom-hidden) opt-in renders.
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn() });
    try {
      renderInbox([conversation()]);
      const alerts = screen.getByRole('button', { name: /Enable alerts/i });
      const badge = screen.getByText('Number health: High');
      // It lives in the header actions next to the quality badge — an app-wide
      // control, not something tied to the selected conversation/filters.
      expect(alerts.parentElement).toContainElement(badge);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows a webhook-down alert when health reports unhealthy', () => {
    healthMock.mockReturnValue({ data: { healthy: false } });
    renderInbox([conversation()]);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/Incoming messages may not be arriving/i);
  });

  it('shows no alert when webhooks are healthy', () => {
    renderInbox([conversation()]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('pins a customer reaction onto its target bubble, not as a separate line', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [
        message({ id: 1, body: 'Hello there' }),
        message({ id: 7, type: 'reaction', body: '👍🏻', reaction_to: 'wamid.1' }),
      ],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    // The emoji shows pinned on the bubble; the old "Reacted …" line is gone and
    // the reaction never renders as its own "[reaction]" bubble.
    expect(screen.getByText('👍🏻')).toBeInTheDocument();
    expect(screen.queryByText(/Reacted/)).not.toBeInTheDocument();
    expect(screen.queryByText('[reaction]')).not.toBeInTheDocument();
    expect(screen.getByText('Hello there')).toBeInTheDocument();
  });

  it('shows nothing pinned when the customer removed their reaction', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [
        message({ id: 1, body: 'Hello there' }),
        message({ id: 8, type: 'reaction', body: null, reaction_to: 'wamid.1' }),
      ],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.queryByText('Removed a reaction')).not.toBeInTheDocument();
    expect(screen.getByText('Hello there')).toBeInTheDocument();
  });

  it('reacting to a customer message sends the emoji with its target wamid', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message({ id: 1, body: 'Hello there' })]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: /React to this message/ }));
    await user.click(screen.getByRole('button', { name: '👍' }));

    expect(reactMutateMock).toHaveBeenCalledTimes(1);
    expect(reactMutateMock.mock.calls[0][0]).toEqual({ wamid: 'wamid.1', emoji: '👍' });
  });

  it('renders a reply with the quoted message snippet', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [
        message({ id: 1, body: 'Do you have weekend slots?' }),
        message({ id: 2, direction: 'outbound', body: 'Yes, Saturday 3pm', reply_to: 'wamid.1' }),
      ],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.getByText('Yes, Saturday 3pm')).toBeInTheDocument();
    // The quoted original appears twice: its own bubble + the reply's snippet.
    expect(screen.getAllByText('Do you have weekend slots?').length).toBeGreaterThanOrEqual(2);
  });

  it('replying to a bubble quotes it and sends reply_to_wamid', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message({ id: 1, body: 'Original' })]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: /Reply to this message/ }));
    // The composer shows the quoted chip.
    expect(screen.getByText(/Replying to customer/)).toBeInTheDocument();

    const box = screen.getByRole('textbox', { name: 'Reply message' });
    await user.type(box, 'Sure!{Enter}');

    expect(replyMutateMock).toHaveBeenCalledTimes(1);
    expect(replyMutateMock.mock.calls[0][0]).toEqual({ message: 'Sure!', replyToWamid: 'wamid.1' });
  });

  it('shows the load-older control with "showing X of Y" when more messages exist', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [message({ id: 200, body: 'Latest message' })],
      { has_more: true, total: 240 },
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.getByRole('button', { name: /Load older messages/ })).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 240')).toBeInTheDocument();
  });

  it('loading older messages requests the page before the oldest shown', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [message({ id: 200, body: 'Latest message' })],
      { has_more: true, total: 240 },
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: /Load older messages/ }));

    expect(loadOlderMutateMock).toHaveBeenCalledTimes(1);
    expect(loadOlderMutateMock.mock.calls[0][0]).toBe(200); // the oldest message's id
  });

  it('hides the load-older control when there are no older messages', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message({ id: 1 })], { has_more: false, total: 1 });
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.queryByRole('button', { name: /Load older messages/ })).not.toBeInTheDocument();
  });

  it('the "Window closed" filter queries window-closed chats', async () => {
    const user = userEvent.setup();
    renderInbox([conversation()]);

    await user.click(screen.getByRole('button', { name: 'Window closed' }));

    expect(conversationsMock).toHaveBeenLastCalledWith('window_closed', '');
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

  it('opens an image in the preview dialog when clicked', async () => {
    apiFetchMock.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['imgbytes'], { type: 'image/jpeg' })),
    } as unknown as Response);
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [message({ id: 9, type: 'image', body: 'My skin concern', media_url: '/api/whatsapp/conversations/1/media/9' })],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(await screen.findByRole('button', { name: 'Open photo' }));
    expect(await screen.findByText('Attachment preview')).toBeInTheDocument();
  });

  it('renders a document as a file card that opens a preview', async () => {
    apiFetchMock.mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['pdfbytes'], { type: 'application/pdf' })),
    } as unknown as Response);
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [message({ id: 12, type: 'document', body: null, media_url: '/api/whatsapp/conversations/1/media/12' })],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    // A file card labelled from the mime type — not a bare "Download" link.
    const card = await screen.findByRole('button', { name: /PDF document/ });
    await user.click(card);
    expect(await screen.findByText('Attachment preview')).toBeInTheDocument();
  });

  it('auto-scrolls when a new message arrives but not on a status-only update', async () => {
    const scrollSpy = HTMLElement.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const user = userEvent.setup();
    const { rerender } = renderInbox([conversation({ unread_count: 0 })], [message({ id: 1 })]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));
    scrollSpy.mockClear();

    // A status-only update (same last message id) must NOT re-scroll and yank
    // a user who scrolled up to read history.
    threadMock.mockReturnValue({
      data: { conversation: conversation({ unread_count: 0 }), messages: [message({ id: 1, status: 'read' })] },
      isPending: false,
    });
    rerender(<WhatsAppInbox />);
    expect(scrollSpy).not.toHaveBeenCalled();

    // A genuinely new message (new last id) does scroll.
    threadMock.mockReturnValue({
      data: {
        conversation: conversation({ unread_count: 0 }),
        messages: [message({ id: 1 }), message({ id: 2, direction: 'outbound', body: 'On our way!' })],
      },
      isPending: false,
    });
    rerender(<WhatsAppInbox />);
    expect(scrollSpy).toHaveBeenCalled();
  });

  it('separates window-state "View" pills from the triage "Filter" lenses', () => {
    renderInbox([conversation()]);

    // Two distinct labelled groups, not one flat row mixing the two concepts.
    expect(screen.getByText('View')).toBeInTheDocument();
    expect(screen.getByText('Filter')).toBeInTheDocument();

    // View = reply-window state.
    expect(screen.getByRole('button', { name: /^Active/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Window closed/ })).toBeInTheDocument();

    // Filter = triage lenses.
    expect(screen.getByRole('button', { name: 'Unread' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mine' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unassigned' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Spam' })).toBeInTheDocument();
  });

  it('shows the closed-window count on the "Window closed" pill', () => {
    conversationsMock.mockReturnValue(infinite([conversation()], 1, 3));
    render(<WhatsAppInbox />, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      ),
    });

    expect(screen.getByRole('button', { name: /Window closed/ })).toHaveTextContent('3');
  });

  it('no longer offers a Resolve / Resolved control', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.queryByRole('button', { name: /resolve/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/resolved/i)).not.toBeInTheDocument();
  });

  it('shows a Retry action on a failed outbound message', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0 })],
      [message({ id: 5, direction: 'outbound', type: 'text', body: 'See you at 5', status: 'failed' })],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(retryMutateMock.mock.calls[0][0]).toBe(5);
  });

  it('shows a Load more button when more pages exist and fetches the next page', async () => {
    conversationsMock.mockReturnValue(infinite([conversation({ unread_count: 0 })], 3)); // last_page 3
    const user = userEvent.setup();
    render(<WhatsAppInbox />, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      ),
    });

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(fetchNextPageMock).toHaveBeenCalledTimes(1);
  });

  it('hides Load more on the last page', () => {
    renderInbox([conversation()]); // single page
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('renders a search box for the conversation list', () => {
    renderInbox([conversation()]);
    expect(screen.getByRole('searchbox', { name: 'Search conversations' })).toBeInTheDocument();
  });

  it('assigns the conversation to the current user', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ assigned_to: null, unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(assignMutateMock).toHaveBeenCalledWith(7); // current user id
  });

  it('marks the open conversation as unread', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: 'Mark unread' }));
    expect(markUnreadMutateMock).toHaveBeenCalledWith(1); // conversation id
  });

  it('shows "you" and allows unassigning a chat assigned to me', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ assigned_to: { id: 7, name: 'Me' }, unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.getByText(/Assigned ·/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unassign' }));
    expect(assignMutateMock).toHaveBeenCalledWith(null);
  });

  it('shows the matched patient name as the title (CRM name wins) and no View-patient link', async () => {
    const user = userEvent.setup();
    renderInbox(
      [conversation({ patient: { id: 42, name: 'Bilal Ahmed' }, profile_name: 'whatsappname', unread_count: 0 })],
      [message()],
    );
    // The CRM patient name wins over the WhatsApp profile name.
    await user.click(screen.getByRole('button', { name: /Bilal Ahmed/ }));
    expect(screen.getAllByText('Bilal Ahmed').length).toBeGreaterThan(0);

    // The "View patient" link was removed.
    expect(screen.queryByRole('link', { name: /View patient/i })).not.toBeInTheDocument();
  });

  it('blocks the composer and shows a badge when the customer opted out', async () => {
    const user = userEvent.setup();
    renderInbox([conversation({ opted_out: true, unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.getByText(/opted out \(texted STOP\)/i)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Reply message' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record voice note' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Opted out').length).toBeGreaterThan(0);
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
    const arg = replyMediaMutateMock.mock.calls[0][0];
    expect(arg.file).toBeInstanceOf(Blob);
    expect(arg.filename).toBe('voice-note.ogg');
  });

  it('shows applied tag chips and applies a tag from the picker', async () => {
    tagsListMock.mockReturnValue({ data: [{ id: 5, name: 'Hot lead', color: 'warning', is_muting: false }] });
    const user = userEvent.setup();
    renderInbox(
      [conversation({ unread_count: 0, tags: [{ id: 9, name: 'Interested', color: 'accent', is_muting: false }] })],
      [message()],
    );
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    expect(screen.getAllByText('Interested').length).toBeGreaterThan(0); // applied chip

    await user.click(screen.getByRole('button', { name: 'Tags' }));
    await user.click(await screen.findByText('Hot lead'));
    expect(tagConvMock).toHaveBeenCalledWith(5);
  });

  it('lists internal notes and adds a private note', async () => {
    notesListMock.mockReturnValue({
      data: [{ id: 3, body: 'Called, asked to follow up Monday', author: 'Sara', created_at: '2026-06-10 10:00:00' }],
      isPending: false,
    });
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0, notes_count: 1 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    // The trigger reflects the note count from the conversation.
    const notesBtn = screen.getByRole('button', { name: 'Notes' });
    expect(notesBtn).toHaveTextContent('Notes (1)');
    await user.click(notesBtn);
    expect(await screen.findByText('Called, asked to follow up Monday')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'New note' }), 'VIP — handle personally');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(addNoteMock.mock.calls[0][0]).toBe('VIP — handle personally');
  });

  it('inserts a canned reply into the draft', async () => {
    cannedListMock.mockReturnValue({ data: [{ id: 1, title: 'Prices', body: 'Our prices are great' }] });
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: 'Canned replies' }));
    await user.click(await screen.findByText('Prices'));

    expect(screen.getByRole('textbox', { name: 'Reply message' })).toHaveValue('Our prices are great');
  });

  it('edits a canned reply — opens a pre-filled form and saves the update', async () => {
    cannedListMock.mockReturnValue({ data: [{ id: 1, title: 'Prices', body: 'Our prices are great' }] });
    const user = userEvent.setup();
    renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    await user.click(screen.getByRole('button', { name: 'Canned replies' }));
    await user.click(await screen.findByRole('button', { name: 'Edit Prices' }));

    // The form is pre-filled with the existing reply.
    const titleInput = screen.getByRole('textbox', { name: 'Canned reply title' });
    expect(titleInput).toHaveValue('Prices');
    const bodyInput = screen.getByRole('textbox', { name: 'Canned reply text' });
    await user.clear(bodyInput);
    await user.type(bodyInput, 'Our prices are very competitive');
    await user.click(screen.getByRole('button', { name: 'Update' }));

    expect(cannedUpdateMock).toHaveBeenCalledWith(
      { id: 1, title: 'Prices', body: 'Our prices are very competitive' },
      expect.anything(),
    );
  });

  it('attaches a photo and sends it with a caption', async () => {
    const user = userEvent.setup();
    const { container } = renderInbox([conversation({ unread_count: 0 })], [message()]);
    await user.click(screen.getByRole('button', { name: /Ayesha Khan/ }));

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['x'], 'offer.jpg', { type: 'image/jpeg' }));

    expect(screen.getByText('offer.jpg')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Attachment caption' }), 'June offers');
    await user.click(screen.getByRole('button', { name: 'Send attachment' }));

    expect(replyMediaMutateMock).toHaveBeenCalledTimes(1);
    const sent = replyMediaMutateMock.mock.calls[0][0];
    expect(sent.filename).toBe('offer.jpg');
    expect(sent.caption).toBe('June offers');
  });
});

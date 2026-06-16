/**
 * WhatsApp inbox — master-detail chat workspace (Phase 2 v1).
 *
 * Layout mirrors the Cash Movements workspace (the settled master-detail
 * surface): conversation list in a left rail, chat thread + composer right.
 * Chat conventions follow WhatsApp Web so the team needs zero training:
 * inbound bubbles left, outbound right, day separators, delivery ticks.
 *
 * Meta-policy guardrails are structural: the composer locks itself when the
 * 24h service window is closed (no template path exists in v1 — free-tier +
 * reply-only by design), and replying is gated by `whatsapp.inbox.reply`.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Ban, Bell, Check, CheckCheck, CircleAlert, FileText, Lock, Mail, MessageCircle, MessageSquareText, Mic, Paperclip, Pencil, Plus, RefreshCw, Reply, Search, SendHorizonal, SmilePlus, Square, StickyNote, Tag as TagIcon, Trash2, UserRound, X } from 'lucide-react';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AttachmentGalleryDialog } from '@/components/cashflow/attachment-gallery-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { Spinner } from '@/components/ui/spinner';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { notificationsSupported } from '@/lib/whatsapp-notify';
import { toast } from '@/lib/toast';
import {
  conversationTitle,
  messageDayLabel,
  messageTimeLabel,
  useAddNote,
  useAssignConversation,
  useCannedReplies,
  useUpdateCannedReply,
  useCreateCannedReply,
  useDeleteCannedReply,
  useDeleteNote,
  useMarkConversationRead,
  useMarkConversationUnread,
  useNotes,
  useRetryMessage,
  useTagConversation,
  useTags,
  useUntagConversation,
  useWhatsappConversations,
  useWhatsappHealth,
  useWhatsappNumberQuality,
  useWhatsappReply,
  useWhatsappReplyMedia,
  useWhatsappThread,
  useWhatsappTyping,
  useWhatsappReact,
  useLoadOlderMessages,
  windowRemainingLabel,
  type CannedReply,
  type ConversationFilter,
  type QualityRating,
  type WhatsappConversation,
  type WhatsappMessage,
} from '@/lib/whatsapp-api';
import { formatDuration, useVoiceRecorder } from '@/lib/whatsapp-voice';
import { useAuth } from '@/lib/auth';
import { useDebouncedValue } from '@/lib/use-debounced-value';

const MAX_MESSAGE_LENGTH = 4096;

// "View" = the reply-window state (which inbox). "Active" is the default and
// shows only chats we can still message; "Window closed" is everything past the
// 24h window. These are a different axis from the triage lenses below, so they
// render as their own group.
const VIEW_FILTERS: { value: ConversationFilter; label: string }[] = [
  { value: 'all', label: 'Active' },
  { value: 'window_closed', label: 'Window closed' },
];

// "Filter" = triage lenses, applied across both window states.
const LENS_FILTERS: { value: ConversationFilter; label: string }[] = [
  { value: 'unread', label: 'Unread' },
  { value: 'mine', label: 'Mine' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'muted', label: 'Spam' },
];

const QUALITY: Record<QualityRating, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  GREEN: { label: 'High', variant: 'success' },
  YELLOW: { label: 'Medium', variant: 'warning' },
  RED: { label: 'Low', variant: 'danger' },
};

/** Meta's quality rating for the WhatsApp number, shown in the page header. */
function NumberQualityBadge({ rating }: { rating: QualityRating | null }) {
  if (rating == null || !(rating in QUALITY)) return null;
  const q = QUALITY[rating];
  return (
    <Badge variant={q.variant} dot className="gap-1.5" title="Meta's quality rating for your WhatsApp number">
      Number health: {q.label}
    </Badge>
  );
}

/** A single conversation-list filter pill, with an optional count chip. */
function FilterPill({
  label,
  active,
  onClick,
  count,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-12 font-medium transition-colors',
        active ? 'bg-brand-blue text-white' : 'bg-surface text-fg-muted hover:text-fg',
      )}
    >
      {label}
      {count != null && count > 0 && (
        <span
          className={cn(
            'nums-tabular rounded-full px-1.5 text-11',
            active ? 'bg-white/20 text-white' : 'bg-elevated text-fg-subtle',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export function WhatsAppInbox() {
  const { has } = usePermissions();
  const canReply = has('whatsapp.inbox.reply');

  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput, 300);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const list = useWhatsappConversations(filter, search);
  const markRead = useMarkConversationRead();
  const health = useWhatsappHealth(true);
  const quality = useWhatsappNumberQuality(true);

  // Derive once per data change, not on every poll-driven re-render.
  const conversations = useMemo(() => list.data?.pages.flatMap((p) => p.data) ?? [], [list.data]);
  const total = list.data?.pages[0]?.meta.total;
  const windowClosedCount = list.data?.pages[0]?.meta.window_closed_count ?? 0;
  const selected = conversations.find((c) => c.id === selectedId) ?? null;
  const webhookDown = health.data?.healthy === false;

  // Stable across renders so the memoized ConversationRow isn't invalidated by
  // a fresh closure each poll. `mutate` is referentially stable in React Query.
  const markReadMutate = markRead.mutate;
  const openConversation = useCallback(
    (c: WhatsappConversation) => {
      setSelectedId(c.id);
      if (c.unread_count > 0) markReadMutate(c.id);
    },
    [markReadMutate],
  );

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-[1500px] flex-col space-y-3 overflow-hidden px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="WhatsApp"
        total={total}
        subtitle="Customer conversations — replies allowed within 24h of their last message"
        actions={
          <>
            <NumberQualityBadge rating={quality.data?.quality_rating ?? null} />
            <NotificationOptIn />
          </>
        }
      />

      {webhookDown && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-none border border-danger/30 bg-danger/10 px-3 py-2 text-13 text-danger"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Incoming messages may not be arriving — recent replies got no delivery update from WhatsApp.
            Check the Meta webhook subscription is still active.
          </span>
        </div>
      )}

      <Card className="flex min-h-0 flex-1 rounded-none">
        {/* Left rail — conversation list */}
        <div className="flex w-full max-w-[340px] shrink-0 flex-col border-r border-hairline">
          <div className="shrink-0 border-b border-hairline p-2">
            <label className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5">
              <Search className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, number, or message…"
                aria-label="Search conversations"
                className="min-w-0 flex-1 bg-transparent text-13 text-fg placeholder:text-fg-subtle focus:outline-none"
              />
            </label>
          </div>
          <div className="flex shrink-0 flex-col gap-2 border-b border-hairline px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 w-11 shrink-0 text-11 font-medium uppercase tracking-wide text-fg-subtle">View</span>
              {VIEW_FILTERS.map((f) => (
                <FilterPill
                  key={f.value}
                  label={f.label}
                  active={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  count={f.value === 'window_closed' ? windowClosedCount : undefined}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 w-11 shrink-0 text-11 font-medium uppercase tracking-wide text-fg-subtle">Filter</span>
              {LENS_FILTERS.map((f) => (
                <FilterPill
                  key={f.value}
                  label={f.label}
                  active={filter === f.value}
                  onClick={() => setFilter(f.value)}
                />
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.isPending ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : conversations.length === 0 ? (
              <EmptyState icon={<MessageCircle className="size-5" />}>
                {search.trim()
                  ? 'No matches.'
                  : filter === 'unread'
                    ? 'No unread conversations.'
                    : filter === 'window_closed'
                      ? 'No closed-window chats.'
                      : 'No active conversations.'}
              </EmptyState>
            ) : (
              <ul>
                {conversations.map((c) => (
                  <ConversationRow
                    key={c.id}
                    conversation={c}
                    active={c.id === selectedId}
                    onOpen={openConversation}
                  />
                ))}
                {list.hasNextPage && (
                  <li className="p-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={() => list.fetchNextPage()}
                      disabled={list.isFetchingNextPage}
                    >
                      {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>

        {/* Right pane — thread + composer */}
        <div className="flex min-w-0 flex-1 flex-col">
          {selected == null ? (
            <EmptyState icon={<MessageCircle className="size-5" />} className="m-auto bg-transparent">
              Select a conversation to read and reply.
            </EmptyState>
          ) : (
            <ConversationThread key={selected.id} conversation={selected} canReply={canReply} />
          )}
        </div>
      </Card>
    </div>
  );
}

const ConversationRow = memo(function ConversationRow({
  conversation: c,
  active,
  onOpen,
}: {
  conversation: WhatsappConversation;
  active: boolean;
  onOpen: (c: WhatsappConversation) => void;
}) {
  const title = conversationTitle(c);
  const windowLabel = windowRemainingLabel(c.window_expires_at);
  const unread = c.unread_count > 0;

  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(c)}
        className={cn(
          'flex w-full items-center gap-3 border-b border-hairline px-3 py-3 text-left transition-colors hover:bg-surface',
          active && 'bg-surface',
        )}
      >
        <Avatar className="size-9">
          <AvatarFallback>{title.replace('+', '').charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={cn('truncate text-13', unread ? 'font-semibold text-fg' : 'font-medium text-fg-muted')}>
              {title}
            </span>
            {c.last_message && (
              <span className="shrink-0 text-11 text-fg-subtle">
                {messageTimeLabel(c.last_message.created_at)}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={cn('truncate text-12', unread ? 'text-fg' : 'text-fg-subtle')}>
              {c.last_message?.direction === 'outbound' && 'You: '}
              {c.last_message?.body ?? '—'}
            </span>
            {unread && (
              <Badge variant="brand" className="shrink-0 nums-tabular">{c.unread_count}</Badge>
            )}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1">
            {c.opted_out ? (
              <Badge variant="danger">Opted out</Badge>
            ) : c.window_open && windowLabel ? (
              <Badge variant="success" dot>Open · {windowLabel}</Badge>
            ) : (
              <Badge variant="neutral">Expired</Badge>
            )}
            {c.tags.map((t) => (
              <Badge key={t.id} variant={t.color}>{t.name}</Badge>
            ))}
            {c.assigned_to && (
              <span className="inline-flex items-center gap-0.5 text-11 text-fg-subtle">
                <UserRound className="size-3" aria-hidden />
                {c.assigned_to.name.split(' ')[0]}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
});

function ConversationThread({
  conversation,
  canReply,
}: {
  conversation: WhatsappConversation;
  canReply: boolean;
}) {
  const thread = useWhatsappThread(conversation.id);
  // The message being quoted (a reply). Lives here so a bubble can set it and
  // the composer can consume it; resets per conversation (this view is keyed).
  const [replyTo, setReplyTo] = useState<WhatsappMessage | null>(null);

  // Older pages loaded on demand. The thread query keeps polling the latest 200;
  // these accumulate before them. olderHasMore tracks the last page's flag (null
  // = not yet loaded, fall back to the thread's has_more).
  const [older, setOlder] = useState<WhatsappMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const loadOlder = useLoadOlderMessages(conversation.id);

  const messages = useMemo(() => {
    const latest = thread.data?.messages ?? [];
    if (older.length === 0) return latest;
    // Older are strictly before the latest page; dedupe defensively by id.
    const latestIds = new Set(latest.map((m) => m.id));
    return [...older.filter((m) => !latestIds.has(m.id)), ...latest];
  }, [thread.data, older]);

  const hasMoreOlder = olderHasMore ?? thread.data?.has_more ?? false;

  const onLoadOlder = () => {
    const oldestId = messages[0]?.id;
    if (oldestId == null || oldestId < 0 || loadOlder.isPending) return;
    loadOlder.mutate(oldestId, {
      onSuccess: (res) => {
        setOlder((prev) => [...res.messages, ...prev]);
        setOlderHasMore(res.has_more);
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not load older messages'),
    });
  };

  return (
    <>
      {/* Thread header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-hairline px-4 py-2.5">
        <Avatar className="size-8">
          <AvatarFallback>
            {conversationTitle(conversation).replace('+', '').charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="truncate text-13 font-semibold text-fg">{conversationTitle(conversation)}</div>
          <div className="flex items-center gap-2 text-11 text-fg-subtle">
            <span>+{conversation.wa_id}</span>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
          {conversation.tags.map((t) => (
            <Badge key={t.id} variant={t.color}>{t.name}</Badge>
          ))}
          <TagPicker conversation={conversation} />
          <NotesPicker conversation={conversation} />
          <AssignControl conversation={conversation} />
          <MarkUnreadControl conversation={conversation} />
          {conversation.opted_out ? (
            <Badge variant="danger">Opted out</Badge>
          ) : conversation.window_open ? (
            <Badge variant="success" dot>
              Reply window open{windowRemainingLabel(conversation.window_expires_at) ? ` · ${windowRemainingLabel(conversation.window_expires_at)}` : ''}
            </Badge>
          ) : (
            <Badge variant="neutral">Reply window closed</Badge>
          )}
        </div>
      </div>

      {/* Messages */}
      <MessageList
        messages={messages}
        loading={thread.isPending}
        conversationId={conversation.id}
        onQuote={canReply ? setReplyTo : undefined}
        onLoadOlder={hasMoreOlder ? onLoadOlder : undefined}
        loadingOlder={loadOlder.isPending}
        total={thread.data?.total ?? messages.length}
      />

      {/* Composer */}
      {canReply && (
        <ReplyComposer conversation={conversation} replyTo={replyTo} onClearReply={() => setReplyTo(null)} />
      )}
    </>
  );
}

/** "Assign to me" / "Unassign" so the team can see who's handling each chat. */
function AssignControl({ conversation }: { conversation: WhatsappConversation }) {
  const { user } = useAuth();
  const meId = typeof user?.id === 'number' ? user.id : null;
  const assign = useAssignConversation(conversation.id);
  const assignee = conversation.assigned_to;
  const mine = assignee != null && assignee.id === meId;

  return (
    <span className="flex items-center gap-1.5 text-11">
      <span className="text-fg-subtle">
        {assignee ? (
          <>Assigned · <span className="font-medium text-fg">{mine ? 'you' : assignee.name}</span></>
        ) : (
          'Unassigned'
        )}
      </span>
      {mine ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => assign.mutate(null)} disabled={assign.isPending}>
          Unassign
        </Button>
      ) : (
        meId != null && (
          <Button type="button" variant="ghost" size="sm" onClick={() => assign.mutate(meId)} disabled={assign.isPending}>
            Assign to me
          </Button>
        )
      )}
    </span>
  );
}

/** Re-flag a conversation as unread so the team can come back to it later. */
function MarkUnreadControl({ conversation }: { conversation: WhatsappConversation }) {
  const markUnread = useMarkConversationUnread();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => markUnread.mutate(conversation.id)}
      disabled={markUnread.isPending}
    >
      <Mail className="size-3.5" aria-hidden /> Mark unread
    </Button>
  );
}

/** Saved quick-answers — click to insert into the draft; add/delete inline. */
function CannedReplies({ onInsert }: { onInsert: (body: string) => void }) {
  const list = useCannedReplies(true);
  const create = useCreateCannedReply();
  const update = useUpdateCannedReply();
  const remove = useDeleteCannedReply();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const replies = list.data ?? [];
  const saving = create.isPending || update.isPending;

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setTitle('');
    setBody('');
  };
  const openAdd = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setFormOpen(true);
  };
  const openEdit = (r: CannedReply) => {
    setEditingId(r.id);
    setTitle(r.title);
    setBody(r.body);
    setFormOpen(true);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    const b = body.trim();
    if (!t || !b) return;
    const opts = {
      onSuccess: () => closeForm(),
      onError: (err: unknown) => toast.error(err instanceof Error ? err.message : 'Could not save'),
    };
    if (editingId != null) update.mutate({ id: editingId, title: t, body: b }, opts);
    else create.mutate({ title: t, body: b }, opts);
  };

  return (
    <Popover onOpenChange={(open) => !open && closeForm()}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label="Canned replies">
          <MessageSquareText className="size-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="max-h-64 overflow-y-auto">
          {replies.length === 0 ? (
            <p className="px-3 py-3 text-12 text-fg-subtle">No saved replies yet.</p>
          ) : (
            <ul>
              {replies.map((r) => (
                <li key={r.id} className="flex items-start gap-2 border-b border-hairline px-3 py-2 hover:bg-surface">
                  <PopoverClose asChild>
                    <button type="button" onClick={() => onInsert(r.body)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-13 font-medium text-fg">{r.title}</span>
                      <span className="block truncate text-12 text-fg-subtle">{r.body}</span>
                    </button>
                  </PopoverClose>
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    aria-label={`Edit ${r.title}`}
                    className="mt-0.5 shrink-0 text-fg-subtle hover:text-brand-blue"
                  >
                    <Pencil className="size-3.5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove.mutate(r.id)}
                    aria-label={`Delete ${r.title}`}
                    className="mt-0.5 shrink-0 text-fg-subtle hover:text-danger"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {formOpen ? (
          <form className="space-y-2 border-t border-hairline p-3" onSubmit={submit}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g. Prices)"
              aria-label="Canned reply title"
              className="w-full rounded-lg border border-hairline bg-surface px-2 py-1 text-12 text-fg focus:outline-none focus:ring-2 focus:ring-brand-blue/40"
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Reply text…"
              aria-label="Canned reply text"
              rows={2}
              className="w-full resize-none rounded-lg border border-hairline bg-surface px-2 py-1 text-12 text-fg focus:outline-none focus:ring-2 focus:ring-brand-blue/40"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={closeForm}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving || !title.trim() || !body.trim()}>
                {editingId != null ? 'Update' : 'Save'}
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={openAdd}
            className="flex w-full items-center gap-1.5 border-t border-hairline px-3 py-2 text-12 font-medium text-brand-blue hover:bg-surface"
          >
            <Plus className="size-3.5" aria-hidden /> Add canned reply
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}


/** Apply/remove tags on a conversation; create/delete tag definitions inline. */
function TagPicker({ conversation }: { conversation: WhatsappConversation }) {
  const tags = useTags(true);
  const tagConv = useTagConversation(conversation.id);
  const untagConv = useUntagConversation(conversation.id);

  const applied = useMemo(() => new Set(conversation.tags.map((t) => t.id)), [conversation.tags]);
  const allTags = tags.data ?? [];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label="Tags">
          <TagIcon className="size-3.5" aria-hidden /> Tag
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="max-h-64 overflow-y-auto p-1">
          {allTags.length === 0 ? (
            <p className="px-2 py-2 text-12 text-fg-subtle">No tags yet.</p>
          ) : (
            allTags.map((t) => {
              const on = applied.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => (on ? untagConv.mutate(t.id) : tagConv.mutate(t.id))}
                  className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface"
                >
                  <Check className={cn('size-3.5 shrink-0 text-brand-blue', on ? 'opacity-100' : 'opacity-0')} aria-hidden />
                  <Badge variant={t.color}>{t.name}</Badge>
                  {t.is_muting && <span className="text-11 text-fg-subtle">mutes</span>}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Internal notes (private team annotations) for a conversation. */
function NotesPicker({ conversation }: { conversation: WhatsappConversation }) {
  const [open, setOpen] = useState(false);
  const notes = useNotes(open ? conversation.id : null); // load only when opened
  const addNote = useAddNote(conversation.id);
  const deleteNote = useDeleteNote(conversation.id);
  const [draft, setDraft] = useState('');
  const list = notes.data ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label="Notes">
          <StickyNote className="size-3.5" aria-hidden /> Notes{conversation.notes_count > 0 ? ` (${conversation.notes_count})` : ''}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="max-h-56 overflow-y-auto p-2">
          {notes.isPending ? (
            <div className="flex justify-center py-4"><Spinner className="size-4" /></div>
          ) : list.length === 0 ? (
            <p className="px-1 py-2 text-12 text-fg-subtle">No notes yet.</p>
          ) : (
            <ul className="space-y-2">
              {list.map((n) => (
                <li key={n.id} className="rounded-lg bg-surface p-2">
                  <p className="whitespace-pre-wrap break-words text-12 text-fg">{n.body}</p>
                  <div className="mt-1 flex items-center justify-between text-11 text-fg-subtle">
                    <span>{n.author ?? 'Unknown'} · {messageTimeLabel(n.created_at)}</span>
                    <button type="button" aria-label="Delete note" onClick={() => deleteNote.mutate(n.id)} className="hover:text-danger">
                      <Trash2 className="size-3" aria-hidden />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form
          className="flex items-end gap-2 border-t border-hairline p-2"
          onSubmit={(e) => {
            e.preventDefault();
            const body = draft.trim();
            if (!body) return;
            addNote.mutate(body, {
              onSuccess: () => setDraft(''),
              onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not add note'),
            });
          }}
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add a private note…"
            aria-label="New note"
            rows={2}
            className="min-h-9 flex-1 resize-none rounded-lg border border-hairline bg-surface px-2 py-1 text-12 text-fg focus:outline-none focus:ring-2 focus:ring-brand-blue/40"
          />
          <Button type="submit" size="sm" disabled={!draft.trim() || addNote.isPending}>
            Add
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function MessageList({
  messages,
  loading,
  conversationId,
  onQuote,
  onLoadOlder,
  loadingOlder,
  total,
}: {
  messages: WhatsappMessage[];
  loading: boolean;
  conversationId: number;
  onQuote?: (m: WhatsappMessage) => void;
  /** Load the previous page of older messages; undefined when none remain. */
  onLoadOlder?: () => void;
  loadingOlder?: boolean;
  /** Full conversation message count, for the "showing X of Y" progress. */
  total?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  // Whether the user is pinned to the bottom — so a polled history/status
  // update doesn't yank them away while they're scrolled up reading.
  const atBottomRef = useRef(true);

  const onScroll = () => {
    const el = containerRef.current;
    if (el) atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const last = messages.length ? messages[messages.length - 1] : null;
  const lastId = last?.id ?? null;
  const firstId = messages.length ? messages[0].id : null;

  // Keep the viewport anchored when OLDER messages are prepended (load-older),
  // instead of jerking to the top: offset scrollTop by the height just added.
  const prevFirstIdRef = useRef(firstId);
  const prevScrollHeightRef = useRef(0);
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (prevFirstIdRef.current != null && firstId != null && firstId < prevFirstIdRef.current) {
      el.scrollTop += el.scrollHeight - prevScrollHeightRef.current;
    }
    prevFirstIdRef.current = firstId;
    prevScrollHeightRef.current = el.scrollHeight;
  }, [firstId, messages.length]);

  // Scroll to the newest message only when the user was already at the bottom,
  // or when that newest message is their own send. Trigger on the last id (not
  // the count) so a same-length status update (sent→delivered→read) is ignored.
  useEffect(() => {
    if (atBottomRef.current || last?.direction === 'outbound') {
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId]);

  // Precompute day separators + collect reactions (which render ON their target
  // bubble, not as their own line) + index messages by wamid (to resolve quoted
  // replies). Recomputed only when the message-set changes.
  const { rows, reactionsByWamid, byWamid } = useMemo(() => buildRows(messages), [messages]);

  if (loading) {
    return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  }

  return (
    <div ref={containerRef} onScroll={onScroll} className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-surface px-4 py-3">
      {onLoadOlder && (
        <div className="flex flex-col items-center gap-1 pb-2">
          <button
            type="button"
            onClick={onLoadOlder}
            disabled={loadingOlder}
            className="rounded-full border border-hairline bg-elevated px-3 py-1 text-12 font-medium text-fg-muted transition hover:text-fg disabled:opacity-50"
          >
            {loadingOlder ? 'Loading…' : 'Load older messages'}
          </button>
          {total != null && (
            <span className="text-11 text-fg-subtle">
              Showing {messages.length.toLocaleString()} of {total.toLocaleString()}
            </span>
          )}
        </div>
      )}
      {rows.map(({ m, day, showDay }) => (
        <div key={m.id}>
          {showDay && (
            <div className="my-2 flex justify-center">
              <span className="rounded-full bg-elevated px-2.5 py-0.5 text-11 font-medium text-fg-subtle shadow-sm">
                {day}
              </span>
            </div>
          )}
          <MessageBubble
            message={m}
            conversationId={conversationId}
            reactions={m.wamid ? reactionsByWamid.get(m.wamid) : undefined}
            quoted={m.reply_to ? byWamid.get(m.reply_to) : undefined}
            onQuote={onQuote}
          />
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  );
}

interface PinnedReaction {
  emoji: string;
  /** True when WE reacted (outbound); false when the customer reacted. */
  outbound: boolean;
}

/**
 * Split the thread into renderable rows + a map of reactions keyed by the wamid
 * of the message they target. Reactions aren't shown as their own bubble — the
 * latest one per (target, reactor) is pinned onto the target message; an empty
 * emoji means it was removed.
 */
function buildRows(messages: WhatsappMessage[]) {
  const latest = new Map<string, PinnedReaction | null>();
  for (const m of messages) {
    if (m.type !== 'reaction' || !m.reaction_to) continue;
    const key = `${m.reaction_to} ${m.direction}`;
    latest.set(key, m.body ? { emoji: m.body, outbound: m.direction === 'outbound' } : null);
  }

  const reactionsByWamid = new Map<string, PinnedReaction[]>();
  for (const [key, val] of latest) {
    if (!val) continue;
    const wamid = key.slice(0, key.indexOf(' '));
    const arr = reactionsByWamid.get(wamid) ?? [];
    arr.push(val);
    reactionsByWamid.set(wamid, arr);
  }

  const byWamid = new Map<string, WhatsappMessage>();
  let lastDay = '';
  const rows: { m: WhatsappMessage; day: string; showDay: boolean }[] = [];
  for (const m of messages) {
    if (m.wamid) byWamid.set(m.wamid, m);
    if (m.type === 'reaction') continue; // pinned onto its target instead
    const day = messageDayLabel(m.created_at);
    const showDay = day !== lastDay;
    lastDay = day;
    rows.push({ m, day, showDay });
  }
  return { rows, reactionsByWamid, byWamid };
}

/** One-line preview of a quoted message for the reply snippet. */
function quotedSnippet(m: WhatsappMessage): string {
  if (m.body) return m.body;
  if (m.media_url) return '📎 Attachment';
  return `[${m.type}]`;
}

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const MessageBubble = memo(function MessageBubble({
  message: m,
  conversationId,
  reactions,
  quoted,
  onQuote,
}: {
  message: WhatsappMessage;
  conversationId: number;
  reactions?: PinnedReaction[];
  /** The message this one quotes (a reply), resolved from the thread. */
  quoted?: WhatsappMessage;
  onQuote?: (m: WhatsappMessage) => void;
}) {
  const outbound = m.direction === 'outbound';
  const canRetry = outbound && m.status === 'failed' && m.type === 'text';
  // We can only react to the customer's messages (Meta requires an inbound
  // target), and only while we have its wamid.
  const canReact = !outbound && !!m.wamid;
  const canQuote = !!onQuote && !!m.wamid;
  const currentAgentEmoji = reactions?.find((r) => r.outbound)?.emoji;

  return (
    <div className={cn('group flex flex-col', outbound ? 'items-end' : 'items-start')}>
      <div className={cn('flex max-w-[85%] items-center gap-1', outbound ? 'flex-row-reverse' : 'flex-row')}>
        <div
          className={cn(
            'min-w-0 rounded-lg px-3 py-1.5 shadow-sm',
            outbound ? 'bg-brand-blue text-white' : 'bg-elevated text-fg',
          )}
        >
          {m.reply_to && (
            <div
              className={cn(
                'mb-1 border-l-2 pl-2 text-12',
                outbound ? 'border-white/50 text-white/80' : 'border-brand-blue text-fg-muted',
              )}
            >
              <span className="block font-medium">
                {quoted ? (quoted.direction === 'outbound' ? 'You' : 'Customer') : 'Message'}
              </span>
              <span className="line-clamp-2">{quoted ? quotedSnippet(quoted) : '…'}</span>
            </div>
          )}
          {m.media_url ? (
            <>
              <WhatsAppMedia message={m} />
              {m.body && <p className="mt-1 whitespace-pre-wrap break-words text-13">{m.body}</p>}
            </>
          ) : (
            <p className="whitespace-pre-wrap break-words text-13">{m.body ?? `[${m.type}]`}</p>
          )}
          <span
            className={cn(
              'mt-0.5 flex items-center justify-end gap-1 text-11',
              outbound ? 'text-white/70' : 'text-fg-subtle',
            )}
          >
            {messageTimeLabel(m.created_at)}
            {outbound && <DeliveryTicks status={m.status} />}
            {canRetry && <RetryButton conversationId={conversationId} messageId={m.id} />}
          </span>
        </div>
        {(canQuote || canReact) && (
          <div className="flex items-center gap-0.5">
            {canQuote && (
              <button
                type="button"
                aria-label="Reply to this message"
                onClick={() => onQuote!(m)}
                className="rounded-full p-1 text-fg-subtle opacity-0 transition hover:bg-elevated hover:text-fg focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Reply className="size-4" aria-hidden />
              </button>
            )}
            {canReact && (
              <ReactionPicker conversationId={conversationId} wamid={m.wamid!} currentEmoji={currentAgentEmoji} />
            )}
          </div>
        )}
      </div>
      {reactions && reactions.length > 0 && (
        <div className={cn('-mt-1.5 flex gap-0.5', outbound ? 'pr-1.5' : 'pl-1.5')}>
          {reactions.map((r, i) => (
            <span
              key={i}
              className="rounded-full border border-border bg-surface px-1.5 py-0.5 text-13 shadow-sm"
              title={r.outbound ? 'Your reaction' : "Customer's reaction"}
            >
              {r.emoji}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});

/** Pick an emoji to react to one of the customer's messages (toggles off if you
 *  pick the one you already sent). */
function ReactionPicker({
  conversationId,
  wamid,
  currentEmoji,
}: {
  conversationId: number;
  wamid: string;
  currentEmoji?: string;
}) {
  const react = useWhatsappReact(conversationId);
  const [open, setOpen] = useState(false);

  const choose = (emoji: string) => {
    setOpen(false);
    react.mutate(
      { wamid, emoji: emoji === currentEmoji ? '' : emoji },
      { onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not react') },
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="React to this message"
          className="rounded-full p-1 text-fg-subtle opacity-0 transition hover:bg-elevated hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <SmilePlus className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="flex w-auto gap-0.5 p-1" sideOffset={4}>
        {REACTION_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => choose(e)}
            disabled={react.isPending}
            className={cn(
              'rounded-md px-1.5 py-1 text-18 leading-none transition hover:bg-elevated disabled:opacity-50',
              e === currentEmoji && 'bg-elevated ring-1 ring-brand-blue',
            )}
          >
            {e}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Resend a failed outbound text message. */
function RetryButton({ conversationId, messageId }: { conversationId: number; messageId: number }) {
  const retry = useRetryMessage(conversationId);
  return (
    <button
      type="button"
      onClick={() =>
        retry.mutate(messageId, {
          onError: (e) => toast.error(e instanceof Error ? e.message : 'Retry failed'),
        })
      }
      disabled={retry.isPending}
      className="ml-1 inline-flex items-center gap-0.5 font-medium text-danger underline hover:no-underline disabled:opacity-50"
    >
      <RefreshCw className={cn('size-3', retry.isPending && 'animate-spin')} aria-hidden /> Retry
    </button>
  );
}

function DeliveryTicks({ status }: { status: string | null }) {
  if (status === 'failed') {
    return (
      <span className="flex items-center gap-0.5 text-danger" title="Failed to send">
        <CircleAlert className="size-3" aria-hidden /> Failed
      </span>
    );
  }
  if (status === 'read') {
    return <CheckCheck className="size-3.5 text-accent-cyan" aria-label="Read" />;
  }
  if (status === 'delivered') {
    return <CheckCheck className="size-3.5" aria-label="Delivered" />;
  }
  return <Check className="size-3.5" aria-label="Sent" />;
}

/**
 * Renders an inbound media attachment. The bytes are fetched through the
 * authenticated api client (Meta media URLs are short-lived + bearer-auth'd,
 * and the API is a different origin in prod, so a bare <img src> won't work)
 * and shown via an object URL that's revoked on unmount.
 */
/** Friendly label for a document/file bubble: the caption if any, else a
 *  human label derived from the mime type. */
function mediaLabel(message: WhatsappMessage, mime: string): string {
  const caption = message.body?.trim();
  if (caption) return caption;
  if (mime === 'application/pdf') return 'PDF document';
  if (mime.startsWith('image/')) return 'Photo';
  if (mime.startsWith('video/')) return 'Video';
  return 'Document';
}

function WhatsAppMedia({ message }: { message: WhatsappMessage }) {
  const [src, setSrc] = useState<string | null>(null);
  const [mime, setMime] = useState('');
  const [size, setSize] = useState(0);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    const url = message.media_url;
    if (!url) return;
    let objectUrl: string | null = null;
    let cancelled = false;

    apiFetch('GET', url)
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
        setMime(blob.type);
        setSize(blob.size);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [message.media_url]);

  if (failed) {
    return (
      <span className="flex items-center gap-1 text-12 italic opacity-80">
        <CircleAlert className="size-3.5 shrink-0" aria-hidden />
        Attachment unavailable (it may have expired on WhatsApp).
      </span>
    );
  }

  if (!src) {
    return (
      <span className="flex items-center gap-2 py-3 text-12 opacity-80">
        <Spinner className="size-4" /> Loading {message.type}…
      </span>
    );
  }
  const url = src;

  // Audio/voice and video play inline. Images and documents open the shared
  // preview dialog (the same one Cash Movements uses) — reuse, don't reinvent.
  if (message.type === 'audio' || message.type === 'voice' || mime.startsWith('audio/')) {
    return <audio src={url} controls className="max-w-full" />;
  }
  if (message.type === 'video' || mime.startsWith('video/')) {
    return <video src={url} controls className="max-h-72 max-w-full rounded-md" />;
  }

  const gallery = (
    <AttachmentGalleryDialog
      open={preview}
      onClose={() => setPreview(false)}
      attachments={[{ id: message.id, file_name: mediaLabel(message, mime), file_size: size, mime_type: mime }]}
      fetchSignedUrl={() => Promise.resolve({ url })}
      queryKeyScope={`whatsapp-${message.id}`}
    />
  );

  if (message.type === 'image' || message.type === 'sticker' || mime.startsWith('image/')) {
    return (
      <>
        <button type="button" onClick={() => setPreview(true)} aria-label="Open photo" className="block">
          <img src={url} alt={message.body ?? 'Photo'} className="max-h-72 max-w-full cursor-zoom-in rounded-md" />
        </button>
        {gallery}
      </>
    );
  }

  // Document / any other file → a card showing the file, click to preview.
  return (
    <>
      <button
        type="button"
        onClick={() => setPreview(true)}
        className="flex max-w-full items-center gap-2.5 rounded-lg bg-black/5 px-3 py-2 text-left ring-1 ring-inset ring-current/10 transition-colors hover:bg-black/10"
      >
        <FileText className="size-6 shrink-0 opacity-80" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-13 font-medium">{mediaLabel(message, mime)}</span>
          <span className="block text-11 underline opacity-80">Open</span>
        </span>
      </button>
      {gallery}
    </>
  );
}

/**
 * One-time prompt to enable desktop alerts (browser notification + sound) for
 * new customer messages. Renders only while the choice is still pending —
 * once granted or denied (or unsupported), it disappears.
 */
function NotificationOptIn() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    notificationsSupported() ? Notification.permission : 'unsupported',
  );

  if (permission !== 'default') return null;

  return (
    <button
      type="button"
      onClick={() => void Notification.requestPermission().then(setPermission)}
      title="Get a desktop alert and sound when a customer messages"
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-11 font-medium text-brand-blue ring-1 ring-inset ring-brand-blue/20 transition-colors hover:bg-surface"
    >
      <Bell className="size-3.5" aria-hidden /> Enable alerts
    </button>
  );
}

function ReplyComposer({
  conversation,
  replyTo,
  onClearReply,
}: {
  conversation: WhatsappConversation;
  replyTo: WhatsappMessage | null;
  onClearReply: () => void;
}) {
  const [draft, setDraft] = useState('');
  const reply = useWhatsappReply(conversation.id);
  const replyMedia = useWhatsappReplyMedia(conversation.id);
  const voice = useVoiceRecorder();
  const [attachment, setAttachment] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // Ping the customer-facing "typing…" indicator while composing — throttled to
  // once per 10s (the indicator lasts ~25s, so this keeps it alive without
  // hammering the API).
  const typing = useWhatsappTyping(conversation.id);
  const lastTypingRef = useRef(0);
  const onDraftChange = (value: string) => {
    setDraft(value.slice(0, MAX_MESSAGE_LENGTH));
    const now = Date.now();
    if (value.trim() && now - lastTypingRef.current > 10_000) {
      lastTypingRef.current = now;
      typing.mutate();
    }
  };

  if (conversation.opted_out) {
    return (
      <div className="flex shrink-0 items-center gap-2 border-t border-hairline bg-surface px-4 py-3 text-12p5 text-danger">
        <Ban className="size-3.5 shrink-0" aria-hidden />
        This customer opted out (texted STOP). You can't message them unless they opt back in.
      </div>
    );
  }

  if (!conversation.window_open) {
    return (
      <div className="flex shrink-0 items-center gap-2 border-t border-hairline bg-surface px-4 py-3 text-12p5 text-fg-muted">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        Reply window closed. It reopens when the customer messages again.
      </div>
    );
  }

  // A recorded voice note awaiting review → send or discard.
  if (voice.state === 'recorded' && voice.blob) {
    return (
      <VoiceReview
        blob={voice.blob}
        sending={replyMedia.isPending}
        onDiscard={voice.reset}
        onSend={() =>
          replyMedia.mutate(
            { file: voice.blob!, filename: 'voice-note.ogg' },
            {
              onSuccess: voice.reset,
              onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not send the voice note'),
            },
          )
        }
      />
    );
  }

  // An attached file (photo / video / document) awaiting send.
  if (attachment) {
    const discard = () => {
      setAttachment(null);
      setCaption('');
    };
    return (
      <div className="flex shrink-0 items-center gap-2 border-t border-hairline px-3 py-2.5">
        <Button type="button" variant="ghost" size="icon" onClick={discard} disabled={replyMedia.isPending} aria-label="Discard attachment">
          <Trash2 className="size-4" aria-hidden />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-13 font-medium text-fg">
            <Paperclip className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
            {attachment.name}
          </div>
          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Add a caption…"
            aria-label="Attachment caption"
            className="mt-1 w-full bg-transparent text-12 text-fg placeholder:text-fg-subtle focus:outline-none"
          />
        </div>
        <Button
          type="button"
          size="sm"
          disabled={replyMedia.isPending}
          aria-label="Send attachment"
          onClick={() =>
            replyMedia.mutate(
              { file: attachment, filename: attachment.name, caption: caption.trim() || undefined },
              {
                onSuccess: discard,
                onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not send the attachment'),
              },
            )
          }
        >
          {replyMedia.isPending ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : <SendHorizonal className="size-3.5" aria-hidden />}
          Send
        </Button>
      </div>
    );
  }

  // Recording in progress.
  if (voice.state === 'recording') {
    return (
      <div className="flex shrink-0 items-center gap-3 border-t border-hairline px-3 py-2.5">
        <span className="flex items-center gap-2 text-13 font-medium text-danger">
          <span className="size-2 animate-pulse rounded-full bg-danger" aria-hidden />
          Recording {formatDuration(voice.seconds)}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={voice.cancel} aria-label="Cancel recording">
            <Trash2 className="size-3.5" aria-hidden /> Cancel
          </Button>
          <Button type="button" variant="danger" size="sm" onClick={voice.stop} aria-label="Stop recording">
            <Square className="size-3.5" aria-hidden /> Stop
          </Button>
        </span>
      </div>
    );
  }

  const send = () => {
    const message = draft.trim();
    if (!message || reply.isPending) return;
    reply.mutate(
      { message, replyToWamid: replyTo?.wamid ?? undefined },
      {
        onSuccess: () => {
          setDraft('');
          onClearReply();
        },
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Reply failed'),
      },
    );
  };

  return (
    <div className="shrink-0 border-t border-hairline">
      {replyTo && (
        <div className="flex items-start gap-2 border-b border-hairline bg-surface px-3 py-2">
          <Reply className="mt-0.5 size-3.5 shrink-0 text-brand-blue" aria-hidden />
          <div className="min-w-0 flex-1">
            <span className="block text-12 font-medium text-fg">
              Replying to {replyTo.direction === 'outbound' ? 'yourself' : 'customer'}
            </span>
            <span className="block truncate text-12 text-fg-muted">{quotedSnippet(replyTo)}</span>
          </div>
          <button
            type="button"
            onClick={onClearReply}
            aria-label="Cancel reply"
            className="rounded-full p-1 text-fg-subtle transition hover:bg-elevated hover:text-fg"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}
      <form
        className="flex items-end gap-2 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
      <textarea
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        rows={1}
        aria-label="Reply message"
        placeholder="Type a reply… (Enter to send, Shift+Enter for a new line)"
        className="max-h-32 min-h-9 flex-1 resize-none rounded-lg border border-hairline bg-surface px-3 py-2 text-13 text-fg placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-brand-blue/40"
      />
      <CannedReplies onInsert={(body) => setDraft((d) => (d.trim() ? `${d} ${body}` : body))} />
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setAttachment(f);
          e.target.value = '';
        }}
      />
      <Button type="button" variant="ghost" size="icon" onClick={() => fileRef.current?.click()} aria-label="Attach a file">
        <Paperclip className="size-4" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() =>
          void voice
            .start()
            .catch(() => toast.error('Could not access the microphone. Check the browser permission.'))
        }
        aria-label="Record voice note"
      >
        <Mic className="size-4" aria-hidden />
      </Button>
      <Button type="submit" size="sm" disabled={!draft.trim() || reply.isPending} aria-label="Send reply">
        {reply.isPending ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : <SendHorizonal className="size-3.5" aria-hidden />}
        Send
      </Button>
      </form>
    </div>
  );
}

function VoiceReview({
  blob,
  sending,
  onSend,
  onDiscard,
}: {
  blob: Blob;
  sending: boolean;
  onSend: () => void;
  onDiscard: () => void;
}) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-hairline px-3 py-2.5">
      <Button type="button" variant="ghost" size="icon" onClick={onDiscard} disabled={sending} aria-label="Discard voice note">
        <Trash2 className="size-4" aria-hidden />
      </Button>
      <audio src={url} controls className="h-9 min-w-0 flex-1" />
      <Button type="button" size="sm" onClick={onSend} disabled={sending} aria-label="Send voice note">
        {sending ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : <SendHorizonal className="size-3.5" aria-hidden />}
        Send
      </Button>
    </div>
  );
}

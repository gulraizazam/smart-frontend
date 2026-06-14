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
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, CheckCheck, CircleAlert, Download, Lock, MessageCircle, Mic, RefreshCw, SendHorizonal, Square, Trash2 } from 'lucide-react';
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
  useMarkConversationRead,
  useWhatsappConversations,
  useWhatsappReply,
  useWhatsappReplyMedia,
  useWhatsappThread,
  windowRemainingLabel,
  type WhatsappConversation,
  type WhatsappMessage,
} from '@/lib/whatsapp-api';
import { formatDuration, useVoiceRecorder } from '@/lib/whatsapp-voice';

const MAX_MESSAGE_LENGTH = 4096;

export function WhatsAppInbox() {
  const { has } = usePermissions();
  const canReply = has('whatsapp.inbox.reply');

  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const list = useWhatsappConversations(filter);
  const markRead = useMarkConversationRead();

  const conversations = list.data?.data ?? [];
  const selected = conversations.find((c) => c.id === selectedId) ?? null;

  const openConversation = (c: WhatsappConversation) => {
    setSelectedId(c.id);
    if (c.unread_count > 0) markRead.mutate(c.id);
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-[1500px] flex-col space-y-3 overflow-hidden px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="WhatsApp"
        total={list.data?.meta.total}
        subtitle="Customer conversations — replies allowed within 24h of their last message"
      />

      <Card className="flex min-h-0 flex-1 rounded-none">
        {/* Left rail — conversation list */}
        <div className="flex w-full max-w-[340px] shrink-0 flex-col border-r border-hairline">
          <div className="flex shrink-0 items-center gap-1.5 border-b border-hairline px-3 py-2.5">
            {(['all', 'unread'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn(
                  'rounded-full px-3 py-1 text-12 font-medium capitalize transition-colors',
                  filter === f
                    ? 'bg-brand-blue text-white'
                    : 'bg-surface text-fg-muted hover:text-fg',
                )}
              >
                {f}
              </button>
            ))}
            <NotificationOptIn />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.isPending ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : conversations.length === 0 ? (
              <EmptyState icon={<MessageCircle className="size-5" />}>
                {filter === 'unread' ? 'No unread conversations.' : 'No conversations yet.'}
              </EmptyState>
            ) : (
              <ul>
                {conversations.map((c) => (
                  <ConversationRow
                    key={c.id}
                    conversation={c}
                    active={c.id === selectedId}
                    onOpen={() => openConversation(c)}
                  />
                ))}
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

function ConversationRow({
  conversation: c,
  active,
  onOpen,
}: {
  conversation: WhatsappConversation;
  active: boolean;
  onOpen: () => void;
}) {
  const title = conversationTitle(c);
  const windowLabel = windowRemainingLabel(c.window_expires_at);
  const unread = c.unread_count > 0;

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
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
          <span className="mt-1 block">
            {c.window_open && windowLabel ? (
              <Badge variant="success" dot>Open · {windowLabel}</Badge>
            ) : (
              <Badge variant="neutral">Expired</Badge>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

function ConversationThread({
  conversation,
  canReply,
}: {
  conversation: WhatsappConversation;
  canReply: boolean;
}) {
  const thread = useWhatsappThread(conversation.id);
  const messages = thread.data?.messages ?? [];

  return (
    <>
      {/* Thread header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-hairline px-4 py-2.5">
        <Avatar className="size-8">
          <AvatarFallback>
            {conversationTitle(conversation).replace('+', '').charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="truncate text-13 font-semibold text-fg">{conversationTitle(conversation)}</div>
          <div className="text-11 text-fg-subtle">+{conversation.wa_id}</div>
        </div>
        <div className="ml-auto">
          {conversation.window_open ? (
            <Badge variant="success" dot>
              Reply window open{windowRemainingLabel(conversation.window_expires_at) ? ` · ${windowRemainingLabel(conversation.window_expires_at)}` : ''}
            </Badge>
          ) : (
            <Badge variant="neutral">Reply window closed</Badge>
          )}
        </div>
      </div>

      {/* Messages */}
      <MessageList messages={messages} loading={thread.isPending} />

      {/* Composer */}
      {canReply && (
        <ReplyComposer conversation={conversation} />
      )}
    </>
  );
}

function MessageList({ messages, loading }: { messages: WhatsappMessage[]; loading: boolean }) {
  const bottomRef = useRef<HTMLDivElement>(null);

  // Pin the view to the newest message when the thread loads or grows —
  // imperative DOM sync, the legitimate use of an effect.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  if (loading) {
    return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  }

  let lastDay = '';

  return (
    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-surface px-4 py-3">
      {messages.map((m) => {
        const day = messageDayLabel(m.created_at);
        const showDay = day !== lastDay;
        lastDay = day;
        return (
          <div key={m.id}>
            {showDay && (
              <div className="my-2 flex justify-center">
                <span className="rounded-full bg-elevated px-2.5 py-0.5 text-11 font-medium text-fg-subtle shadow-sm">
                  {day}
                </span>
              </div>
            )}
            <MessageBubble message={m} />
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}

function MessageBubble({ message: m }: { message: WhatsappMessage }) {
  const outbound = m.direction === 'outbound';
  return (
    <div className={cn('flex', outbound ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[75%] rounded-lg px-3 py-1.5 shadow-sm',
          outbound ? 'bg-brand-blue text-white' : 'bg-elevated text-fg',
        )}
      >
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
        </span>
      </div>
    </div>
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
function WhatsAppMedia({ message }: { message: WhatsappMessage }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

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

  if (message.type === 'image' || message.type === 'sticker') {
    return <img src={src} alt={message.body ?? 'Photo'} className="max-h-72 max-w-full rounded-md" />;
  }
  if (message.type === 'video') {
    return <video src={src} controls className="max-h-72 max-w-full rounded-md" />;
  }
  if (message.type === 'audio' || message.type === 'voice') {
    return <audio src={src} controls className="max-w-full" />;
  }
  return (
    <a href={src} download className="flex items-center gap-1.5 text-13 underline">
      <Download className="size-3.5 shrink-0" aria-hidden /> Download {message.type}
    </a>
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
      className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-11 font-medium text-brand-blue transition-colors hover:bg-surface"
    >
      <Bell className="size-3.5" aria-hidden /> Enable alerts
    </button>
  );
}

function ReplyComposer({ conversation }: { conversation: WhatsappConversation }) {
  const [draft, setDraft] = useState('');
  const reply = useWhatsappReply(conversation.id);
  const replyMedia = useWhatsappReplyMedia(conversation.id);
  const voice = useVoiceRecorder();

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
          replyMedia.mutate(voice.blob!, {
            onSuccess: voice.reset,
            onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not send the voice note'),
          })
        }
      />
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
    reply.mutate(message, {
      onSuccess: () => setDraft(''),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'Reply failed'),
    });
  };

  return (
    <form
      className="flex shrink-0 items-end gap-2 border-t border-hairline px-3 py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value.slice(0, MAX_MESSAGE_LENGTH))}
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

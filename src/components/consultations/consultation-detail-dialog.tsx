import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  Activity as ActivityIcon,
  IdCard,
  Info,
  Loader2,
  MessageSquare,
  Send,
  UserRound,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  consultationsApi,
  type ConsultationActivityRow,
  type PatientRef,
} from '@/lib/consultations-api';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { DescriptionWithTag } from '@/components/ui/activity-tag-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
/* Button stays — still used inside the Comments panel's Send action. */

/**
 * Read-only consultation detail view. Pulls fresh from
 * GET /api/consultancy/{id} on open so the latest status/schedule show
 * even if the triggering row or calendar card is stale.
 *
 * The body renders a two-column label/value grid matching the legacy
 * summary block:
 *
 *   Patient Name        {name}            Patient Phone      {phone}
 *   Patient ID          C-{patient_id}    Gender             {gender}
 *   Appointment Time    {scheduled_at}    Doctor             {doctor}
 *   City                {city}            Centre             {location}
 *   Appointment Status  {status}          Treatment          {service}
 *
 * Action bar at the bottom dispatches to the same dialogs the list page
 * already uses (Edit / Schedule / Status / SMS logs) via caller-provided
 * callback props.
 */

type BadgeTone = React.ComponentProps<typeof Badge>['variant'];

/** Map a status slug or name to a semantic badge tone. */
function statusTone(name: string | undefined | null): BadgeTone {
  if (!name) return 'neutral';
  const n = name.toLowerCase();
  if (n.includes('cancel')) return 'danger';
  if (n.includes('no-show') || n.includes('no show') || n.includes('reschedule')) return 'warning';
  if (n.includes('convert') || n.includes('complete')) return 'success';
  if (n.includes('arriv')) return 'accent';
  if (n.includes('confirm') || n.includes('book')) return 'brand';
  return 'brand';
}

/**
 * Backend returns gender as '0'/'1'/'2' (or 0/1/2). Convention:
 *   1 → Male, 0 → Female, 2 → Other.
 * Anything else renders as an em-dash so the grid stays tidy.
 */
function formatGender(g: PatientRef['gender'] | null | undefined): string {
  if (g === null || g === undefined || g === '') return '—';
  const s = String(g);
  if (s === '1') return 'Male';
  if (s === '0') return 'Female';
  if (s === '2') return 'Other';
  return '—';
}

interface Props {
  id: number | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationDetailDialog({ id, onOpenChange }: Props) {
  const query = useQuery({
    queryKey: ['consultations', 'detail', id],
    queryFn: () => consultationsApi.show(id!),
    enabled: id !== null,
  });

  const d = query.data;
  const patientRefId = d?.patient_id ?? d?.patient?.id;
  const patientIdLabel = patientRefId ? `C-${patientRefId}` : '—';
  const gender = formatGender(d?.patient?.gender ?? d?.gender);

  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Info}
          title={d?.patient?.name ?? d?.name ?? (id ? `Consultation #${id}` : 'Consultation')}
          description={d?.consultancy_type_label || 'Consultation details'}
        />

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {query.isLoading && (
            <div className="flex items-center gap-2 text-[13px] text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </div>
          )}
          {query.error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20">
              {(query.error as Error).message}
            </div>
          )}

          {d && (
            <div className="divide-y divide-hairline/60 rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
              <InfoRow>
                <Cell label="Patient Name" value={d.patient?.name ?? d.name ?? '—'} />
                <Cell label="Patient Phone" value={d.phone ?? d.patient?.phone ?? '—'} numeric />
              </InfoRow>
              <InfoRow>
                <Cell
                  label="Patient ID"
                  value={
                    patientRefId ? (
                      <Link
                        to={`/patients/${patientRefId}`}
                        className="inline-flex items-center gap-1 text-accent-cyan-hover hover:underline"
                      >
                        <IdCard className="size-3.5" /> {patientIdLabel}
                      </Link>
                    ) : (
                      patientIdLabel
                    )
                  }
                />
                <Cell label="Gender" value={gender} />
              </InfoRow>
              <InfoRow>
                <Cell label="Appointment Time" value={d.scheduled_at ?? 'Not scheduled'} />
                <Cell label="Doctor" value={d.doctor?.name ?? '—'} />
              </InfoRow>
              <InfoRow>
                <Cell label="City" value={d.location?.city ?? '—'} />
                <Cell label="Centre" value={d.location?.name ?? '—'} />
              </InfoRow>
              <InfoRow>
                <Cell
                  label="Appointment Status"
                  value={
                    d.appointment_status?.name ? (
                      <Badge variant={statusTone(d.appointment_status.name)} dot>
                        {d.appointment_status.name}
                      </Badge>
                    ) : (
                      '—'
                    )
                  }
                />
                <Cell label="Treatment" value={d.service?.name ?? '—'} />
              </InfoRow>
            </div>
          )}

          {d && <ActivityPanel consultancyId={d.id} />}

          {d && <CommentsPanel appointmentId={d.id} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Grid primitives ───────── */

function InfoRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 divide-y divide-hairline/60 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
      {children}
    </div>
  );
}

function Cell({
  label,
  value,
  numeric,
}: {
  label: string;
  value: React.ReactNode;
  numeric?: boolean;
}) {
  return (
    <div className="grid grid-cols-[140px_1fr] items-center gap-3 px-3 py-2 text-[13px]">
      <div className="text-[11.5px] font-medium uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className={numeric ? 'min-w-0 text-fg nums-tabular' : 'min-w-0 text-fg'}>{value}</div>
    </div>
  );
}

/* ───────── Comments panel ─────────
 *
 * Chat-style comment thread under the info grid.
 *
 * Endpoints:
 *   GET  /api/appointments/{id}/comments
 *     → comment list. The backend returns the Laravel envelope; the
 *       `data` payload is either a bare array or `{ comments: [...] }`,
 *       so we normalise both shapes.
 *   POST /api/appointments/comments
 *     Body: { appointment_id, comment }
 *     → the newly-created comment (or the full refreshed thread).
 *
 * After a successful post we refetch the thread from the GET endpoint
 * so the rendered list is always authoritative (avoids diverging from
 * the server if it applied any server-side transforms).
 */

/**
 * Author info arrives under different names depending on which endpoint
 * and which relation Laravel serialised (`user`, `created_by_user`,
 * `author`). `created_by` can be either an id or the full user object.
 * Typed loosely and resolved by `resolveAuthor` below.
 */
type CommentAuthorRef = { id?: number; name?: string } | number | null | undefined;

type AppointmentComment = {
  id: number;
  comment: string;
  created_at: string;
  updated_at?: string;
  created_by?: CommentAuthorRef;
  created_by_user?: CommentAuthorRef;
  user?: CommentAuthorRef;
  author?: CommentAuthorRef;
  user_name?: string;
  username?: string;
};

/** Best-effort extraction of a comment author's display name. */
function resolveAuthor(c: AppointmentComment): string {
  const candidates: CommentAuthorRef[] = [c.user, c.created_by_user, c.author, c.created_by];
  for (const ref of candidates) {
    if (ref && typeof ref === 'object' && typeof ref.name === 'string' && ref.name.trim()) {
      return ref.name;
    }
  }
  if (typeof c.user_name === 'string' && c.user_name.trim()) return c.user_name;
  if (typeof c.username === 'string' && c.username.trim()) return c.username;
  return 'Unknown';
}

/** Normalise either `CommentList[]` or `{ comments: CommentList[] }`. */
function normaliseComments(raw: unknown): AppointmentComment[] {
  if (Array.isArray(raw)) return raw as AppointmentComment[];
  if (raw && typeof raw === 'object') {
    const o = raw as { comments?: unknown; data?: unknown };
    if (Array.isArray(o.comments)) return o.comments as AppointmentComment[];
    if (Array.isArray(o.data)) return o.data as AppointmentComment[];
  }
  return [];
}

function CommentsPanel({ appointmentId }: { appointmentId: number }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const list = useQuery({
    queryKey: ['appointment', 'comments', appointmentId],
    queryFn: async () => {
      const resp = await api.get<unknown>(
        `/api/appointments/${appointmentId}/comments`,
      );
      return normaliseComments(resp);
    },
    enabled: !!appointmentId,
    staleTime: 10_000,
  });

  const comments: AppointmentComment[] = useMemo(() => {
    const raw = list.data ?? [];
    // For a chat view, show oldest first so the newest sits next to the
    // input at the bottom. Sort ascending by created_at; id as tiebreak.
    return raw
      .slice()
      .sort((a, b) => {
        const ta = new Date(a.created_at).getTime();
        const tb = new Date(b.created_at).getTime();
        if (ta !== tb) return ta - tb;
        return a.id - b.id;
      });
  }, [list.data]);

  // Scroll to latest whenever the thread updates.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [comments.length]);

  const post = useMutation({
    mutationFn: (body: string) =>
      api.post<unknown>('/api/appointments/comments', {
        appointment_id: appointmentId,
        comment: body,
      }),
    onSuccess: () => {
      setDraft('');
      qc.invalidateQueries({ queryKey: ['appointment', 'comments', appointmentId] });
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      toast.error(msg || 'Could not save comment.');
    },
  });

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed || post.isPending) return;
    post.mutate(trimmed);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <section className="mt-4 rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
      <header className="flex items-center gap-2 border-b border-hairline bg-surface/60 px-3 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <MessageSquare className="size-3.5" />
        Comments
        {comments.length > 0 && (
          <span className="ml-auto rounded-full bg-elevated px-2 py-0.5 text-[10.5px] font-medium text-fg-muted ring-1 ring-inset ring-hairline">
            {comments.length}
          </span>
        )}
      </header>

      <div
        ref={scrollRef}
        className="max-h-[220px] overflow-y-auto overscroll-contain bg-surface/30 px-3 py-3 space-y-2"
      >
        {list.isLoading && (
          <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
            <Loader2 className="size-3.5 animate-spin" /> Loading comments…
          </div>
        )}
        {!list.isLoading && comments.length === 0 && (
          <div className="py-4 text-center text-[12.5px] text-fg-subtle">
            No comments yet — start the conversation below.
          </div>
        )}
        {comments.map((c) => (
          <CommentBubble key={c.id} comment={c} />
        ))}
      </div>

      <div className="border-t border-hairline bg-elevated p-2">
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            placeholder="Add a comment… (Enter to send, Shift+Enter for a new line)"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            disabled={post.isPending}
            className="min-h-[34px] max-h-28 flex-1 resize-y rounded-lg bg-surface px-3 py-1.5 text-[13px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          <Button
            type="button"
            size="sm"
            onClick={submit}
            disabled={!draft.trim() || post.isPending}
          >
            {post.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Send className="size-3.5" />
            )}
            Send
          </Button>
        </div>
      </div>
    </section>
  );
}

function CommentBubble({ comment }: { comment: AppointmentComment }) {
  const author = resolveAuthor(comment);
  const when = formatCommentTime(comment.created_at);
  return (
    <div className="flex gap-2">
      <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-blue/10 text-brand-blue ring-1 ring-inset ring-brand-blue/20">
        <UserRound className="size-3.5" />
      </div>
      <div className="min-w-0 flex-1 rounded-lg bg-elevated px-3 py-2 ring-1 ring-inset ring-hairline">
        <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
          <span className="font-semibold text-fg">{author}</span>
          {when && <span className="nums-tabular">{when}</span>}
        </div>
        <div className="mt-0.5 whitespace-pre-wrap text-[13px] text-fg">
          {comment.comment}
        </div>
      </div>
    </div>
  );
}

/** Format a timestamp like "Apr 24, 3:45 PM" (same day → no year). */
function formatCommentTime(ts: string | undefined | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

/* ───────── Activity panel ─────────
 *
 * Per-consultation lifecycle timeline. Hits
 *   GET /api/consultancy/{id}/activities
 * which scopes Activity rows by `appointment_id` and renders each one
 * through the same `ActivityLogRenderer` engine the global activity-logs
 * report uses — so descriptions arrive pre-tagged (LEAD / APT / RESC /
 * EDIT / RCVD / DEL …) and the SPA peels off the leading tag into a
 * coloured pill via the shared `DescriptionWithTag` component.
 *
 * Times: the backend pre-formats `time_short` (e.g. `05-07-2026 23:13`)
 * in the configured app timezone — render that verbatim so the panel
 * always agrees with the global report's columns.
 */
function ActivityPanel({ consultancyId }: { consultancyId: number }) {
  const query = useQuery({
    queryKey: ['consultations', 'activities', consultancyId],
    queryFn: () => consultationsApi.activities(consultancyId),
    enabled: !!consultancyId,
    // Refetch on window focus is fine here — the timeline is small and
    // stale state is more annoying than the extra round-trip.
    staleTime: 15 * 1000,
  });

  const rows = query.data?.rows ?? [];

  return (
    <section className="mt-5">
      <header className="mb-2 flex items-center gap-2 text-[12px] font-medium uppercase tracking-wide text-fg-subtle">
        <ActivityIcon className="size-3.5" /> Activity
        {!query.isLoading && rows.length > 0 && (
          <span className="font-normal normal-case text-fg-subtle">· {rows.length}</span>
        )}
      </header>

      {query.isLoading ? (
        <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
          <Loader2 className="size-3.5 animate-spin" /> Loading activity…
        </div>
      ) : query.error ? (
        <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
          {(query.error as Error).message}
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-lg bg-surface/40 px-3 py-3 text-[12.5px] text-fg-muted ring-1 ring-inset ring-hairline">
          No activity recorded for this consultation yet.
        </p>
      ) : (
        <ol className="divide-y divide-hairline/60 rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
          {rows.map((row) => (
            <ActivityRow key={row.id} row={row} />
          ))}
        </ol>
      )}
    </section>
  );
}

function ActivityRow({ row }: { row: ConsultationActivityRow }) {
  return (
    <li className="grid grid-cols-[140px_1fr] items-start gap-3 px-3 py-2.5 text-[12.5px]">
      <div
        className="text-[11.5px] tabular-nums text-fg-subtle"
        title={row.time_formatted ?? undefined}
      >
        {row.time_short ?? row.time_formatted ?? '—'}
      </div>
      <div className="min-w-0 text-fg">
        <DescriptionWithTag text={row.description ?? ''} />
      </div>
    </li>
  );
}

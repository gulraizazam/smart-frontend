import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Play, PhoneIncoming, PhoneOutgoing } from 'lucide-react';

import { api } from '@/lib/api';

interface LeadCallHistoryProps {
  leadId: number | string;
}

interface LeadCallRow {
  id: number;
  direction: 'outbound' | 'inbound';
  status: string;
  outcome: string | null;
  outcome_notes: string | null;
  from_number: string;
  to_number: string;
  duration_seconds: number | null;
  initiated_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  agent: { id: number; name: string } | null;
  has_recording: boolean;
  recording_duration_seconds: number | null;
}

interface RecordingUrlPayload {
  url: string;
  mime_type: string;
  duration_seconds: number;
  expires_in_seconds: number;
}

/**
 * Call History tab body. Lists past calls for the lead with a play
 * button on any row that has a recording. Kept as its own file so
 * leads.tsx (already 1500+ lines) doesn't grow — the drawer renders
 * this as a plain <LeadCallHistory leadId={id} /> block.
 */
export function LeadCallHistory({ leadId }: LeadCallHistoryProps) {
  const {
    data: calls,
    isLoading,
    isError,
    error,
  } = useQuery<LeadCallRow[]>({
    queryKey: ['leads', 'calls', leadId],
    queryFn: () => api.get<LeadCallRow[]>(`/api/leads/${leadId}/calls`),
    staleTime: 30_000, // one drawer session
  });

  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-11 font-semibold uppercase tracking-wider text-fg-subtle">
        Call History
        {calls && calls.length > 0 && (
          <span className="rounded-full bg-surface px-1.5 py-px text-11 font-medium text-fg-muted ring-1 ring-inset ring-hairline">
            {calls.length}
          </span>
        )}
      </h3>

      {isLoading && (
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-hairline px-3 py-4 text-12p5 text-fg-muted">
          <Loader2 className="size-4 animate-spin" />
          Loading calls…
        </div>
      )}

      {isError && (
        <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
          {(error as Error).message || 'Could not load call history.'}
        </div>
      )}

      {!isLoading && !isError && (calls?.length ?? 0) === 0 && (
        <div className="rounded-lg border border-dashed border-hairline px-3 py-4 text-center text-12p5 text-fg-muted">
          No calls yet.
        </div>
      )}

      {calls && calls.length > 0 && (
        <ul className="space-y-2.5">
          {calls.map((c) => (
            <CallRow key={c.id} leadId={leadId} call={c} />
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

interface CallRowProps {
  leadId: number | string;
  call: LeadCallRow;
}

function CallRow({ leadId, call }: CallRowProps) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const arrow = call.direction === 'outbound' ? PhoneOutgoing : PhoneIncoming;
  const ArrowIcon = arrow;

  async function play(): Promise<void> {
    setLoadingUrl(true);
    setAudioError(null);
    try {
      const payload = await api.get<RecordingUrlPayload>(
        `/api/leads/${leadId}/calls/${call.id}/recording-url`,
      );
      setAudioUrl(payload.url);
    } catch (e) {
      setAudioError((e as Error).message || 'Could not load recording.');
    } finally {
      setLoadingUrl(false);
    }
  }

  return (
    <li className="rounded-lg bg-surface p-3 ring-1 ring-inset ring-hairline">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-12 font-medium text-fg">
          <ArrowIcon className="size-3.5 text-fg-muted" />
          <span>{call.direction === 'outbound' ? call.to_number : call.from_number}</span>
        </div>
        <div className="text-11 text-fg-subtle whitespace-nowrap">
          {formatWhen(call.initiated_at)}
        </div>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-fg-muted">
        <span>{humanStatus(call.status, call.duration_seconds)}</span>
        {call.outcome && <span>· {humanOutcome(call.outcome)}</span>}
        {call.agent && <span>· by {call.agent.name}</span>}
      </div>

      {call.outcome_notes && (
        <div className="mt-1.5 rounded bg-surface-2 px-2 py-1.5 text-12 text-fg-muted">
          {call.outcome_notes}
        </div>
      )}

      {call.has_recording && !audioUrl && (
        <button
          type="button"
          onClick={play}
          disabled={loadingUrl}
          className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-12 text-fg-muted ring-1 ring-inset ring-hairline hover:text-fg disabled:opacity-60"
        >
          {loadingUrl ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
          Play recording{call.recording_duration_seconds ? ` (${formatDuration(call.recording_duration_seconds)})` : ''}
        </button>
      )}

      {audioUrl && (
        <audio controls autoPlay src={audioUrl} className="mt-2 w-full" preload="none" />
      )}

      {audioError && (
        <div role="alert" className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
          {audioError}
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------

function humanStatus(status: string, seconds: number | null): string {
  switch (status) {
    case 'completed': return seconds ? `Completed · ${formatDuration(seconds)}` : 'Completed';
    case 'in_progress': return 'In progress';
    case 'ringing': return 'Ringing';
    case 'initiated': return 'Initiated';
    case 'failed': return 'Failed';
    case 'busy': return 'Busy';
    case 'no_answer': return 'No answer';
    case 'canceled': return 'Canceled';
    default: return status;
  }
}

function humanOutcome(o: string): string {
  return o.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatWhen(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

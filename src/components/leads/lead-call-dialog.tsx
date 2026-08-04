import { useEffect, useState } from 'react';
import { Loader2, Mic, MicOff, Phone, PhoneOff } from 'lucide-react';

import { api } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useCallSession, type CallState } from '@/lib/telnyx-call';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';

interface LeadCallDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  leadId: number | string;
  leadName: string;
  leadPhone: string;
  /** Called on close so the drawer can invalidate its call-history query. */
  onCallCompleted?: () => void;
}

const OUTCOME_OPTIONS = [
  { value: '', label: 'Select outcome…' },
  { value: 'interested', label: 'Interested' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'callback', label: 'Wants a callback' },
  { value: 'wrong_number', label: 'Wrong number' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'other', label: 'Other' },
] as const;

type OutcomeValue = (typeof OUTCOME_OPTIONS)[number]['value'];

/**
 * In-call dialog. Renders while the SPA is placing / on / cleaning up a
 * WebRTC call to a lead. Never mount this without also passing
 * `open=true` — the useCallSession hook eagerly asks for a mic permission
 * as soon as it dials.
 *
 * Post-call: the user picks an outcome (interested / callback / …) and
 * optionally leaves notes; both go to POST /api/leads/{id}/calls/{call}/outcome
 * and land on the LeadCall row that was created at initiate time.
 */
export function LeadCallDialog({
  open,
  onOpenChange,
  leadId,
  leadName,
  leadPhone,
  onCallCompleted,
}: LeadCallDialogProps) {
  const session = useCallSession(leadId);
  const [outcome, setOutcome] = useState<OutcomeValue>('');
  const [notes, setNotes] = useState('');
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);

  // Kick off the call the moment the dialog opens. The hook's own guards
  // make this idempotent — repeated startCall while a call is active is a
  // no-op.
  useEffect(() => {
    if (open && session.state === 'idle' && leadPhone) {
      void session.startCall(leadPhone);
    }
    // startCall is stable per hook mount; safe to omit from deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, leadPhone]);

  // When the user closes the dialog, hang up if still active. Post-call
  // (`ended`/`failed`) closing is fine as-is.
  const handleOpenChange = (next: boolean): void => {
    if (!next) {
      if (session.state === 'connected' || session.state === 'ringing' || session.state === 'dialing') {
        session.hangup();
      }
      onCallCompleted?.();
      session.reset();
    }
    onOpenChange(next);
  };

  const canPickOutcome =
    (session.state === 'ended' || session.state === 'failed') && session.leadCallId !== null;

  async function saveOutcome(): Promise<void> {
    if (!session.leadCallId || outcome === '') return;
    setSavingOutcome(true);
    setOutcomeError(null);
    try {
      await api.post(`/api/leads/${leadId}/calls/${session.leadCallId}/outcome`, {
        outcome,
        outcome_notes: notes || null,
      });
      toast.success('Call outcome saved.');
      onCallCompleted?.();
      handleOpenChange(false);
    } catch (e) {
      setOutcomeError((e as Error).message || 'Failed to save outcome.');
    } finally {
      setSavingOutcome(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={session.state === 'connected' ? PhoneOff : Phone}
          tone={session.state === 'failed' ? 'danger' : 'brand'}
          title={callTitle(session.state, leadName)}
          description={callDescription(session, leadPhone)}
        />

        {/* Body: live status + controls, or post-call outcome form. */}
        <div className="px-5 pb-4">
          {(session.state === 'requesting_token' || session.state === 'registering') && (
            <div className="mt-3 flex items-center gap-2 text-13 text-fg-muted">
              <Loader2 className="size-4 animate-spin" />
              <span>Connecting to voice service…</span>
            </div>
          )}

          {(session.state === 'dialing' || session.state === 'ringing') && (
            <div className="mt-3 text-13 text-fg-muted">
              {session.state === 'dialing' ? 'Dialing…' : 'Ringing…'}
            </div>
          )}

          {session.state === 'connected' && (
            <div className="mt-3 flex items-center justify-between">
              <div className="text-24 font-medium tabular-nums text-fg">
                {formatDuration(session.durationSec)}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={session.toggleMute}
                  aria-label={session.isMuted ? 'Unmute' : 'Mute'}
                >
                  {session.isMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                  {session.isMuted ? 'Unmute' : 'Mute'}
                </Button>
                <Button variant="danger" size="sm" onClick={session.hangup}>
                  <PhoneOff className="size-4" />
                  Hang up
                </Button>
              </div>
            </div>
          )}

          {session.state === 'failed' && session.error && (
            <div role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
              {session.error}
            </div>
          )}

          {/* Post-call outcome form. Only rendered once the call is
              actually done — before that the agent should be talking, not
              filling in forms. */}
          {canPickOutcome && (
            <div className="mt-4 space-y-3 border-t border-hairline pt-4">
              <label className="block text-12 font-medium text-fg">Call outcome</label>
              <Select
                value={outcome}
                onChange={(e) => setOutcome(e.currentTarget.value as OutcomeValue)}
              >
                {OUTCOME_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </Select>
              <label className="block text-12 font-medium text-fg">Notes (optional)</label>
              <textarea
                className="w-full rounded-lg border border-hairline bg-transparent px-3 py-2 text-13 text-fg focus:border-brand focus:outline-none"
                rows={3}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.currentTarget.value)}
                placeholder="What did they say?"
              />
              {outcomeError && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
                  {outcomeError}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleOpenChange(false)}
            disabled={session.state === 'connected'}
          >
            Close
          </Button>
          {canPickOutcome && (
            <Button
              variant="primary"
              size="sm"
              onClick={saveOutcome}
              disabled={savingOutcome || outcome === ''}
            >
              {savingOutcome && <Loader2 className="size-4 animate-spin" />}
              Save outcome
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Copy helpers
// ---------------------------------------------------------------------------

function callTitle(state: CallState, leadName: string): string {
  switch (state) {
    case 'requesting_token':
    case 'registering':
      return `Preparing to call ${leadName}`;
    case 'dialing':
      return `Calling ${leadName}`;
    case 'ringing':
      return `Ringing ${leadName}`;
    case 'connected':
      return `On call with ${leadName}`;
    case 'ended':
      return 'Call ended';
    case 'failed':
      return 'Call failed';
    default:
      return `Call ${leadName}`;
  }
}

function callDescription(
  session: ReturnType<typeof useCallSession>,
  phone: string,
): string {
  if (session.state === 'connected') {
    return 'This call is being recorded for quality and training purposes.';
  }
  if (session.state === 'ended' || session.state === 'failed') {
    return 'The recording will appear in Call History within a minute.';
  }
  return `${phone} — this call will be recorded.`;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

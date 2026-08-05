/**
 * Telnyx WebRTC wrapper for the leads-screen click-to-call feature.
 *
 * Architecture — bridge-based (rewritten 2026-08-05):
 *
 *   Direct-dial from the browser via Credential Connection routes outbound
 *   PSTN legs through a Telnyx edge that Pakistan carriers reject with
 *   UNALLOCATED_NUMBER / USER_BUSY. The fix is architectural: the BACKEND
 *   originates both legs via the Call Control App (proven to reach PK),
 *   then bridges them once both answer.
 *
 *   Browser role in the new flow:
 *     1. Register once via WebRTC using a login_token minted from the
 *        agent's telephony credential (Credential Connection). Registration
 *        stays put across drawer opens.
 *     2. On Call click, POST /api/leads/{id}/calls/initiate — the backend
 *        does everything: originates the PSTN leg to the customer AND the
 *        SIP leg to *this browser's* SIP URI.
 *     3. The SDK receives an incoming SIP INVITE (the agent leg the backend
 *        just originated). We auto-answer it. The browser is now on the
 *        call, waiting for the customer to answer.
 *     4. When the customer picks up, the backend issues a bridge command
 *        via webhook. Audio starts flowing. UI flips to `connected`.
 *
 *   The browser never calls `client.newCall({destinationNumber})` any more —
 *   it only handles the incoming leg the backend originated.
 *
 * The `useCallSession` hook is a thin React shell over the singleton — it
 * subscribes to SDK events, mirrors them into a state machine the dialog
 * renders, and unsubscribes on unmount. Nothing about the underlying
 * Telnyx client is React-owned — its lifetime is the tab.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TelnyxRTC } from '@telnyx/webrtc';

import { api } from '@/lib/api';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CallState =
  | 'idle'
  | 'registering'
  | 'ready'
  // 'initiating' = /initiate POST in-flight; backend hasn't fired the origination yet.
  | 'initiating'
  // 'ringing' = backend has originated; we're waiting for the incoming leg OR
  //             the leg is on the wire and the far side hasn't picked up yet.
  | 'ringing'
  | 'connected'
  | 'ended'
  | 'failed';

export interface CallSessionApi {
  /** Current state — drives the LeadCallDialog UI. */
  state: CallState;
  /** Seconds since answer, updated once per second while `connected`. */
  durationSec: number;
  /** Last error string, if any (from `telnyx.error` / call hangup with cause). */
  error: string | null;
  /** Server-generated id of the current call's `lead_calls` row (needed to POST outcome). */
  leadCallId: number | null;
  /** `true` if the mic is currently muted. */
  isMuted: boolean;
  /** Begin an outbound call. Idempotent while a call is active. */
  startCall(phoneE164: string): Promise<void>;
  /** Toggle mute. No-op unless `state === 'connected'`. */
  toggleMute(): void;
  /** Hang up the current call. No-op unless a call is in progress. */
  hangup(): void;
  /** Manually reset to idle (dialog uses this when the user closes it post-hangup). */
  reset(): void;
}

interface TokenPayload {
  login_token: string;
  sip_username: string;
  caller_number: string;
  expires_in: number;
}

interface InitiatePayload {
  lead_call_id: number;
}

/** Coerce a lead phone in any local format into E.164 (PK). Kept exported for tests. */
export function normalizeToE164Pk(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') return trimmed;
  if (trimmed.startsWith('+')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits === '') return trimmed;
  if (digits.startsWith('92') && digits.length >= 11 && digits.length <= 13) {
    return '+' + digits;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return '+92' + digits.slice(1);
  }
  if (digits.length === 10 && digits.startsWith('3')) {
    return '+92' + digits;
  }
  return '+' + digits;
}

/**
 * Minimal shape of the Call object the SDK exposes. Includes `answer()` for
 * the incoming-leg auto-accept path and `direction` so we can tell inbound
 * (Telnyx dialing us) from outbound (we dialed something).
 */
interface CallHandle {
  state: string;
  direction?: string;
  hangup(): void;
  answer(): void;
  muteAudio(): void;
  unmuteAudio(): void;
}

interface TelnyxNotification {
  type: string;
  call?: CallHandle & { cause?: string; causeCode?: number };
}

// ---------------------------------------------------------------------------
// Singleton client — lives for the tab, not for a component instance
// ---------------------------------------------------------------------------

let singleton: TelnyxRTC | null = null;
let singletonReady = false;
let registerPromise: Promise<void> | null = null;

export function __resetTelnyxForTests(): void {
  singleton = null;
  singletonReady = false;
  registerPromise = null;
}

async function ensureClient(leadIdForTokenScope: number | string): Promise<TelnyxRTC> {
  if (singleton && singletonReady) {
    return singleton;
  }
  if (registerPromise) {
    await registerPromise;
    if (singleton) return singleton;
    throw new Error('Telnyx client failed to register.');
  }

  registerPromise = (async () => {
    const token = await fetchToken(leadIdForTokenScope);
    // caller_number now flows via the backend .env, not this cache — the
    // backend uses it directly when originating both legs.
    const client = new TelnyxRTC({
      login_token: token.login_token,
    });
    singleton = client;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const onReady = (): void => {
        if (settled) return;
        settled = true;
        singletonReady = true;
        resolve();
      };
      const onError = (err: unknown): void => {
        if (settled) return;
        settled = true;
        const msg = typeof err === 'string'
          ? err
          : (err instanceof Error ? err.message : 'Telnyx login failed');
        reject(new Error(msg));
      };
      client.on('telnyx.ready', onReady);
      client.on('telnyx.error', onError);
      client.connect();
    });
  })();

  try {
    await registerPromise;
  } finally {
    registerPromise = null;
  }
  if (!singleton) throw new Error('Telnyx client failed to initialise.');
  return singleton;
}

async function fetchToken(leadIdForScope: number | string): Promise<TokenPayload> {
  return api.post<TokenPayload>(`/api/leads/${leadIdForScope}/calls/token`);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useCallSession(leadId: number | string): CallSessionApi {
  const [state, setState] = useState<CallState>('idle');
  const [durationSec, setDurationSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [leadCallId, setLeadCallId] = useState<number | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const answeredAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const currentCallRef = useRef<CallHandle | null>(null);
  const notifyHandlerRef = useRef<((n: TelnyxNotification) => void) | null>(null);
  // `expectingIncoming` guards the auto-answer: without it, ANY inbound
  // Verto INVITE (e.g. from a stray test call to the same SIP username)
  // would be answered. Flipped to true when startCall's /initiate resolves,
  // reset to false as soon as we auto-answer or the call ends.
  const expectingIncomingRef = useRef(false);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const detachNotifyHandler = useCallback(() => {
    if (singleton && notifyHandlerRef.current) {
      (singleton as unknown as { off(evt: string, cb: unknown): void })
        .off('telnyx.notification', notifyHandlerRef.current);
    }
    notifyHandlerRef.current = null;
  }, []);

  const handleNotification = useCallback((notif: TelnyxNotification): void => {
    if (notif.type !== 'callUpdate' || !notif.call) return;
    const callState = notif.call.state;
    const direction = notif.call.direction;

    // Auto-answer the agent leg the backend just originated to us. Only
    // if we're expecting it — belt-and-braces so a stray incoming call
    // during idle state doesn't get picked up.
    if (
      direction === 'inbound'
      && (callState === 'ringing' || callState === 'trying' || callState === 'new')
      && expectingIncomingRef.current
    ) {
      currentCallRef.current = notif.call;
      try { notif.call.answer(); } catch { /* SDK may throw if leg already gone */ }
      expectingIncomingRef.current = false;
      return;
    }

    switch (callState) {
      case 'trying':
      case 'requesting':
      case 'new':
      case 'ringing':
      case 'early':
        // We're waiting for the customer's PSTN leg — surface ringing.
        setState('ringing');
        return;
      case 'active':
        setState('connected');
        if (answeredAtRef.current === null) {
          answeredAtRef.current = Date.now();
          setDurationSec(0);
          timerRef.current = setInterval(() => {
            if (answeredAtRef.current !== null) {
              setDurationSec(Math.floor((Date.now() - answeredAtRef.current) / 1000));
            }
          }, 1000);
        }
        return;
      case 'hangup':
      case 'destroy':
      case 'purge': {
        stopTimer();
        currentCallRef.current = null;
        answeredAtRef.current = null;
        expectingIncomingRef.current = false;
        const causeText = typeof notif.call.cause === 'string' ? notif.call.cause : '';
        if (durationSec === 0 && causeText && causeText !== 'NORMAL_CLEARING') {
          setError(`Call ${causeText.replaceAll('_', ' ').toLowerCase()}`);
          setState('failed');
        } else {
          setState('ended');
        }
        return;
      }
      default:
        return;
    }
  }, [durationSec, stopTimer]);

  useEffect(() => {
    return () => {
      if (
        currentCallRef.current
        && (state === 'ringing' || state === 'connected')
      ) {
        try { currentCallRef.current.hangup(); } catch { /* best-effort */ }
      }
      detachNotifyHandler();
      stopTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCall = useCallback(async (phoneE164: string) => {
    // phoneE164 param kept for API compat with the old direct-dial path,
    // but the backend re-normalizes and dials — we don't send the number
    // over the wire, the server pulls it from the lead row itself.
    void phoneE164;
    setError(null);

    // 1. Make sure the SDK is registered — the backend needs a live SIP
    //    endpoint to originate the agent leg to. If we're not registered
    //    yet, the agent leg fails and Telnyx returns "no such endpoint".
    setState('registering');
    try {
      await ensureClient(leadId);
    } catch (e) {
      setError((e as Error).message || 'Failed to connect to voice service.');
      setState('failed');
      return;
    }

    const client = singleton;
    if (!client) {
      setError('Voice service not ready.');
      setState('failed');
      return;
    }

    // Attach the notification handler once — closure captures whatever the
    // latest handleNotification is (React re-creates it every render, but
    // we only bind the first one; state updates still flow via setState).
    if (!notifyHandlerRef.current) {
      notifyHandlerRef.current = handleNotification;
      client.on('telnyx.notification', notifyHandlerRef.current);
    }

    // 2. Set the auto-answer guard BEFORE POSTing /initiate — the backend
    //    origination happens synchronously in the same request, and the
    //    incoming INVITE can arrive before initiate's response resolves.
    expectingIncomingRef.current = true;

    setState('initiating');
    let intent: InitiatePayload;
    try {
      intent = await api.post<InitiatePayload>(`/api/leads/${leadId}/calls/initiate`);
    } catch (e) {
      expectingIncomingRef.current = false;
      setError((e as Error).message || 'Failed to initiate call.');
      setState('failed');
      return;
    }
    setLeadCallId(intent.lead_call_id);
    setState('ringing');
  }, [handleNotification, leadId]);

  const toggleMute = useCallback(() => {
    const call = currentCallRef.current;
    if (!call || state !== 'connected') return;
    if (isMuted) {
      call.unmuteAudio();
      setIsMuted(false);
    } else {
      call.muteAudio();
      setIsMuted(true);
    }
  }, [isMuted, state]);

  const hangup = useCallback(() => {
    const call = currentCallRef.current;
    if (!call) return;
    try { call.hangup(); } catch { /* SDK may throw if no call */ }
  }, []);

  const reset = useCallback(() => {
    detachNotifyHandler();
    stopTimer();
    setState('idle');
    setDurationSec(0);
    setError(null);
    setLeadCallId(null);
    setIsMuted(false);
    answeredAtRef.current = null;
    currentCallRef.current = null;
    expectingIncomingRef.current = false;
  }, [detachNotifyHandler, stopTimer]);

  return useMemo<CallSessionApi>(
    () => ({ state, durationSec, error, leadCallId, isMuted, startCall, toggleMute, hangup, reset }),
    [state, durationSec, error, leadCallId, isMuted, startCall, toggleMute, hangup, reset],
  );
}

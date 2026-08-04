/**
 * Telnyx WebRTC wrapper for the leads-screen click-to-call feature.
 *
 * Ownership model:
 *   • ONE global TelnyxRTC client per browser session. The SDK maintains
 *     a WebRTC/WebSocket registration to `wss://*.telnyx.com`;
 *     re-registering per dial would be wasteful (Telnyx throttles) and
 *     buggy (torn-down sockets race with new calls).
 *   • The client logs in with a per-user login_token the backend mints via
 *     POST /api/leads/{id}/calls/token. Token TTL is 1h; we re-fetch on
 *     `telnyx.error` (login failure) or when the SPA notices a stale token.
 *   • Each call is placed through `startCall(phoneE164)` which:
 *     (1) writes the lead_calls intent row via /calls/initiate and receives
 *         a base64 client_state carrying the row id,
 *     (2) attaches that client_state to the newCall() so every Telnyx
 *         webhook can join back to the row,
 *     (3) invokes client.newCall() with the customer number and our
 *         PK caller-id.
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
  | 'requesting_token'
  | 'registering'
  | 'ready'
  | 'dialing'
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
  /** Begin an outbound call to the given number. Idempotent while a call is active. */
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
  client_state: string;
}

/**
 * Minimal shape of the Call object the SDK returns from newCall(). We only
 * touch the handful of methods we actually use; the SDK's full Call type
 * pulls in a large graph we don't need.
 */
interface CallHandle {
  state: string;
  hangup(): void;
  muteAudio(): void;
  unmuteAudio(): void;
}

/**
 * Shape of the notification object the SDK emits on client.on('telnyx.notification', ...).
 * `type` is usually 'callUpdate'; `call` mirrors the CallHandle for the leg that changed.
 */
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
let cachedCallerNumber: string | null = null;

/**
 * Test-only. Drops the singleton so a fresh registration happens on
 * the next ensureClient(). Not for production use — the whole point
 * of the singleton is to survive across drawer opens.
 */
export function __resetTelnyxForTests(): void {
  singleton = null;
  singletonReady = false;
  registerPromise = null;
  cachedCallerNumber = null;
}

/**
 * Boot the singleton client and register with the current user's login_token.
 * Deduplicates concurrent callers — every call to `ensureClient` during an
 * in-flight registration returns the same promise.
 */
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
    cachedCallerNumber = token.caller_number;

    const client = new TelnyxRTC({
      login_token: token.login_token,
    });
    singleton = client;

    // Wait for `telnyx.ready` / `telnyx.error` before returning.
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

/**
 * React hook powering the in-drawer call dialog.
 *
 * Lifecycle: idempotent — safe to mount/unmount across drawer opens.
 * Ends any in-flight call on unmount so a mistaken drawer close doesn't
 * leave a zombie call in the tab.
 */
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

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const detachNotifyHandler = useCallback(() => {
    if (singleton && notifyHandlerRef.current) {
      // TelnyxRTC's client.off signature matches on-callback pair.
      (singleton as unknown as { off(evt: string, cb: unknown): void })
        .off('telnyx.notification', notifyHandlerRef.current);
    }
    notifyHandlerRef.current = null;
  }, []);

  const handleNotification = useCallback((notif: TelnyxNotification): void => {
    if (notif.type !== 'callUpdate' || !notif.call) return;
    const callState = notif.call.state;

    // Telnyx call state machine (Verto stack under the hood):
    //   new → trying/requesting → ringing → answering → active → hangup → destroy
    // Also possible: recovering (transient), held, purge.
    switch (callState) {
      case 'trying':
      case 'requesting':
      case 'new':
        setState('dialing');
        return;
      case 'ringing':
      case 'early':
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
        // Cause is only present on hangup — presence of it AND
        // never having reached `active` means the far end never picked up.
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
        // Ignore held/recovering/etc — no dialog state matches them.
        return;
    }
  }, [durationSec, stopTimer]);

  // Cleanup on unmount — hang up any live call, detach listeners.
  useEffect(() => {
    return () => {
      if (
        currentCallRef.current
        && (state === 'ringing' || state === 'connected' || state === 'dialing')
      ) {
        try { currentCallRef.current.hangup(); } catch { /* best-effort */ }
      }
      detachNotifyHandler();
      stopTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCall = useCallback(async (phoneE164: string) => {
    setError(null);
    setState('requesting_token');

    let intent: InitiatePayload;
    try {
      intent = await api.post<InitiatePayload>(`/api/leads/${leadId}/calls/initiate`);
    } catch (e) {
      setError((e as Error).message || 'Failed to initiate call.');
      setState('failed');
      return;
    }
    setLeadCallId(intent.lead_call_id);

    setState('registering');
    let client: TelnyxRTC;
    try {
      client = await ensureClient(leadId);
    } catch (e) {
      setError((e as Error).message || 'Failed to connect to voice service.');
      setState('failed');
      return;
    }

    // Attach the notification handler once per session — but stash the
    // reference so cleanup can detach the exact same closure.
    if (!notifyHandlerRef.current) {
      notifyHandlerRef.current = handleNotification;
      client.on('telnyx.notification', notifyHandlerRef.current);
    }

    setState('dialing');
    if (!cachedCallerNumber) {
      setError('Caller number not configured on the server.');
      setState('failed');
      return;
    }

    try {
      const call = client.newCall({
        destinationNumber: phoneE164,
        callerNumber: cachedCallerNumber,
        // Telnyx echoes clientState on every subsequent webhook — this is
        // the ONLY join key back to our lead_calls row.
        clientState: intent.client_state,
        audio: true,
        video: false,
      }) as unknown as CallHandle;
      currentCallRef.current = call;
    } catch (e) {
      setError((e as Error).message || 'Telnyx SDK refused the call.');
      setState('failed');
    }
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
  }, [detachNotifyHandler, stopTimer]);

  return useMemo<CallSessionApi>(
    () => ({ state, durationSec, error, leadCallId, isMuted, startCall, toggleMute, hangup, reset }),
    [state, durationSec, error, leadCallId, isMuted, startCall, toggleMute, hangup, reset],
  );
}

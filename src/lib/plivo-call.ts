/**
 * Plivo browser-SDK wrapper for the leads-screen click-to-call feature.
 *
 * Ownership model:
 *   • ONE global Plivo client per browser session. The SDK maintains a
 *     WebRTC/WebSocket registration to Plivo's edge; re-registering it
 *     for every dial would be wasteful and buggy (Plivo throttles).
 *   • The client logs in with a per-user JWT the backend mints via
 *     POST /api/leads/{id}/calls/token. Token TTL is 1h; we re-fetch on
 *     `onLoginFailed` or when the SPA notices a stale token.
 *   • Each call is placed through `startCall(leadId, phone)` which:
 *     (1) writes the lead_calls intent row via /calls/initiate,
 *     (2) sends the returned `x_lead_call_id` as a SIP header so every
 *         Plivo webhook can join back to the row,
 *     (3) invokes client.call() with the customer number.
 *
 * The `useCallSession` hook is a thin React shell over the singleton — it
 * subscribes to SDK events, mirrors them into a state machine the dialog
 * can render, and unsubscribes on unmount. Nothing about the underlying
 * Plivo client is React-owned — its lifetime is the tab.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Plivo from 'plivo-browser-sdk';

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
  /** Last error string, if any (from `onCallFailed` / `onLoginFailed`). */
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
  /** Manually reset to idle (call the dialog uses when the user closes it post-hangup). */
  reset(): void;
}

interface TokenPayload {
  token: string;
  endpoint_username: string;
  expires_in: number;
}

interface InitiatePayload {
  lead_call_id: number;
  custom_params: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Singleton client — lives for the tab, not for a component instance
// ---------------------------------------------------------------------------

interface PlivoInstance {
  client: {
    loginWithAccessToken(jwt: string): boolean;
    call(phone: string, extraHeaders: Record<string, string>): boolean;
    hangup(): boolean;
    mute(): boolean;
    unmute(): boolean;
    on(event: string, cb: (...args: unknown[]) => void): void;
    off(event: string, cb: (...args: unknown[]) => void): void;
  };
}

let singleton: PlivoInstance | null = null;
let singletonReady = false;
let registerPromise: Promise<void> | null = null;

/**
 * Test-only. Drops the singleton so a fresh registration happens on
 * the next ensureClient(). Not for production use — the whole point
 * of the singleton is to survive across drawer opens.
 */
export function __resetPlivoForTests(): void {
  singleton = null;
  singletonReady = false;
  registerPromise = null;
}

/**
 * Boot the singleton client and register with the current user's JWT.
 * Deduplicates concurrent callers — every call to `ensureClient` during
 * an in-flight registration returns the same promise.
 */
async function ensureClient(leadIdForTokenScope: number | string): Promise<PlivoInstance> {
  if (singleton && singletonReady) {
    return singleton;
  }
  if (registerPromise) {
    await registerPromise;
    if (singleton) return singleton;
    throw new Error('Plivo client failed to register.');
  }

  registerPromise = (async () => {
    // Lazy-import + instantiate.
    const PlivoCtor = Plivo as unknown as new (opts: unknown) => PlivoInstance;
    const instance = new PlivoCtor({
      debug: 'INFO',
      permOnClick: true, // request mic on user interaction, not page load
      enableTracking: true,
      enableIPV6: false,
      codecs: ['OPUS', 'PCMU'],
    });
    singleton = instance;

    const token = await fetchToken(leadIdForTokenScope);

    // Wait for onLogin / onLoginFailed before returning.
    await new Promise<void>((resolve, reject) => {
      const onLogin = (): void => {
        instance.client.off('onLogin', onLogin);
        instance.client.off('onLoginFailed', onFail);
        singletonReady = true;
        resolve();
      };
      const onFail = (reason: unknown): void => {
        instance.client.off('onLogin', onLogin);
        instance.client.off('onLoginFailed', onFail);
        reject(new Error(typeof reason === 'string' ? reason : 'Plivo login failed'));
      };
      instance.client.on('onLogin', onLogin);
      instance.client.on('onLoginFailed', onFail);
      const ok = instance.client.loginWithAccessToken(token.token);
      if (!ok) {
        instance.client.off('onLogin', onLogin);
        instance.client.off('onLoginFailed', onFail);
        reject(new Error('Plivo loginWithAccessToken returned false'));
      }
    });

    return;
  })();

  try {
    await registerPromise;
  } finally {
    registerPromise = null;
  }
  if (!singleton) throw new Error('Plivo client failed to initialise.');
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
  const listenersRef = useRef<Array<{ event: string; cb: (...args: unknown[]) => void }>>([]);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const detachListeners = useCallback(() => {
    if (!singleton) return;
    for (const { event, cb } of listenersRef.current) {
      singleton.client.off(event, cb);
    }
    listenersRef.current = [];
  }, []);

  const attachListeners = useCallback((client: PlivoInstance['client']) => {
    const register = (event: string, cb: (...args: unknown[]) => void): void => {
      client.on(event, cb);
      listenersRef.current.push({ event, cb });
    };

    register('onCalling', () => setState('dialing'));
    register('onCallRemoteRinging', () => setState('ringing'));
    register('onCallAnswered', () => {
      setState('connected');
      answeredAtRef.current = Date.now();
      setDurationSec(0);
      timerRef.current = setInterval(() => {
        if (answeredAtRef.current !== null) {
          setDurationSec(Math.floor((Date.now() - answeredAtRef.current) / 1000));
        }
      }, 1000);
    });
    register('onCallFailed', (reason: unknown) => {
      stopTimer();
      setError(typeof reason === 'string' ? reason : 'Call failed');
      setState('failed');
    });
    register('onCallTerminated', () => {
      stopTimer();
      setState('ended');
    });
    register('onMediaConnected', () => {
      // Media plumbed — usually redundant with onCallAnswered but a
      // useful debug hook. No state change.
    });
  }, [stopTimer]);

  // Cleanup on unmount — hang up any live call, detach listeners.
  useEffect(() => {
    return () => {
      if (singleton && (state === 'ringing' || state === 'connected' || state === 'dialing')) {
        try { singleton.client.hangup(); } catch { /* best-effort */ }
      }
      detachListeners();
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
    let plivo: PlivoInstance;
    try {
      plivo = await ensureClient(leadId);
    } catch (e) {
      setError((e as Error).message || 'Failed to connect to voice service.');
      setState('failed');
      return;
    }
    attachListeners(plivo.client);

    setState('dialing');
    // Plivo threads any extraHeaders that start with "X-PH-" through as
    // SIP headers on the outbound INVITE — Plivo's Answer webhook
    // exposes them as `x_ph_*` query/body params. We use a short prefix
    // so the params show up as `x_lead_call_id` in the webhook.
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(intent.custom_params ?? {})) {
      headers[`X-PH-${k}`] = v;
    }
    const ok = plivo.client.call(phoneE164, headers);
    if (!ok) {
      setError('Plivo client refused the call (already in call?).');
      setState('failed');
    }
  }, [attachListeners, leadId]);

  const toggleMute = useCallback(() => {
    if (!singleton) return;
    if (state !== 'connected') return;
    if (isMuted) {
      singleton.client.unmute();
      setIsMuted(false);
    } else {
      singleton.client.mute();
      setIsMuted(true);
    }
  }, [isMuted, state]);

  const hangup = useCallback(() => {
    if (!singleton) return;
    try { singleton.client.hangup(); } catch { /* SDK may throw if no call */ }
  }, []);

  const reset = useCallback(() => {
    detachListeners();
    stopTimer();
    setState('idle');
    setDurationSec(0);
    setError(null);
    setLeadCallId(null);
    setIsMuted(false);
    answeredAtRef.current = null;
  }, [detachListeners, stopTimer]);

  return useMemo<CallSessionApi>(
    () => ({ state, durationSec, error, leadCallId, isMuted, startCall, toggleMute, hangup, reset }),
    [state, durationSec, error, leadCallId, isMuted, startCall, toggleMute, hangup, reset],
  );
}

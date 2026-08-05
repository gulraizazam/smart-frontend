import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Unit tests for the bridge-based Telnyx-call hook.
 *
 * The full end-to-end (browser register → backend originate → auto-answer
 * agent leg → bridge to customer → recording) can only be pinned in a
 * browser against a real Telnyx account. What we can pin here:
 *
 *   • startCall registers → POSTs /initiate → transitions to 'ringing'.
 *   • An inbound Telnyx-notification with direction=inbound + state=ringing
 *     while `expectingIncoming` is true triggers call.answer().
 *   • State machine hits 'connected' on the SDK's 'active' state.
 *
 * The Telnyx SDK is fully mocked. Every test resets the module singleton
 * via __resetTelnyxForTests().
 */

const {
  clientOnCbs,
  clientConnectMock,
  incomingCallHandle,
  telnyxCtor,
} = vi.hoisted(() => {
  const clientOnCbs: Record<string, Array<(...args: unknown[]) => void>> = {};
  const incomingCallHandle = {
    state: 'ringing',
    direction: 'inbound',
    answer: vi.fn(),
    hangup: vi.fn(),
    muteAudio: vi.fn(),
    unmuteAudio: vi.fn(),
  };
  const clientConnectMock = vi.fn();
  function TelnyxCtor(this: unknown): void {
    Object.assign(this as object, {
      connect: clientConnectMock,
      on(evt: string, cb: (...args: unknown[]) => void) {
        (clientOnCbs[evt] ||= []).push(cb);
      },
      off(evt: string, cb: (...args: unknown[]) => void) {
        const list = clientOnCbs[evt] || [];
        const i = list.indexOf(cb);
        if (i >= 0) list.splice(i, 1);
      },
    });
  }
  return { clientOnCbs, clientConnectMock, incomingCallHandle, telnyxCtor: TelnyxCtor };
});

vi.mock('@telnyx/webrtc', () => ({ TelnyxRTC: telnyxCtor }));

const postMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { post: postMock } }));

import { useCallSession, __resetTelnyxForTests, normalizeToE164Pk } from './telnyx-call';

function fireClient(evt: string, ...args: unknown[]): void {
  for (const cb of clientOnCbs[evt] || []) cb(...args);
}

beforeEach(() => {
  __resetTelnyxForTests();
  for (const k of Object.keys(clientOnCbs)) delete clientOnCbs[k];
  postMock.mockReset();
  clientConnectMock.mockReset();
  incomingCallHandle.state = 'ringing';
  incomingCallHandle.direction = 'inbound';
  incomingCallHandle.answer.mockReset();
  incomingCallHandle.hangup.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('normalizeToE164Pk', () => {
  it('normalizes the common PK formats to E.164', () => {
    expect(normalizeToE164Pk('3110022881')).toBe('+923110022881');
    expect(normalizeToE164Pk('03110022881')).toBe('+923110022881');
    expect(normalizeToE164Pk('923110022881')).toBe('+923110022881');
    expect(normalizeToE164Pk('+923110022881')).toBe('+923110022881');
    expect(normalizeToE164Pk(' +92 311 002 2881 ')).toBe('+92 311 002 2881');
  });
});

describe('useCallSession — bridge flow', () => {
  it('startCall registers, POSTs /initiate, and lands in "ringing"', async () => {
    postMock
      // 1) fetchToken from ensureClient
      .mockResolvedValueOnce({
        login_token: 'lt.abc',
        sip_username: 'usr_xyz',
        caller_number: '+14015982433',
        expires_in: 3600,
      })
      // 2) /initiate
      .mockResolvedValueOnce({ lead_call_id: 42 });

    const { result } = renderHook(() => useCallSession(7));

    const startPromise = act(async () => { await result.current.startCall('+923110022881'); });

    // Resolve the WebRTC login handshake.
    await waitFor(() => expect(clientConnectMock).toHaveBeenCalled());
    fireClient('telnyx.ready');
    await startPromise;

    expect(postMock).toHaveBeenNthCalledWith(1, '/api/leads/7/calls/token');
    expect(postMock).toHaveBeenNthCalledWith(2, '/api/leads/7/calls/initiate');
    expect(result.current.leadCallId).toBe(42);
    expect(result.current.state).toBe('ringing');
  });

  it('auto-answers an inbound call while expectingIncoming', async () => {
    postMock
      .mockResolvedValueOnce({
        login_token: 'lt', sip_username: 'u', caller_number: '+14015982433', expires_in: 3600,
      })
      .mockResolvedValueOnce({ lead_call_id: 99 });

    const { result } = renderHook(() => useCallSession(9));
    const p = act(async () => { await result.current.startCall('+923110022881'); });
    await waitFor(() => expect(clientConnectMock).toHaveBeenCalled());
    fireClient('telnyx.ready');
    await p;

    // Telnyx delivers the agent leg (inbound). Hook should auto-answer.
    act(() => {
      fireClient('telnyx.notification', { type: 'callUpdate', call: incomingCallHandle });
    });
    expect(incomingCallHandle.answer).toHaveBeenCalledTimes(1);

    // Then the same call flips to 'active' (agent joined) — state goes 'connected'.
    act(() => {
      incomingCallHandle.state = 'active';
      fireClient('telnyx.notification', { type: 'callUpdate', call: incomingCallHandle });
    });
    expect(result.current.state).toBe('connected');
  });

  it('sets state=failed when /initiate rejects', async () => {
    postMock
      .mockResolvedValueOnce({
        login_token: 'lt', sip_username: 'u', caller_number: '+14015982433', expires_in: 3600,
      })
      .mockRejectedValueOnce(new Error('nope'));

    const { result } = renderHook(() => useCallSession(1));
    const p = act(async () => { await result.current.startCall('+923110022881'); });
    await waitFor(() => expect(clientConnectMock).toHaveBeenCalled());
    fireClient('telnyx.ready');
    await p;

    expect(result.current.state).toBe('failed');
    expect(result.current.error).toBe('nope');
  });
});

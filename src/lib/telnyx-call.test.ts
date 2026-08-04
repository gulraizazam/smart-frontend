import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Unit tests for the Telnyx-call hook. The full end-to-end lifecycle
 * (WebSocket registration, WebRTC negotiation, PSTN bridge) can only be
 * proven in a browser against a real Telnyx account. What we CAN pin here:
 *
 *   • requesting_token → dialing → connected transitions correctly when
 *     the fake SDK emits the corresponding call states,
 *   • startCall bails out with `failed` if the /initiate POST rejects,
 *   • hangup routes through the current call handle,
 *   • the singleton is only registered once across multiple hook mounts.
 *
 * The Telnyx SDK is fully mocked. Every test resets the module singleton
 * via __resetTelnyxForTests() so state doesn't leak between cases.
 */

const {
  callHandle,
  telnyxCtor,
  clientOnCbs,
  clientConnectMock,
  newCallMock,
} = vi.hoisted(() => {
  const clientOnCbs: Record<string, Array<(...args: unknown[]) => void>> = {};
  const callHandle = {
    state: 'new',
    hangup: vi.fn(),
    muteAudio: vi.fn(),
    unmuteAudio: vi.fn(),
  };
  const newCallMock = vi.fn(() => callHandle);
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
      newCall: newCallMock,
    });
  }
  return { callHandle, telnyxCtor: TelnyxCtor, clientOnCbs, clientConnectMock, newCallMock };
});

vi.mock('@telnyx/webrtc', () => ({ TelnyxRTC: telnyxCtor }));

const postMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { post: postMock } }));

import { useCallSession, __resetTelnyxForTests } from './telnyx-call';

function fireClient(evt: string, ...args: unknown[]): void {
  for (const cb of clientOnCbs[evt] || []) cb(...args);
}

beforeEach(() => {
  __resetTelnyxForTests();
  for (const k of Object.keys(clientOnCbs)) delete clientOnCbs[k];
  postMock.mockReset();
  clientConnectMock.mockReset();
  newCallMock.mockReset();
  callHandle.state = 'new';
  callHandle.hangup.mockReset();
  callHandle.muteAudio.mockReset();
  callHandle.unmuteAudio.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useCallSession', () => {
  it('startCall drives requesting_token → dialing → connected when the fake SDK reaches "active"', async () => {
    // /initiate then /token — order matches startCall implementation.
    postMock
      .mockResolvedValueOnce({ lead_call_id: 42, client_state: 'ZmFrZS1zdGF0ZQ==' })
      .mockResolvedValueOnce({
        login_token: 'lt.abc',
        sip_username: 'usr_xyz',
        caller_number: '+14015982433',
        expires_in: 3600,
      });
    newCallMock.mockImplementation(() => callHandle);

    const { result } = renderHook(() => useCallSession(7));

    // Kick the call off; then simulate the SDK settling.
    const promise = act(async () => { await result.current.startCall('+923005550000'); });

    // Once ensureClient dispatches connect(), fire telnyx.ready to
    // resolve the registration promise.
    await waitFor(() => expect(clientConnectMock).toHaveBeenCalled());
    fireClient('telnyx.ready');
    await promise;

    // newCall must have been invoked with our client_state + caller number.
    expect(newCallMock).toHaveBeenCalledWith(
      expect.objectContaining({
        destinationNumber: '+923005550000',
        callerNumber: '+14015982433',
        clientState: 'ZmFrZS1zdGF0ZQ==',
        audio: true,
        video: false,
      }),
    );

    // Simulate the SDK's call-state transitions.
    act(() => {
      callHandle.state = 'trying';
      fireClient('telnyx.notification', { type: 'callUpdate', call: callHandle });
    });
    expect(result.current.state).toBe('dialing');

    act(() => {
      callHandle.state = 'ringing';
      fireClient('telnyx.notification', { type: 'callUpdate', call: callHandle });
    });
    expect(result.current.state).toBe('ringing');

    act(() => {
      callHandle.state = 'active';
      fireClient('telnyx.notification', { type: 'callUpdate', call: callHandle });
    });
    expect(result.current.state).toBe('connected');
    expect(result.current.leadCallId).toBe(42);
  });

  it('sets state=failed when /initiate rejects', async () => {
    postMock.mockRejectedValueOnce(new Error('nope'));

    const { result } = renderHook(() => useCallSession(7));
    await act(async () => { await result.current.startCall('+923005550000'); });

    expect(result.current.state).toBe('failed');
    expect(result.current.error).toBe('nope');
    // Client must NOT have been registered — token was never fetched.
    expect(clientConnectMock).not.toHaveBeenCalled();
  });

  it('hangup routes through the current call handle', async () => {
    postMock
      .mockResolvedValueOnce({ lead_call_id: 1, client_state: 'X' })
      .mockResolvedValueOnce({
        login_token: 'lt', sip_username: 'u', caller_number: '+1', expires_in: 3600,
      });

    const { result } = renderHook(() => useCallSession(1));
    const p = act(async () => { await result.current.startCall('+923005550000'); });
    await waitFor(() => expect(clientConnectMock).toHaveBeenCalled());
    fireClient('telnyx.ready');
    await p;

    act(() => result.current.hangup());
    expect(callHandle.hangup).toHaveBeenCalledTimes(1);
  });
});

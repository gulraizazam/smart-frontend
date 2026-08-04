import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

/**
 * Contract tests for the useCallSession hook.
 *
 * The full end-to-end lifecycle depends on the real Plivo browser SDK
 * (WebSocket registration + a real Answer XML → WebRTC media). Those
 * only test in a browser against a real Plivo account. What we CAN pin
 * in a unit test is the seam between the hook and the SDK:
 *
 *   • startCall POSTs /calls/initiate first (row is created before dial)
 *   • it then requests a token and registers the singleton client
 *   • it wires up event listeners that map SDK events → CallState
 *   • toggleMute / hangup / reset behave predictably
 *
 * The Plivo SDK is mocked so we can drive it deterministically from the
 * tests.
 */

const {
  postMock,
  clientOnCbs,
  clientMock,
  PlivoMockCtor,
} = vi.hoisted(() => {
  const postMock = vi.fn();
  // Keyed store of event → callbacks so tests can synthesise SDK events.
  const clientOnCbs: Record<string, Array<(...args: unknown[]) => void>> = {};
  const clientMock = {
    loginWithAccessToken: vi.fn((): boolean => {
      // Fire the SDK's synchronous acknowledgment.
      queueMicrotask(() => {
        for (const cb of clientOnCbs.onLogin ?? []) cb();
      });
      return true;
    }),
    call: vi.fn((): boolean => true),
    hangup: vi.fn((): boolean => true),
    mute: vi.fn((): boolean => true),
    unmute: vi.fn((): boolean => true),
    on: vi.fn((event: string, cb: (...args: unknown[]) => void): void => {
      (clientOnCbs[event] ||= []).push(cb);
    }),
    off: vi.fn((event: string, cb: (...args: unknown[]) => void): void => {
      const list = clientOnCbs[event];
      if (!list) return;
      const i = list.indexOf(cb);
      if (i >= 0) list.splice(i, 1);
    }),
  };
  // MUST be a real function (or class), not an arrow — vi.fn's impl
  // is called with `new` from the hook, and arrow functions throw
  // "is not a constructor" when constructed.
  function PlivoMockCtor(this: unknown): void {
    (this as { client: typeof clientMock }).client = clientMock;
  }
  return { postMock, clientOnCbs, clientMock, PlivoMockCtor };
});

vi.mock('plivo-browser-sdk', () => ({ default: PlivoMockCtor }));
vi.mock('./api', () => ({ api: { post: postMock, get: vi.fn() } }));

// Import AFTER the mocks so the module sees them.
import { useCallSession, __resetPlivoForTests } from './plivo-call';

function emit(event: string, ...args: unknown[]): void {
  for (const cb of clientOnCbs[event] ?? []) cb(...args);
}

beforeEach(() => {
  postMock.mockReset();
  clientMock.loginWithAccessToken.mockClear();
  clientMock.call.mockClear();
  clientMock.hangup.mockClear();
  clientMock.mute.mockClear();
  clientMock.unmute.mockClear();
  clientMock.on.mockClear();
  clientMock.off.mockClear();
  Object.keys(clientOnCbs).forEach((k) => delete clientOnCbs[k]);
  // Drop the singleton so each test forces a fresh registration flow.
  __resetPlivoForTests();
});

describe('useCallSession', () => {
  it('starts in idle state', () => {
    const { result } = renderHook(() => useCallSession(42));
    expect(result.current.state).toBe('idle');
    expect(result.current.durationSec).toBe(0);
    expect(result.current.leadCallId).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('startCall writes intent row before dialing (so webhooks have somewhere to land)', async () => {
    // Order matters: initiate → token → SDK.call. If the SDK is called
    // before initiate we'd have a dial in flight for a row that doesn't
    // exist yet, and the webhook status update would silently drop.
    postMock.mockImplementation((path: string) => {
      if (path === '/api/leads/42/calls/initiate') {
        return Promise.resolve({ lead_call_id: 999, custom_params: { x_lead_call_id: '999' } });
      }
      if (path === '/api/leads/42/calls/token') {
        return Promise.resolve({ token: 'jwt.body', endpoint_username: 'agent-1', expires_in: 3600 });
      }
      return Promise.reject(new Error('unexpected post: '+path));
    });

    const { result } = renderHook(() => useCallSession(42));
    await act(async () => {
      await result.current.startCall('+923005550000');
      // let the login microtask flush
      await Promise.resolve();
    });

    // 1. initiate posted first
    expect(postMock).toHaveBeenNthCalledWith(1, '/api/leads/42/calls/initiate');
    // 2. token posted second
    expect(postMock).toHaveBeenNthCalledWith(2, '/api/leads/42/calls/token');
    // 3. SDK registered + dialed
    expect(clientMock.loginWithAccessToken).toHaveBeenCalledWith('jwt.body');
    expect(clientMock.call).toHaveBeenCalledWith('+923005550000', {
      'X-PH-x_lead_call_id': '999',
    });

    // leadCallId exposed so the dialog can POST /outcome with it
    expect(result.current.leadCallId).toBe(999);
  });

  it('transitions state on SDK events (dialing → ringing → connected → ended)', async () => {
    postMock.mockImplementation((path: string) => {
      if (path === '/api/leads/1/calls/initiate') return Promise.resolve({ lead_call_id: 1, custom_params: {} });
      if (path === '/api/leads/1/calls/token') return Promise.resolve({ token: 'j', endpoint_username: 'a', expires_in: 3600 });
      return Promise.reject(new Error('unexpected'));
    });

    const { result } = renderHook(() => useCallSession(1));
    await act(async () => {
      await result.current.startCall('+92...');
      await Promise.resolve();
    });

    await act(async () => { emit('onCalling'); });
    expect(result.current.state).toBe('dialing');

    await act(async () => { emit('onCallRemoteRinging'); });
    expect(result.current.state).toBe('ringing');

    await act(async () => { emit('onCallAnswered'); });
    expect(result.current.state).toBe('connected');

    await act(async () => { emit('onCallTerminated'); });
    expect(result.current.state).toBe('ended');
  });

  it('marks state=failed and captures error on onCallFailed', async () => {
    postMock.mockImplementation(() => Promise.resolve({ lead_call_id: 1, custom_params: {}, token: 'j', endpoint_username: 'a', expires_in: 3600 }));
    const { result } = renderHook(() => useCallSession(1));
    await act(async () => {
      await result.current.startCall('+92...');
      await Promise.resolve();
    });

    await act(async () => { emit('onCallFailed', 'user busy'); });
    expect(result.current.state).toBe('failed');
    expect(result.current.error).toBe('user busy');
  });

  it('toggleMute is a no-op unless state === "connected"', async () => {
    postMock.mockImplementation(() => Promise.resolve({ lead_call_id: 1, custom_params: {}, token: 'j', endpoint_username: 'a', expires_in: 3600 }));
    const { result } = renderHook(() => useCallSession(1));

    // While idle — no-op.
    act(() => { result.current.toggleMute(); });
    expect(clientMock.mute).not.toHaveBeenCalled();

    // Drive to connected.
    await act(async () => {
      await result.current.startCall('+92...');
      await Promise.resolve();
    });
    await act(async () => { emit('onCallAnswered'); });

    // Now toggleMute mutes.
    act(() => { result.current.toggleMute(); });
    expect(clientMock.mute).toHaveBeenCalledTimes(1);
    expect(result.current.isMuted).toBe(true);

    // Second toggle unmutes.
    act(() => { result.current.toggleMute(); });
    expect(clientMock.unmute).toHaveBeenCalledTimes(1);
    expect(result.current.isMuted).toBe(false);
  });

  it('hangup calls client.hangup (regardless of state — the SDK swallows the noop)', async () => {
    postMock.mockImplementation(() => Promise.resolve({ lead_call_id: 1, custom_params: {}, token: 'j', endpoint_username: 'a', expires_in: 3600 }));
    const { result } = renderHook(() => useCallSession(1));
    await act(async () => {
      await result.current.startCall('+92...');
      await Promise.resolve();
    });

    act(() => { result.current.hangup(); });
    expect(clientMock.hangup).toHaveBeenCalledTimes(1);
  });

  it('reset returns state to idle and detaches SDK listeners', async () => {
    postMock.mockImplementation(() => Promise.resolve({ lead_call_id: 1, custom_params: {}, token: 'j', endpoint_username: 'a', expires_in: 3600 }));
    const { result } = renderHook(() => useCallSession(1));
    await act(async () => {
      await result.current.startCall('+92...');
      await Promise.resolve();
    });

    await act(async () => { emit('onCallAnswered'); });
    expect(result.current.state).toBe('connected');

    act(() => { result.current.reset(); });
    expect(result.current.state).toBe('idle');
    expect(result.current.durationSec).toBe(0);
    expect(result.current.leadCallId).toBeNull();

    // After reset, further SDK events must not affect state — the
    // listeners have been detached.
    await act(async () => { emit('onCallTerminated'); });
    expect(result.current.state).toBe('idle');
  });
});

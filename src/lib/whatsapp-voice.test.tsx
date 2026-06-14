import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const { recorderInstances } = vi.hoisted(() => ({ recorderInstances: [] as MockRecorder[] }));

class MockRecorder {
  ondataavailable: ((d: Uint8Array) => void) | null = null;
  opts: Record<string, unknown>;
  start = vi.fn().mockResolvedValue(undefined);
  stop = vi.fn(() => this.ondataavailable?.(new Uint8Array([1, 2, 3])));
  constructor(opts: Record<string, unknown>) {
    this.opts = opts;
    recorderInstances.push(this);
  }
}

vi.mock('opus-recorder', () => ({ default: MockRecorder }));

import { formatDuration, useVoiceRecorder } from './whatsapp-voice';

afterEach(() => {
  recorderInstances.length = 0;
});

describe('formatDuration', () => {
  it('formats seconds as m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(75)).toBe('1:15');
  });
});

describe('useVoiceRecorder', () => {
  it('records to an ogg/opus blob and walks idle → recording → recorded', async () => {
    const { result } = renderHook(() => useVoiceRecorder());
    expect(result.current.state).toBe('idle');

    await act(async () => {
      await result.current.start();
    });
    expect(result.current.state).toBe('recording');
    // Encodes to WhatsApp's voice-note format off the vendored worker.
    expect(recorderInstances[0].opts.encoderPath).toBe('/opus/encoderWorker.min.js');

    act(() => result.current.stop());

    await waitFor(() => expect(result.current.state).toBe('recorded'));
    expect(result.current.blob).toBeInstanceOf(Blob);
    expect(result.current.blob?.type).toContain('audio/ogg');
  });

  it('cancel discards the recording and returns to idle', async () => {
    const { result } = renderHook(() => useVoiceRecorder());
    await act(async () => {
      await result.current.start();
    });

    act(() => result.current.cancel());

    await waitFor(() => expect(result.current.state).toBe('idle'));
    expect(result.current.blob).toBeNull();
  });
});

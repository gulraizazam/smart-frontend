/**
 * Voice-note recorder for the WhatsApp inbox. Records straight to OGG/Opus —
 * the format WhatsApp renders as a playable voice note — via `opus-recorder`,
 * which encodes on a background worker so the UI stays smooth. The library +
 * its worker are loaded lazily on first record (not in the initial bundle);
 * the worker is vendored at /opus/encoderWorker.min.js (public asset).
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceState = 'idle' | 'recording' | 'recorded';

/** Minimal surface of an opus-recorder instance that we drive. */
interface OpusRecorderLike {
  start: () => Promise<void>;
  stop: () => Promise<void> | void;
  ondataavailable: ((data: Uint8Array<ArrayBuffer>) => void) | null;
}

export interface VoiceRecorder {
  state: VoiceState;
  blob: Blob | null;
  seconds: number;
  start: () => Promise<void>;
  stop: () => void;
  cancel: () => void;
  reset: () => void;
}

/** "0:05"-style elapsed label. */
export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function useVoiceRecorder(): VoiceRecorder {
  const [state, setState] = useState<VoiceState>('idle');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [seconds, setSeconds] = useState(0);

  const recRef = useRef<OpusRecorderLike | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const keepRef = useRef(true);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const start = useCallback(async () => {
    const { default: Recorder } = await import('opus-recorder');
    const rec: OpusRecorderLike = new Recorder({
      encoderPath: '/opus/encoderWorker.min.js',
      numberOfChannels: 1,
      encoderSampleRate: 48000,
      streamPages: false,
      recordingGain: 1,
    });
    rec.ondataavailable = (data: Uint8Array<ArrayBuffer>) => {
      if (!keepRef.current) return;
      setBlob(new Blob([data], { type: 'audio/ogg; codecs=opus' }));
      setState('recorded');
    };
    keepRef.current = true;
    recRef.current = rec;
    await rec.start(); // requests the mic; rejects if denied

    setBlob(null);
    setSeconds(0);
    setState('recording');
    stopTimer();
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  }, [stopTimer]);

  const finish = useCallback(
    (keep: boolean) => {
      keepRef.current = keep;
      stopTimer();
      recRef.current?.stop();
      if (!keep) {
        recRef.current = null;
        setState('idle');
        setBlob(null);
        setSeconds(0);
      }
    },
    [stopTimer],
  );

  const stop = useCallback(() => finish(true), [finish]);
  const cancel = useCallback(() => finish(false), [finish]);

  const reset = useCallback(() => {
    stopTimer();
    recRef.current = null;
    keepRef.current = true;
    setState('idle');
    setBlob(null);
    setSeconds(0);
  }, [stopTimer]);

  useEffect(() => () => stopTimer(), [stopTimer]);

  return { state, blob, seconds, start, stop, cancel, reset };
}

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

/** Hard cap on a single voice note (seconds) — stops a forgotten recording
 *  before it grows into a huge OGG that would fail the upload. */
export const MAX_VOICE_SECONDS = 300; // 5 minutes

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
  // Wall-clock start of the recording. Elapsed is computed against this rather
  // than counting interval ticks, so a backgrounded/throttled tab can't drift.
  const startedAtRef = useRef(0);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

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
    startedAtRef.current = performance.now();
    setSeconds(0);
    setState('recording');
    stopTimer();
    // Tick 4×/sec for a responsive cap; setSeconds bails when the integer
    // second is unchanged, so re-renders stay ~1/sec.
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((performance.now() - startedAtRef.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_VOICE_SECONDS) stop(); // auto-stop at the cap
    }, 250);
  }, [stopTimer, stop]);

  const reset = useCallback(() => {
    stopTimer();
    recRef.current = null;
    keepRef.current = true;
    setState('idle');
    setBlob(null);
    setSeconds(0);
  }, [stopTimer]);

  // On unmount (e.g. switching conversation mid-recording), release the mic —
  // not just the timer — so the recorder's MediaStream tracks stop and the
  // "mic in use" indicator clears. keepRef=false suppresses the late setState.
  useEffect(
    () => () => {
      stopTimer();
      keepRef.current = false;
      recRef.current?.stop();
      recRef.current = null;
    },
    [stopTimer],
  );

  return { state, blob, seconds, start, stop, cancel, reset };
}

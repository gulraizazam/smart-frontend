/** Minimal types for opus-recorder (ships no declarations). We only use the
 *  recorder constructor, start/stop, and the ondataavailable callback. */
declare module 'opus-recorder' {
  export interface RecorderOptions {
    encoderPath?: string;
    numberOfChannels?: number;
    encoderSampleRate?: number;
    streamPages?: boolean;
    recordingGain?: number;
    [key: string]: unknown;
  }

  export default class Recorder {
    constructor(options?: RecorderOptions);
    ondataavailable: ((data: Uint8Array<ArrayBuffer>) => void) | null;
    start(): Promise<void>;
    stop(): Promise<void> | void;
  }
}

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isChunkLoadError, reloadForStaleChunk } from './chunk-error';

describe('isChunkLoadError', () => {
  it('detects failed dynamic-import / stale-chunk errors across browsers', () => {
    expect(isChunkLoadError(Object.assign(new Error('x'), { name: 'ChunkLoadError' }))).toBe(true);
    expect(
      isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://x/assets/plans-Dm74PFMZ.js')),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk vendor-ab12 failed'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
  });

  it('ignores ordinary errors and nullish values', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
    expect(isChunkLoadError({})).toBe(false);
  });
});

describe('reloadForStaleChunk', () => {
  let reloadMock: ReturnType<typeof vi.fn>;
  let originalLocation: Location;

  beforeEach(() => {
    originalLocation = window.location;
    reloadMock = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { reload: reloadMock },
    });
    sessionStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('reloads once and records the attempt', () => {
    expect(reloadForStaleChunk(1_000)).toBe(true);
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('suppresses a second reload inside the guard window (no loop)', () => {
    reloadForStaleChunk(1_000);
    expect(reloadForStaleChunk(5_000)).toBe(false); // 4s later — within 10s window
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('reloads again once the guard window has passed (a later deploy)', () => {
    reloadForStaleChunk(1_000);
    expect(reloadForStaleChunk(1_000 + 11_000)).toBe(true); // > 10s later
    expect(reloadMock).toHaveBeenCalledTimes(2);
  });
});

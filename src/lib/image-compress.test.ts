import { describe, expect, it, vi, beforeEach } from 'vitest';

import { maybeCompressImage } from '@/lib/image-compress';

/**
 * Pins the adaptive image compressor's decision tier. Each input size
 * bucket picks its own `maxDim` + `quality` parameters; we mock the
 * Canvas pipeline so the test runs in jsdom (which doesn't ship a real
 * canvas) and assert via the params passed to `canvas.toBlob`.
 *
 * jsdom note: createImageBitmap and HTMLCanvasElement.toBlob aren't
 * implemented natively, so we stub both. The stubs let us read back
 * the quality value the compressor chose for each size bracket.
 */

function makeFile(bytes: number, type = 'image/jpeg', name = 'photo.jpg'): File {
  // jsdom respects File.size from the constructed Blob's byte-length —
  // build a sparse buffer of the requested size so `.size` matches.
  const buf = new Uint8Array(bytes);
  return new File([buf], name, { type, lastModified: Date.now() });
}

// Capture the params toBlob() is called with so each test can assert
// the compressor picked the right tier.
let lastToBlobQuality: number | null = null;
let lastCanvasWidth = 0;
let lastCanvasHeight = 0;

beforeEach(() => {
  lastToBlobQuality = null;
  lastCanvasWidth = 0;
  lastCanvasHeight = 0;

  // Bitmap returns a known 4000×3000 phone-photo aspect.
  // The compressor's downscale logic uses these dimensions to pick the
  // output width/height.
  (globalThis as unknown as { createImageBitmap: (b: Blob) => Promise<ImageBitmap> })
    .createImageBitmap = vi.fn(async () => ({
      width: 4000,
      height: 3000,
      close: vi.fn(),
    } as unknown as ImageBitmap));

  // Stub getContext + toBlob so the canvas write succeeds in jsdom.
  // The real `getContext` has an overloaded signature across multiple
  // context types; in tests we only need the 2d variant, so cast through
  // `unknown` to bypass the TS overload requirement.
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    drawImage: vi.fn(),
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;

  HTMLCanvasElement.prototype.toBlob = vi.fn(function (
    this: HTMLCanvasElement,
    callback,
    _mime,
    quality,
  ) {
    lastToBlobQuality = quality ?? null;
    lastCanvasWidth = this.width;
    lastCanvasHeight = this.height;
    // Return a blob that's clearly smaller than the input — exact bytes
    // don't matter, only that the compressor sees "smaller" and keeps it.
    callback(new Blob([new Uint8Array(50_000)], { type: 'image/jpeg' }));
  });
});

describe('maybeCompressImage — decision tier', () => {
  it('skips non-image files (PDFs etc.) entirely', async () => {
    const pdf = makeFile(5 * 1024 * 1024, 'application/pdf', 'doc.pdf');
    const out = await maybeCompressImage(pdf);
    expect(out).toBe(pdf);
    expect(lastToBlobQuality).toBeNull();
  });

  it('skips images already under 500 KB (the no-win floor)', async () => {
    const small = makeFile(400 * 1024, 'image/jpeg');
    const out = await maybeCompressImage(small);
    expect(out).toBe(small);
    expect(lastToBlobQuality).toBeNull();
  });

  it('uses quality 0.90 + maxDim 2400 for 0.5–2 MB images', async () => {
    const mid = makeFile(1.5 * 1024 * 1024);
    const out = await maybeCompressImage(mid);
    expect(out).not.toBe(mid); // compressed
    expect(lastToBlobQuality).toBeCloseTo(0.90, 2);
    // 4000×3000 source, max 2400 → scale 0.6 → 2400×1800
    expect(lastCanvasWidth).toBe(2400);
    expect(lastCanvasHeight).toBe(1800);
  });

  it('uses quality 0.85 + maxDim 2000 for 2–5 MB images', async () => {
    const big = makeFile(3 * 1024 * 1024);
    const out = await maybeCompressImage(big);
    expect(out).not.toBe(big);
    expect(lastToBlobQuality).toBeCloseTo(0.85, 2);
    // 4000×3000 source, max 2000 → scale 0.5 → 2000×1500
    expect(lastCanvasWidth).toBe(2000);
    expect(lastCanvasHeight).toBe(1500);
  });

  it('uses quality 0.80 + maxDim 1800 for >5 MB images', async () => {
    const huge = makeFile(8 * 1024 * 1024);
    const out = await maybeCompressImage(huge);
    expect(out).not.toBe(huge);
    expect(lastToBlobQuality).toBeCloseTo(0.80, 2);
    // 4000×3000 source, max 1800 → scale 0.45 → 1800×1350
    expect(lastCanvasWidth).toBe(1800);
    expect(lastCanvasHeight).toBe(1350);
  });

  it('falls back to the original when the browser cannot decode the file', async () => {
    // Simulates HEIC on Chrome — createImageBitmap throws.
    (globalThis as unknown as { createImageBitmap: () => Promise<ImageBitmap> })
      .createImageBitmap = vi.fn(async () => {
        throw new Error('cannot decode');
      });

    const heic = makeFile(8 * 1024 * 1024, 'image/heic', 'IMG_1234.heic');
    const out = await maybeCompressImage(heic);
    expect(out).toBe(heic); // unchanged
  });

  it('falls back to the original when compression produced no win', async () => {
    // Force toBlob to return a blob bigger than the input.
    HTMLCanvasElement.prototype.toBlob = vi.fn((callback) => {
      callback(new Blob([new Uint8Array(2 * 1024 * 1024)], { type: 'image/jpeg' }));
    });
    const file = makeFile(1.2 * 1024 * 1024);
    const out = await maybeCompressImage(file);
    expect(out).toBe(file);
  });

  it('renames the output to .jpg when converting from other formats', async () => {
    const heicLike = makeFile(3 * 1024 * 1024, 'image/jpeg', 'IMG_1234.HEIC');
    const out = await maybeCompressImage(heicLike);
    expect(out.name).toBe('IMG_1234.jpg');
    expect(out.type).toBe('image/jpeg');
  });
});

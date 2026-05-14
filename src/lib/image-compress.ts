/**
 * Adaptive image compressor — shared across every R2 upload path
 * (cashflow attachments, centre logos, employee avatars, patient
 * documents, etc.).
 *
 * Decides downscale + JPEG quality based on the input file's size,
 * then re-encodes via the Canvas API. No external dependency: vanilla
 * `createImageBitmap` + `<canvas>` + `toBlob`.
 *
 * Adaptive thresholds (no blanket rule):
 *   • <500 KB  → no compression, file already light
 *   • 0.5–2 MB → max 2400 px, quality 0.90
 *   • 2–5 MB   → max 2000 px, quality 0.85
 *   • >5 MB    → max 1800 px, quality 0.80
 *
 * Returns the input file unchanged when:
 *   • Not an image (PDFs, ZIPs, CSVs, etc. — the helper is safe to
 *     wrap around any upload path; non-images pass straight through)
 *   • Already under the floor
 *   • Browser can't decode the format (HEIC on Chrome — falls through;
 *     the original uploads as-is so iOS shooters still work)
 *   • Compression made no progress (compressed >= original)
 *   • Any error during the canvas pipeline (fail-open so uploads
 *     aren't blocked by browser quirks)
 */
export async function maybeCompressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  if (file.size < 500 * 1024) return file;

  try {
    const bitmap = await createImageBitmap(file);

    let maxDim: number;
    let quality: number;
    if (file.size > 5 * 1024 * 1024) {
      maxDim = 1800;
      quality = 0.80;
    } else if (file.size > 2 * 1024 * 1024) {
      maxDim = 2000;
      quality = 0.85;
    } else {
      maxDim = 2400;
      quality = 0.90;
    }

    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();

    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    );
    if (!blob || blob.size >= file.size) return file;

    // Rename to `.jpg` since the bytes are now JPEG regardless of the
    // input format (covers HEIC/PNG/WebP → JPEG conversions).
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    });
  } catch {
    // HEIC on Chrome, ancient browsers, OOM on giant files —
    // anything goes wrong, just upload the original.
    return file;
  }
}

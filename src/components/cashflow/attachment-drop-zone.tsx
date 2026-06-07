import { useEffect, useRef, useState } from 'react';
import { FileText, Image as ImageIcon, UploadCloud, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { maybeCompressImage } from '@/lib/image-compress';
import { toast } from '@/lib/toast';
import { safeHref } from '@/lib/url';

/**
 * Multi-file drop-zone for the cash-flow forms (Payments + Transfers).
 * Each file uploads to R2 immediately via whichever endpoint the caller
 * wires in (`upload` prop); the form keeps the returned IDs and submits
 * them alongside the entity payload when the user saves.
 *
 * Caps enforced client-side AND server-side (the SPA cap is a UX
 * shortcut; the backend FormRequest is the source of truth):
 *   - 10 MB per file
 *   - PDF / JPG / PNG / HEIC / WEBP only
 *
 * Domain-agnostic by design — the component knows nothing about
 * payments vs transfers vs anything else; the parent passes the
 * domain-specific `upload` + `remove` handlers. Same dedup-by-SHA,
 * same compression, same drag/preview behaviour for both call sites.
 */

export type AttachmentDropZoneItem = {
  id: number;
  file_name: string;
  mime_type: string;
  file_size: number;
  sha256: string;
  uploaded_at?: string;
  /** A 15-min signed URL the server bakes in at upload time. Used for
   *  previews; refetch via the domain's signed-url endpoint once it
   *  expires. */
  signed_url?: string;
};

type Props = {
  value: AttachmentDropZoneItem[];
  onChange: (next: AttachmentDropZoneItem[]) => void;
  /** Upload a single file. Caller wires this to the domain endpoint
   *  (e.g. `uploadExpenseAttachment(file, expenseId)` or
   *  `uploadMovementAttachment(file)`). The returned item is appended
   *  to `value` on success. */
  upload: (file: File) => Promise<AttachmentDropZoneItem>;
  /** Soft-delete an attachment by id. Caller wires the domain endpoint. */
  remove: (id: number) => Promise<void>;
  disabled?: boolean;
  maxFiles?: number;
};

const MAX_BYTES_PER_FILE = 10 * 1024 * 1024;
// Upper bound BEFORE compression so we don't try to decode something
// insane into memory. iPhone HEIC photos cap around 5 MB; raw camera
// shots can hit 15-25 MB. 30 MB is comfortable headroom for both,
// well clear of the backend's 10 MB post-compression cap.
const PRE_COMPRESS_HARD_CAP = 30 * 1024 * 1024;
const DEFAULT_MAX_FILES = 10;
const ACCEPT_ATTR = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp';
const ACCEPT_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
  'image/webp',
]);

type Uploading = { tempId: string; name: string; size: number; error?: string };

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function isImage(mime: string): boolean {
  return mime.startsWith('image/');
}

/**
 * Hash a File's bytes to lowercase hex SHA-256 using the browser's
 * SubtleCrypto API. Throws on environments that don't expose
 * `crypto.subtle` (very old browsers); callers fall back to letting
 * the backend dedup. Cost is roughly 50–100ms for a 10MB file on
 * modern hardware — acceptable for the drop-handler.
 */
async function sha256Hex(file: File): Promise<string> {
  if (!('crypto' in window) || !window.crypto.subtle) {
    throw new Error('SubtleCrypto unavailable');
  }
  const buf = await file.arrayBuffer();
  const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function AttachmentDropZone({
  value,
  onChange,
  upload,
  remove,
  disabled,
  maxFiles = DEFAULT_MAX_FILES,
}: Props) {
  const [uploading, setUploading] = useState<Uploading[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const remaining = Math.max(0, maxFiles - value.length - uploading.length);
  const inputDisabled = disabled || remaining <= 0;

  // Drop the dragging state on unmount/disabled flip so we never leave
  // a stale "drag-over" border behind.
  useEffect(() => {
    if (disabled) setIsDragging(false);
  }, [disabled]);

  const handleFiles = async (files: FileList | File[]) => {
    if (inputDisabled) return;
    const arr = Array.from(files).slice(0, remaining);
    // Seed the dedup set with every attachment already in the form
    // (whether bound earlier or uploaded in this same session). As we
    // iterate the drop, we add each new SHA so file 7 of a 10-file
    // drop can't match file 3 either. This complements the backend's
    // SHA dedup — same-payment dups never reach the server.
    const seenShas = new Set(value.map((a) => a.sha256));
    let nextValue = value;
    for (const file of arr) {
      if (!ACCEPT_MIME.has(file.type)) {
        toast.error(`"${file.name}" — unsupported type.`);
        continue;
      }
      // Pre-compression hard cap. Lets users drop oversized phone
      // photos (15-25 MB) and rely on compression to bring them under
      // the backend's 10 MB limit.
      if (file.size > PRE_COMPRESS_HARD_CAP) {
        toast.error(`"${file.name}" — file is too large to process (over 30 MB).`);
        continue;
      }
      // Hash the ORIGINAL bytes so dropping the same source file
      // twice gets caught even if compression isn't bit-deterministic.
      let sha: string;
      try {
        sha = await sha256Hex(file);
      } catch {
        // SubtleCrypto unavailable (very old browsers) — fall through to
        // upload and let the backend's dedup do its job.
        sha = '';
      }
      if (sha && seenShas.has(sha)) {
        toast.error(`"${file.name}" — already attached to this payment.`);
        continue;
      }

      // Adaptive image compression — only when meaningful (helper
      // skips PDFs, small files, undecodable formats, and any failures).
      let toUpload: File = file;
      try {
        toUpload = await maybeCompressImage(file);
      } catch {
        toUpload = file;
      }
      if (toUpload.size > MAX_BYTES_PER_FILE) {
        toast.error(
          `"${file.name}" — still over 10 MB after compression (${formatBytes(toUpload.size)}). Try a lower-resolution photo.`,
        );
        continue;
      }
      // Toast when compression saved meaningful bandwidth — under 30%
      // savings isn't worth a notification, but a 5 MB → 800 KB win is.
      if (toUpload !== file && toUpload.size < file.size * 0.7) {
        toast.info(
          `Compressed "${file.name}": ${formatBytes(file.size)} → ${formatBytes(toUpload.size)}`,
        );
      }

      const tempId = `${toUpload.name}:${toUpload.size}:${Math.random()}`;
      setUploading((curr) => [...curr, { tempId, name: toUpload.name, size: toUpload.size }]);
      try {
        const resp = await upload(toUpload);
        // Append the new attachment to the controlled list.
        nextValue = [...nextValue, { ...resp }];
        onChange(nextValue);
        if (resp.sha256) seenShas.add(resp.sha256);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        setUploading((curr) =>
          curr.map((u) => (u.tempId === tempId ? { ...u, error: msg } : u)),
        );
        toast.error(`"${file.name}" — ${msg}`);
        continue;
      } finally {
        setUploading((curr) => curr.filter((u) => u.tempId !== tempId));
      }
    }
    // Always reset the input so picking the same file again re-fires.
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemove = async (id: number) => {
    if (disabled) return;
    // Optimistic remove — the parent's onChange wipes it from the list
    // before the network call returns. Re-add on failure.
    const removed = value.find((a) => a.id === id);
    onChange(value.filter((a) => a.id !== id));
    try {
      await remove(id);
    } catch (err) {
      if (removed) onChange([...value]);
      const msg = err instanceof Error ? err.message : 'Could not remove';
      toast.error(msg);
    }
  };

  return (
    <div className="space-y-2">
      {/* Drop-zone target. Compact single-row layout so the form stays
          short — icon + label + meta line on one axis instead of stacked
          vertically. Hover/drag still get a clear cyan accent. */}
      <label
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!inputDisabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        className={cn(
          'flex items-center gap-2.5 rounded-lg border-2 border-dashed px-3 py-2.5 transition-colors',
          inputDisabled
            ? 'cursor-not-allowed border-hairline opacity-60'
            : 'cursor-pointer',
          !inputDisabled && isDragging
            ? 'border-accent-cyan bg-accent-cyan/10 ring-2 ring-accent-cyan/30'
            : !inputDisabled
              ? 'border-accent-cyan/40 bg-accent-cyan/[0.03] hover:border-accent-cyan hover:bg-accent-cyan/5'
              : '',
        )}
      >
        <UploadCloud
          className={cn(
            'size-4 shrink-0 transition-colors',
            isDragging ? 'text-accent-cyan' : 'text-accent-cyan/80',
          )}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="text-12p5 font-medium text-fg">
            {inputDisabled && remaining <= 0
              ? `Maximum ${maxFiles} files reached`
              : 'Drop files here, or click to browse'}
          </div>
          <div className="text-11 text-fg-subtle">
            PDF, JPG, PNG, HEIC, WEBP · up to 10 MB each · {remaining} slot{remaining === 1 ? '' : 's'} left
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          disabled={inputDisabled}
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
          className="sr-only"
        />
      </label>

      {/* In-flight uploads */}
      {uploading.length > 0 && (
        <ul className="space-y-1">
          {uploading.map((u) => (
            <li
              key={u.tempId}
              className="flex items-center gap-2 rounded-md bg-surface/40 px-2.5 py-1.5 text-12 text-fg-muted ring-1 ring-inset ring-hairline"
            >
              <UploadCloud className="size-3.5 shrink-0 animate-pulse text-accent-cyan" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              <span className="shrink-0 text-fg-subtle">{formatBytes(u.size)}</span>
              <span className="shrink-0 text-11 text-fg-subtle">Uploading…</span>
            </li>
          ))}
        </ul>
      )}

      {/* Already-uploaded attachments */}
      {value.length > 0 && (
        <ul className="space-y-1">
          {value.map((a) => (
            <li
              key={a.id}
              className="flex items-center gap-2 rounded-md bg-elevated px-2.5 py-1.5 text-12 ring-1 ring-inset ring-hairline"
            >
              {isImage(a.mime_type) && a.signed_url ? (
                <img
                  src={a.signed_url}
                  alt=""
                  className="size-7 shrink-0 rounded object-cover ring-1 ring-inset ring-hairline"
                />
              ) : isImage(a.mime_type) ? (
                <ImageIcon className="size-4 shrink-0 text-accent-cyan" aria-hidden />
              ) : (
                <FileText className="size-4 shrink-0 text-accent-cyan" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                {a.signed_url ? (
                  <a
                    href={safeHref(a.signed_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate font-medium text-fg hover:underline"
                  >
                    {a.file_name}
                  </a>
                ) : (
                  <span className="block truncate font-medium text-fg">{a.file_name}</span>
                )}
                <span className="text-11 text-fg-subtle">{formatBytes(a.file_size)}</span>
              </div>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => handleRemove(a.id)}
                  aria-label={`Remove ${a.file_name}`}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

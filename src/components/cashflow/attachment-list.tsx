import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, File as FileIcon, FileImage, FileText } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  AttachmentGalleryDialog,
  attachmentUrlQueryKey,
  type GalleryAttachment,
} from './attachment-gallery-dialog';

export type AttachmentListItem = GalleryAttachment;

/**
 * Renders uploaded (R2-backed) attachments as a vertical stack — one
 * clickable thumbnail row per file — instead of a single "N files" chip
 * that could only ever open the first file. Clicking a row opens the
 * in-app preview popup (`AttachmentGalleryDialog`) at that file, with
 * zoom and prev/next across the rest.
 *
 * Image rows warm a signed URL to show a real preview thumbnail; that
 * fetch shares the gallery's cache key, so opening the popup on a row
 * you can already see is instant. Signed URLs are short-lived (15 min),
 * so the caller passes the domain's getter
 * (`getVendorTransactionAttachmentSignedUrl`,
 * `getMovementAttachmentSignedUrl`, …) — no per-domain switch lives here.
 */
export function AttachmentList({
  attachments,
  fetchSignedUrl,
  queryKeyScope,
  className,
}: {
  attachments: AttachmentListItem[];
  fetchSignedUrl: (id: number, signal?: AbortSignal) => Promise<{ url: string }>;
  /** Cache-key scope, unique per attachment table (e.g. `'vendor'`,
   *  `'movement'`) so ids from different domains don't collide. */
  queryKeyScope: string;
  className?: string;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (attachments.length === 0) return null;
  return (
    <>
      <ul className={cn('flex w-full flex-col gap-1.5', className)}>
        {attachments.map((a, i) => (
          <li key={a.id}>
            <AttachmentRow
              attachment={a}
              fetchSignedUrl={fetchSignedUrl}
              queryKeyScope={queryKeyScope}
              onOpen={() => setOpenIndex(i)}
            />
          </li>
        ))}
      </ul>
      <AttachmentGalleryDialog
        open={openIndex !== null}
        attachments={attachments}
        initialIndex={openIndex ?? 0}
        fetchSignedUrl={fetchSignedUrl}
        queryKeyScope={queryKeyScope}
        onClose={() => setOpenIndex(null)}
      />
    </>
  );
}

function AttachmentRow({
  attachment,
  fetchSignedUrl,
  queryKeyScope,
  onOpen,
}: {
  attachment: AttachmentListItem;
  fetchSignedUrl: (id: number, signal?: AbortSignal) => Promise<{ url: string }>;
  queryKeyScope: string;
  onOpen: () => void;
}) {
  const { id, file_name, file_size, mime_type } = attachment;
  const isImage = mime_type.startsWith('image/');

  // Warm a signed URL for image rows so the row shows a real preview
  // thumbnail. Same cache key the gallery uses, so clicking opens the
  // popup with no second round-trip. Non-image rows skip this — the
  // gallery mints their URL on open.
  const thumb = useQuery({
    queryKey: attachmentUrlQueryKey(queryKeyScope, id),
    queryFn: ({ signal }) => fetchSignedUrl(id, signal),
    enabled: isImage,
    staleTime: 14 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const thumbUrl = isImage ? thumb.data?.url : undefined;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${file_name}`}
      title={file_name}
      className="group flex w-full items-center gap-2.5 rounded-md bg-surface px-2 py-1.5 text-left ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan"
    >
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded bg-elevated text-fg-subtle ring-1 ring-inset ring-hairline">
        {thumbUrl ? (
          <img src={thumbUrl} alt="" className="size-full object-cover" />
        ) : (
          <FileTypeIcon mimeType={mime_type} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium text-fg">{file_name}</span>
        <span className="block text-[11px] text-fg-subtle">{formatBytes(file_size)}</span>
      </span>
      <Eye
        className="size-3.5 shrink-0 text-fg-subtle transition-colors group-hover:text-accent-cyan"
        aria-hidden
      />
    </button>
  );
}

function FileTypeIcon({ mimeType }: { mimeType: string }) {
  if (mimeType.startsWith('image/')) return <FileImage className="size-4" aria-hidden />;
  if (mimeType === 'application/pdf') return <FileText className="size-4" aria-hidden />;
  return <FileIcon className="size-4" aria-hidden />;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

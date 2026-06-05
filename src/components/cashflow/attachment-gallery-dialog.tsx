import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Minus, Paperclip, Plus, X } from 'lucide-react';
import { getExpenseAttachmentSignedUrl } from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

/**
 * The minimal shape the gallery needs to preview a file. Every R2-backed
 * attachment table (expense / movement / vendor / staff-movement) exposes
 * these four fields, so the gallery is domain-agnostic — the caller just
 * passes the matching `fetchSignedUrl` getter.
 */
export type GalleryAttachment = {
  id: number;
  file_name: string;
  file_size: number;
  mime_type: string;
};

/** Stable react-query key for a file's signed URL. Shared by the gallery
 *  and the thumbnail rows in `AttachmentList` so the preview a row warmed
 *  up opens the popup instantly. Scoped per domain so ids from different
 *  attachment tables never collide in the cache. */
export function attachmentUrlQueryKey(scope: string, id: number) {
  return ['cashflow', 'attachment-url', scope, id] as const;
}

type SignedUrlGetter = (id: number, signal?: AbortSignal) => Promise<{ url: string }>;

interface Props {
  open: boolean;
  onClose: () => void;
  /** Uploaded attachment rows — multi-file gallery mode. */
  attachments?: GalleryAttachment[];
  /** Legacy `attachment_url` (single Google Drive link). When set, the
   *  gallery renders a single-item view backed by Drive's `/preview`
   *  iframe instead of the SHA-keyed file pipeline. Pass EITHER
   *  `attachments` or `legacyUrl`, not both. */
  legacyUrl?: string;
  /** Optional starting index — useful if the caller knows which file
   *  was clicked. Defaults to 0 (first attachment). Ignored in
   *  legacy-URL mode. */
  initialIndex?: number;
  /** Domain signed-url getter. Defaults to the expense getter so existing
   *  expense call sites keep working unchanged. */
  fetchSignedUrl?: SignedUrlGetter;
  /** Cache-key scope so different domains' attachment ids don't collide
   *  in the react-query cache. Defaults to `'expense'`. */
  queryKeyScope?: string;
}

/**
 * Converts a Google Drive share URL to its `/preview` form
 * (iframe-embeddable). Returns null when the URL isn't a recognisable
 * Drive link — callers fall back to opening it in a new tab.
 *
 *   1. `https://drive.google.com/file/d/{ID}/view`  → `…/file/d/{ID}/preview`
 *   2. `https://drive.google.com/open?id={ID}`      → `…/file/d/{ID}/preview`
 *   3. `https://docs.google.com/.../edit{...}`      → `…/preview`
 */
export function toDrivePreviewUrl(url: string): string | null {
  if (!url) return null;
  const fileMatch = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (fileMatch) {
    return `https://drive.google.com/file/d/${fileMatch[1]}/preview`;
  }
  const openMatch = url.match(/drive\.google\.com\/open\?id=([^&]+)/i);
  if (openMatch) {
    return `https://drive.google.com/file/d/${openMatch[1]}/preview`;
  }
  if (/docs\.google\.com/i.test(url)) {
    return url.replace(/\/edit.*$/, '/preview');
  }
  return null;
}

/**
 * Unified attachment previewer. Two modes:
 *
 *   • **Gallery mode** (when `attachments` is passed): renders the current
 *     attachment inline (images via `<img>`, PDFs via `<embed>`, other
 *     types fall back to a download link) and lets the user step through
 *     siblings with ← / → arrow buttons or keyboard arrows. Signed URLs
 *     are minted on demand via react-query, cached for the remainder of
 *     their 15-minute TTL so flipping back and forth doesn't burn
 *     round-trips.
 *
 *   • **Legacy-URL mode** (when `legacyUrl` is passed): renders a single-
 *     item view backed by Google Drive's `/preview` iframe. No signed URL
 *     fetching, no navigation chrome — the link is always one file. Used
 *     for legacy `expenses.attachment_url` rows that pre-date the upload
 *     pipeline.
 */
export function AttachmentGalleryDialog({
  open,
  attachments,
  legacyUrl,
  onClose,
  initialIndex = 0,
  fetchSignedUrl = getExpenseAttachmentSignedUrl,
  queryKeyScope = 'expense',
}: Props) {
  if (legacyUrl) {
    return <LegacyUrlView open={open} url={legacyUrl} onClose={onClose} />;
  }
  return (
    <GalleryView
      open={open}
      attachments={attachments ?? []}
      onClose={onClose}
      initialIndex={initialIndex}
      fetchSignedUrl={fetchSignedUrl}
      queryKeyScope={queryKeyScope}
    />
  );
}

function GalleryView({
  open,
  attachments,
  onClose,
  initialIndex,
  fetchSignedUrl,
  queryKeyScope,
}: {
  open: boolean;
  attachments: GalleryAttachment[];
  onClose: () => void;
  initialIndex: number;
  fetchSignedUrl: SignedUrlGetter;
  queryKeyScope: string;
}) {
  const [index, setIndex] = useState(initialIndex);
  // Pan + zoom state for the active image. Reset whenever the index
  // changes so a zoomed-in view on file 1 doesn't carry to file 2.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  // Drag state lives in a ref (not React state) so mousemove doesn't
  // trigger a re-render on every pixel — the transform update reads
  // the latest values directly from setPan.
  const dragRef = useRef<{ startX: number; startY: number; startPan: { x: number; y: number } } | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  // Reset the cursor on every (re)open so a stale index from a prior
  // attachments list doesn't leak through when the parent reuses us.
  useEffect(() => {
    if (open) {
      setIndex(Math.min(initialIndex, Math.max(0, attachments.length - 1)));
    }
  }, [open, attachments, initialIndex]);

  const total = attachments.length;
  const safeIndex = total === 0 ? 0 : Math.min(index, total - 1);
  const current = attachments[safeIndex];

  // Arrow-key navigation. Radix already traps focus inside the dialog
  // so the window listener only fires when this gallery is the active UI.
  useEffect(() => {
    if (!open || total <= 1) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + total) % total);
      else if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % total);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, total]);

  // Per-id key so each file's URL stays cached across prev/next nav.
  // staleTime kept just under the server's 15-min TTL.
  const signedUrlQuery = useQuery({
    queryKey: attachmentUrlQueryKey(queryKeyScope, current?.id ?? -1),
    queryFn: ({ signal }) => fetchSignedUrl(current!.id, signal),
    enabled: open && !!current,
    staleTime: 14 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Reset zoom/pan whenever the focused file changes (prev/next, dot
  // jump, dialog reopen).
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [current?.id]);

  const isImage = current?.mime_type.startsWith('image/') ?? false;
  const isPdf = current?.mime_type === 'application/pdf';

  // Wheel-to-zoom. React's synthetic wheel listener is passive by
  // default (can't preventDefault), so attach the native listener via
  // ref + addEventListener with passive:false. Otherwise the page
  // would scroll while the user is trying to zoom in.
  useEffect(() => {
    const node = previewRef.current;
    if (!node || !isImage) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => {
        const next = Math.max(1, Math.min(5, z + (e.deltaY > 0 ? -0.2 : 0.2)));
        if (next === 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };
    node.addEventListener('wheel', handler, { passive: false });
    return () => node.removeEventListener('wheel', handler);
  }, [isImage]);

  if (!current) return null;

  const url = signedUrlQuery.data?.url;

  const onMouseDown = (e: React.MouseEvent) => {
    if (!isImage || zoom <= 1) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startPan: { ...pan },
    };
  };
  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current) return;
    setPan({
      x: dragRef.current.startPan.x + (e.clientX - dragRef.current.startX),
      y: dragRef.current.startPan.y + (e.clientY - dragRef.current.startY),
    });
  };
  const endDrag = () => { dragRef.current = null; };

  const zoomIn = () => setZoom((z) => Math.min(5, z + 0.25));
  const zoomOut = () => setZoom((z) => {
    const next = Math.max(1, z - 0.25);
    if (next === 1) setPan({ x: 0, y: 0 });
    return next;
  });
  const resetZoom = () => { setZoom(1); setPan({ x: 0, y: 0 }); };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {/* hideClose: Radix's absolute X collides with our right-side
          action chips and gets chopped by the bg-black preview pane. */}
      <DialogContent
        className="w-full max-w-4xl overflow-hidden p-0"
        style={{ maxHeight: '90vh' }}
        hideClose
      >
        <DialogTitle className="sr-only">Attachment preview</DialogTitle>

        <div className="flex shrink-0 items-center gap-3 border-b border-hairline px-4 py-2.5">
          <Paperclip className="size-4 shrink-0 text-accent-cyan" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-fg">{current.file_name}</div>
            <div className="text-[11px] text-fg-subtle">
              {formatBytes(current.file_size)}
              {total > 1 && ` · ${safeIndex + 1} of ${total}`}
            </div>
          </div>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              download={current.file_name}
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-fg-muted ring-1 ring-inset ring-hairline transition-colors hover:bg-surface hover:text-accent-cyan"
              title="Open in new tab / download"
            >
              <Download className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">Download</span>
            </a>
          )}
          <CloseButton onClose={onClose} />
        </div>

        {/* Definite `height` (not min/max) so the image's
            `max-height: 100%` resolves — percent on min/max alone is
            circular and falls back to auto, causing overflow. */}
        <div
          ref={previewRef}
          className="relative flex items-center justify-center overflow-hidden bg-black"
          style={{ height: '75vh' }}
          onMouseMove={onMouseMove}
          onMouseUp={endDrag}
          onMouseLeave={endDrag}
        >
          {signedUrlQuery.isLoading || !url ? (
            <div className="py-20 text-[12px] text-white/60">Loading…</div>
          ) : signedUrlQuery.isError ? (
            <div className="px-6 py-20 text-center text-[12px] text-white/70">
              Couldn't fetch the file. Try again.
            </div>
          ) : isImage ? (
            <img
              src={url}
              alt={current.file_name}
              draggable={false}
              className="block select-none"
              style={{
                maxHeight: '100%',
                maxWidth: '100%',
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center',
                transition: dragRef.current ? 'none' : 'transform 120ms ease-out',
                cursor: zoom > 1 ? (dragRef.current ? 'grabbing' : 'grab') : 'default',
              }}
              onMouseDown={onMouseDown}
            />
          ) : isPdf ? (
            <embed
              src={url}
              type="application/pdf"
              className="block bg-white"
              style={{ height: '100%', width: '100%' }}
            />
          ) : (
            <div className="flex flex-col items-center gap-3 py-20 text-white/70">
              <FileText className="size-10" aria-hidden />
              <div className="text-[12px]">Preview not available for this file type.</div>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                download={current.file_name}
                className="text-[12px] text-accent-cyan hover:underline"
              >
                Open / download
              </a>
            </div>
          )}

          {total > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous attachment"
                onClick={() => setIndex((i) => (i - 1 + total) % total)}
                className={navBtnClass('left-2')}
              >
                <ChevronLeft className="size-5" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Next attachment"
                onClick={() => setIndex((i) => (i + 1) % total)}
                className={navBtnClass('right-2')}
              >
                <ChevronRight className="size-5" aria-hidden />
              </button>
            </>
          )}

          {/* Zoom controls — images only. Drag to pan when zoomed in;
              scroll-wheel also zooms. Sits bottom-center so it never
              overlaps the prev/next chevrons on the edges. */}
          {isImage && (
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-black/70 px-1.5 py-1 text-white shadow-lg backdrop-blur-sm">
              <button
                type="button"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={zoomOut}
                disabled={zoom <= 1}
                className="inline-flex size-6 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus className="size-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                aria-label="Reset zoom"
                title="Reset zoom"
                className="min-w-[44px] rounded-full px-1 py-0.5 text-center text-[11px] font-medium tabular-nums transition-colors hover:bg-white/15"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={zoomIn}
                disabled={zoom >= 5}
                className="inline-flex size-6 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="size-3.5" aria-hidden />
              </button>
            </div>
          )}
        </div>

        {total > 1 && (
          <div className="flex shrink-0 items-center justify-center gap-1.5 border-t border-hairline px-4 py-2">
            {attachments.map((a, i) => (
              <button
                key={a.id}
                type="button"
                aria-label={`Jump to attachment ${i + 1}`}
                onClick={() => setIndex(i)}
                className={cn(
                  'size-2 rounded-full transition-colors',
                  i === safeIndex
                    ? 'bg-accent-cyan'
                    : 'bg-hairline-strong hover:bg-fg-subtle',
                )}
              />
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LegacyUrlView({ open, url, onClose }: { open: boolean; url: string; onClose: () => void }) {
  const previewUrl = toDrivePreviewUrl(url);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="w-full max-w-4xl overflow-hidden p-0"
        style={{ maxHeight: '90vh' }}
        hideClose
      >
        <DialogTitle className="sr-only">Attachment preview</DialogTitle>

        <div className="flex shrink-0 items-center gap-3 border-b border-hairline px-4 py-2.5">
          <Paperclip className="size-4 shrink-0 text-accent-cyan" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-fg">Legacy receipt</div>
            <div className="truncate text-[11px] text-fg-subtle">{url}</div>
          </div>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-fg-muted ring-1 ring-inset ring-hairline transition-colors hover:bg-surface hover:text-accent-cyan"
            title="Open in new tab"
          >
            <ExternalLink className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">Open in Drive</span>
          </a>
          <CloseButton onClose={onClose} />
        </div>

        <div
          className="relative flex items-center justify-center overflow-hidden bg-black"
          style={{ height: '75vh' }}
        >
          {previewUrl ? (
            <iframe
              src={previewUrl}
              title="Attachment preview"
              className="block h-full w-full border-0 bg-white"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-white/70">
              <FileText className="size-10" aria-hidden />
              <div className="text-[12px]">
                This URL isn't a Google Drive link — preview unavailable.
              </div>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] text-accent-cyan hover:underline"
              >
                Open in a new tab
              </a>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      title="Close"
      className="ml-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
    >
      <X className="size-4" aria-hidden />
    </button>
  );
}

function navBtnClass(side: string): string {
  return cn(
    'absolute top-1/2 -translate-y-1/2 inline-flex size-9 items-center justify-center',
    'rounded-full bg-black/40 text-white backdrop-blur-sm transition-colors',
    'hover:bg-black/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan',
    side,
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

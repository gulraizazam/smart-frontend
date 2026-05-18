import { Paperclip } from 'lucide-react';
import { toast } from '@/lib/toast';

/**
 * Opens drop-zone (R2) attachments. Mints a fresh 15-min signed URL on
 * click — signed URLs expire fast, so baking them into every list row
 * would either return stale ones or bloat the payload. For multi-file
 * records, opens the first attachment; the count badge hints at the
 * rest (a future expansion can render a popover listing them).
 *
 * Single source of truth: the caller passes the domain's signed-url
 * getter (`getMovementAttachmentSignedUrl`,
 * `getVendorTransactionAttachmentSignedUrl`, …). No per-domain switch
 * lives here.
 */
export function AttachmentOpenButton({
  attachmentIds,
  count,
  fetchSignedUrl,
}: {
  attachmentIds: number[];
  count: number;
  fetchSignedUrl: (id: number, signal?: AbortSignal) => Promise<{ url: string }>;
}) {
  const open = async () => {
    const firstId = attachmentIds[0];
    if (firstId == null) return;
    try {
      const { url } = await fetchSignedUrl(firstId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open attachment';
      toast.error(msg);
    }
  };
  return (
    <button
      type="button"
      aria-label={count > 1 ? `Open ${count} attachments` : 'Open attachment'}
      title={count > 1 ? `${count} attachments` : 'Open attachment'}
      onClick={open}
      className="relative inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/40"
    >
      <Paperclip className="size-3.5" />
      {count > 1 && (
        <span className="absolute -right-0.5 -top-0.5 inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-accent-cyan px-1 text-[9px] font-semibold leading-none text-white">
          {count}
        </span>
      )}
    </button>
  );
}

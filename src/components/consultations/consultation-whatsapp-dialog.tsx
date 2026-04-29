import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, ExternalLink, Loader2, MessageCircle } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { consultationsApi } from '@/lib/consultations-api';
import { toast } from '@/lib/toast';
import { safePhone } from '@/lib/url';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';

/**
 * WhatsApp prefill dialog.
 *
 * Loads the rendered template + cleaned phone via
 * `GET /api/consultancy/{id}/whatsapp-data`, lets the operator tweak
 * the message (some flows want a quick personal addition), then opens
 * `whatsapp://send?phone=...&text=...` to hand off to the desktop app —
 * falling back to web.whatsapp.com if the OS ignores the protocol.
 *
 * Send is purely client-side, mirroring the Bootstrap page: we never
 * post the message back to the server. The audit trail of "did the
 * operator open WhatsApp" lives in the access log of the data fetch.
 */
interface Props {
  consultancyId: number | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationWhatsappDialog({ consultancyId, onOpenChange }: Props) {
  const open = consultancyId !== null;

  const query = useQuery({
    queryKey: ['consultations', 'whatsapp', consultancyId],
    queryFn: () => consultationsApi.whatsappData(consultancyId!),
    enabled: open,
    // Re-fetch each open — template content can change between sessions
    // and the prefilled message should always reflect the live record.
    staleTime: 0,
  });

  const [draft, setDraft] = useState('');

  // Reset draft when the loaded payload changes.
  useEffect(() => {
    if (query.data?.message !== undefined) setDraft(query.data.message);
  }, [query.data?.message]);

  const phone = query.data?.whatsapp ?? '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      toast.success('Message copied.');
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  const sendViaWhatsapp = () => {
    // Normalize and validate the phone before it flows into a URL that we
    // also assign to window.location.href — an unvalidated value with `&`
    // or a different scheme prefix could navigate the user off-origin.
    const safe = safePhone(phone);
    if (!safe) return;
    const phoneParam = encodeURIComponent(safe);
    const text = encodeURIComponent(draft);
    // Try the native protocol first; if WhatsApp Desktop is installed
    // it'll grab the handler. We don't get a callback when it fails,
    // so a short timeout falls back to web.whatsapp in a new tab.
    const appUrl = `whatsapp://send?phone=${phoneParam}&text=${text}`;
    const webUrl = `https://web.whatsapp.com/send?phone=${phoneParam}&text=${text}`;

    let opened = false;
    const t = setTimeout(() => {
      if (!opened) window.open(webUrl, '_blank', 'noopener');
    }, 600);
    window.addEventListener(
      'blur',
      () => {
        opened = true;
        clearTimeout(t);
      },
      { once: true },
    );
    window.location.href = appUrl;
  };

  const errorMsg =
    query.error instanceof ApiError
      ? query.error.message
      : query.error
        ? (query.error as Error).message
        : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onOpenChange(false)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={MessageCircle}
          title="Send WhatsApp message"
          description="Loaded from the consultancy template — edit before sending."
        />

        <div className="space-y-3 px-5 py-4">
          {query.isLoading && (
            <div className="flex items-center gap-2 text-[13px] text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20">
              {errorMsg}
            </div>
          )}

          {query.data && (
            <>
              <label className="block text-[12px] font-medium text-fg-muted">
                Phone
                <div className="mt-1 rounded-lg bg-surface px-3 py-2 text-[13px] text-fg ring-1 ring-inset ring-hairline nums-tabular">
                  +{phone}
                </div>
              </label>

              <label className="block text-[12px] font-medium text-fg-muted">
                Message
                <textarea
                  rows={8}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  className="mt-1 w-full resize-y rounded-lg bg-surface px-3 py-2 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </label>
            </>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={copy}
            disabled={!query.data || !draft.trim()}
          >
            <Copy className="size-3.5" /> Copy message
          </Button>
          <Button
            size="sm"
            onClick={sendViaWhatsapp}
            disabled={!query.data || !draft.trim() || !phone}
          >
            <ExternalLink className="size-3.5" /> Open WhatsApp
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';

/**
 * Single source of truth for the "download this filtered view as CSV"
 * action. Every cash-flow list page built its own copy of this
 * (Download icon + spinner-while-pending + `downloadBlob` + an
 * "Export failed" toast); they only differed in the export URL and the
 * label. Callers just build the URL string and drop this in.
 *
 * Pass `confirm` to gate the download behind a confirmation dialog
 * (opt-in — callers without it download in one click, unchanged).
 */
export function ExportCsvButton({
  url,
  disabled,
  className,
  label = 'Export CSV',
  confirm,
}: {
  /** Full `/api/...export?query` path; the caller serialises filters. */
  url: string;
  disabled?: boolean;
  className?: string;
  label?: string;
  /** When set, clicking opens a confirm dialog before downloading. */
  confirm?: { title?: string; description?: React.ReactNode };
}) {
  const [open, setOpen] = useState(false);
  const mut = useMutation({
    mutationFn: () => downloadBlob('GET', url),
    onError: (err) => toast.error((err as ApiError).message || 'Export failed'),
  });

  const run = () => mut.mutate(undefined, { onSuccess: () => setOpen(false) });

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className={className}
        onClick={() => (confirm ? setOpen(true) : mut.mutate())}
        disabled={disabled || mut.isPending}
      >
        {mut.isPending && !confirm ? <Spinner /> : <Download className="size-3.5" />} {label}
      </Button>

      {confirm && (
        <Dialog open={open} onOpenChange={(next) => !mut.isPending && setOpen(next)}>
          <DialogContent className="max-w-md p-0 overflow-hidden">
            <DialogHero
              icon={Download}
              title={confirm.title ?? 'Export CSV?'}
              description={
                confirm.description ??
                'Downloads the current view (with the active filters) as a CSV file.'
              }
            />
            <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setOpen(false)}
                disabled={mut.isPending}
              >
                Cancel
              </Button>
              <Button size="sm" onClick={run} disabled={mut.isPending}>
                {mut.isPending ? <Spinner /> : <Download className="size-3.5" />} Export
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

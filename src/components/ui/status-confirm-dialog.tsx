import { Power, PowerOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';

/**
 * Activate / deactivate confirm. Shared across regions, towns, cities,
 * centres (and any other list page that flips an `active` flag) so the
 * copy + tone stay consistent.
 *
 * `nextActive === 1` → activate (warning tone reads loud here, but the
 * action itself is non-destructive). `nextActive === 0` → deactivate
 * (warning tone, PowerOff icon).
 */
export function StatusConfirmDialog({
  open,
  onOpenChange,
  entity,
  name,
  nextActive,
  busy,
  errorMessage,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  /** Lower-case entity noun, e.g. "centre", "region", "city". */
  entity: string;
  name: string;
  nextActive: 0 | 1;
  busy?: boolean;
  errorMessage?: string | null;
  onConfirm: () => void;
}) {
  const activating = nextActive === 1;
  const verb = activating ? 'Activate' : 'Deactivate';
  const icon = activating ? Power : PowerOff;
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={icon}
          tone="warning"
          title={`${verb} ${entity}?`}
          description={
            <>
              <span className="font-medium text-fg">{name}</span>{' '}
              {activating
                ? 'will be available again everywhere it appears.'
                : 'will be hidden from new pickers and stop appearing in active-only lists. Existing references stay intact.'}
            </>
          }
        />
        {errorMessage && (
          <div
            role="alert"
            className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
          >
            {errorMessage}
          </div>
        )}
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button size="sm" onClick={onConfirm} disabled={busy}>
            {busy && <Spinner />}
            {verb}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

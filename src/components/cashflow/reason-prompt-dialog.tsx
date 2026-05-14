import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type LucideIcon } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';

/**
 * Tiny shared dialog for the "type a reason, click confirm" pattern used by
 * Reject and Void on expenses (and likely transfers/staff next). Centralises
 * the validation rules (5–500 chars) so callers only supply the verb.
 */
export interface ReasonPromptDialogProps {
  open: boolean;
  onClose: () => void;
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
  /** Server-side mutation. Receives the typed reason. Resolves on success. */
  mutate: (reason: string) => Promise<unknown>;
  successMessage: string;
  /** What to invalidate on success — either a single query key or a list of
   *  keys for cross-cutting mutations (e.g. void expense should refresh both
   *  the expense list AND the settings page where pool balances live). */
  invalidateKey?: readonly unknown[] | ReadonlyArray<readonly unknown[]>;
  /** Submit-button label & variant. */
  submitLabel: string;
  submitVariant?: 'primary' | 'danger';
  reasonLabel?: string;
  reasonPlaceholder?: string;
  /** Show a "blank reason allowed" note when no validation kicks in. Default 5–500. */
  minLength?: number;
  maxLength?: number;
}

export function ReasonPromptDialog({
  open,
  onClose,
  icon: Icon,
  title,
  description,
  mutate,
  successMessage,
  invalidateKey,
  submitLabel,
  submitVariant = 'danger',
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Be specific — this goes into the audit trail.',
  minLength = 5,
  maxLength = 500,
}: ReasonPromptDialogProps) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) {
      setReason('');
      setTouched(false);
    }
  }, [open]);

  const trimmed = reason.trim();
  const tooShort = trimmed.length < minLength;
  const tooLong = trimmed.length > maxLength;
  const error = touched && tooShort
    ? `Must be at least ${minLength} characters.`
    : touched && tooLong
      ? `Must be ${maxLength} characters or fewer.`
      : null;

  const mutation = useMutation({
    mutationFn: (r: string) => mutate(r),
    onSuccess: () => {
      toast.success(successMessage);
      if (invalidateKey) {
        // A single key looks like ['cashflow', 'expenses'] (entries are strings
        // or scalar IDs). A list of keys looks like [['cashflow','expenses'],
        // ['cashflow','settings']] where every entry is itself an array. We
        // disambiguate by checking the first element.
        const isListOfKeys =
          invalidateKey.length > 0 && Array.isArray(invalidateKey[0]);
        const keys = isListOfKeys
          ? (invalidateKey as ReadonlyArray<readonly unknown[]>)
          : [invalidateKey as readonly unknown[]];
        for (const k of keys) {
          qc.invalidateQueries({ queryKey: k as unknown[] });
        }
      }
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Action failed'),
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (tooShort || tooLong) return;
    mutation.mutate(trimmed);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mutation.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero icon={Icon} tone={submitVariant === 'danger' ? 'danger' : 'brand'} title={title} description={description} />
        <form onSubmit={submit} className="px-5 py-4">
          <label className="mb-1 block text-[11.5px] font-medium text-fg-muted" htmlFor="reason-prompt-input">
            {reasonLabel} <span className="text-danger" aria-hidden>*</span>
          </label>
          <textarea
            id="reason-prompt-input"
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder={reasonPlaceholder}
            className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            aria-invalid={!!error || undefined}
          />
          {error ? (
            <div role="alert" className="mt-1 text-[11px] text-danger">{error}</div>
          ) : (
            <div className="mt-1 text-[11px] text-fg-subtle">
              {trimmed.length}/{maxLength} characters
            </div>
          )}
        </form>
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            variant={submitVariant === 'danger' ? 'danger' : 'primary'}
            size="sm"
            onClick={() => submit()}
            disabled={mutation.isPending || tooShort || tooLong}
          >
            {mutation.isPending && <Spinner />} {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

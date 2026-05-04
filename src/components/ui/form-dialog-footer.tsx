import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/cn';

/**
 * Cancel + Submit footer pair used at the bottom of every form dialog.
 * Replaces the 69-place duplication of:
 *
 *   <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
 *     <Button variant="secondary" size="sm" onClick={onCancel} disabled={loading}>Cancel</Button>
 *     <Button size="sm" onClick={onSubmit} disabled={loading}>
 *       {loading && <Loader2 className="size-4 animate-spin" />}
 *       {mode === 'create' ? 'Create' : 'Save changes'}
 *     </Button>
 *   </DialogFooter>
 *
 * When `mode` is provided, the submit label is auto-derived ('Create' /
 * 'Save changes'); otherwise pass `submitLabel` explicitly. The submit
 * button is rendered as `type="button"` with an `onClick` so callers can
 * keep the existing `handleSubmit((v) => mutation.mutate(v))` pattern
 * without restructuring the form element.
 */
export interface FormDialogFooterProps {
  onCancel: () => void;
  onSubmit?: (event?: React.MouseEvent<HTMLButtonElement>) => void;
  /** Drives the submit-button label and disables the cancel during mutation. */
  isSubmitting?: boolean;
  /** Disable the submit button for reasons other than submitting (e.g. data still loading). */
  submitDisabled?: boolean;
  /**
   * Whether the form has unsaved changes. When explicitly `false`, the
   * submit button is disabled with a "No changes to save" tooltip — no
   * point in posting an idle update. Pass `formState.isDirty` from
   * react-hook-form. Leave undefined to keep the legacy always-clickable
   * behaviour (only sites that opt in get the gate).
   */
  isDirty?: boolean;
  /** Explicit submit label. Overrides the `mode`-derived default. */
  submitLabel?: React.ReactNode;
  /** Convenience: `'create'` → "Create", `'edit'` → "Save changes". */
  mode?: 'create' | 'edit';
  cancelLabel?: React.ReactNode;
  /** Variant of the submit button. Default `primary`. Use `danger` for destructive confirms. */
  submitVariant?: 'primary' | 'accent' | 'danger';
  className?: string;
}

export function FormDialogFooter({
  onCancel,
  onSubmit,
  isSubmitting,
  submitDisabled,
  isDirty,
  submitLabel,
  mode,
  cancelLabel = 'Cancel',
  submitVariant = 'primary',
  className,
}: FormDialogFooterProps) {
  const resolvedLabel =
    submitLabel ?? (mode === 'create' ? 'Create' : mode === 'edit' ? 'Save changes' : 'Submit');
  const noChanges = isDirty === false;

  return (
    <DialogFooter
      className={cn('border-t border-hairline bg-surface/30 px-5 py-3', className)}
    >
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onCancel}
        disabled={isSubmitting}
      >
        {cancelLabel}
      </Button>
      <Button
        type={onSubmit ? 'button' : 'submit'}
        variant={submitVariant}
        size="sm"
        onClick={onSubmit}
        disabled={isSubmitting || submitDisabled || noChanges}
        title={noChanges ? 'No changes to save' : undefined}
      >
        {isSubmitting && <Spinner />}
        {resolvedLabel}
      </Button>
    </DialogFooter>
  );
}

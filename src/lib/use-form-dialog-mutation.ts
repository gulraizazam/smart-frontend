import { useMutation, useQueryClient, type UseMutationOptions } from '@tanstack/react-query';
import type { FieldValues, UseFormSetError } from 'react-hook-form';
import { toast } from '@/lib/toast';
import { mapApiErrors } from '@/lib/form-errors';

/**
 * Wraps `useMutation` for the canonical form-dialog flow:
 *   onSuccess → toast.success(message) → invalidate queries → close
 *   onError   → mapApiErrors(setError) → toast.error(fallback)
 *
 * Replaces the 30+ copies of the same `onSuccess` / `onError` block across
 * region-form-dialog, city-form-dialog, payment-mode-form-dialog, etc.
 *
 * The hook returns the React Query mutation object unchanged, so call
 * sites can keep using `mutation.mutate(values)`, `mutation.isPending`,
 * etc. without restructuring.
 *
 * Generics:
 *   TData    — server response type (often the resource: `City`, `Region`)
 *   TVars    — variables passed to mutate(), usually the validated form
 *              values from `handleSubmit`
 *   TFields  — the form-values shape (so `setError` is correctly typed)
 */
export interface FormDialogMutationOptions<TData, TVars, TFields extends FieldValues>
  extends Omit<
    UseMutationOptions<TData, unknown, TVars>,
    'onSuccess' | 'onError'
  > {
  /** Query keys to invalidate on success. Pass the feature key (e.g. `['regions']`) to invalidate every shape. */
  invalidateKeys?: ReadonlyArray<readonly unknown[]>;
  /** Toast message on success. Pass `null` to suppress the toast (e.g. when the parent handles it). */
  successMessage?: string | null;
  /** Toast fallback when the server doesn't supply a message. */
  errorFallback?: string;
  /** Called after success (typically closes the dialog). */
  onClose?: () => void;
  /** RHF `setError` — when provided, 422 field errors flow into the form. */
  setError?: UseFormSetError<TFields>;
  /** Optional list of fields the form actually owns. Server-side keys not in this list are dropped (still surfaced via toast). */
  fields?: ReadonlyArray<keyof TFields & string>;
  /** Extra side-effect hook on success (runs after invalidate + toast + close). */
  onSuccessExtra?: (data: TData, variables: TVars) => void;
}

export function useFormDialogMutation<
  TData,
  TVars,
  TFields extends FieldValues = FieldValues,
>(options: FormDialogMutationOptions<TData, TVars, TFields>) {
  const qc = useQueryClient();
  const {
    invalidateKeys,
    successMessage,
    errorFallback = 'Could not save',
    onClose,
    setError,
    fields,
    onSuccessExtra,
    ...rest
  } = options;

  return useMutation<TData, unknown, TVars>({
    ...rest,
    onSuccess: (data, variables) => {
      if (successMessage !== null && successMessage !== undefined) {
        toast.success(successMessage);
      }
      if (invalidateKeys) {
        for (const key of invalidateKeys) {
          qc.invalidateQueries({ queryKey: key as unknown[] });
        }
      }
      onSuccessExtra?.(data, variables);
      onClose?.();
    },
    onError: (err) => {
      const message = setError
        ? mapApiErrors(err, setError, fields)
        : err instanceof Error
          ? err.message
          : errorFallback;
      toast.error(message || errorFallback);
    },
  });
}

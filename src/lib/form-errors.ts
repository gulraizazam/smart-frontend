import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '@/lib/api';

/**
 * Map a Laravel 422 validation error onto react-hook-form field errors,
 * returning a fallback message for callers to feed into `toast.error()`.
 *
 * Replaces the 23+ copies of:
 *
 *   onError: (err) => {
 *     if (err instanceof ApiError) {
 *       for (const [field, messages] of Object.entries(err.fieldErrors)) {
 *         if (field in schema.shape) {
 *           setError(field as keyof Values, { message: messages[0] });
 *         }
 *       }
 *     }
 *     toast.error((err as ApiError).message || 'Could not save')
 *   }
 *
 * `fields` is optional: pass it (e.g. as `Object.keys(schema.shape)` or a
 * literal list) to filter out unknown server-side keys; omit it to forward
 * every field-error onto the form unconditionally. Server keys often follow
 * Laravel's dot-notation for nested arrays (e.g. `services.0.name`); RHF
 * accepts those as `Path<TFieldValues>` so they surface on array fields.
 */
export function mapApiErrors<TFieldValues extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<TFieldValues>,
  fields?: ReadonlyArray<keyof TFieldValues & string>,
): string {
  if (err instanceof ApiError) {
    const allowed = fields ? new Set<string>(fields) : null;
    for (const [field, messages] of Object.entries(err.fieldErrors)) {
      if (allowed && !allowed.has(field) && !allowed.has(field.split('.')[0])) continue;
      const first = Array.isArray(messages) ? messages[0] : undefined;
      if (typeof first === 'string' && first.length > 0) {
        setError(field as Path<TFieldValues>, { type: 'server', message: first });
      }
    }
    return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong';
}

/**
 * Standalone error-to-message helper for cases where there's no form to
 * push field errors into (delete confirms, list mutations, etc.).
 */
export function getErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof ApiError) return err.message || fallback;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

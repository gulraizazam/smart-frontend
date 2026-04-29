import { cloneElement, isValidElement, useId, type ReactElement } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/cn';

/**
 * Form field wrapper: label (with optional required asterisk) + slot for the
 * input + inline error message. Replaces the local `Field` component that
 * was copy-pasted into 30+ form dialogs.
 *
 * Accessibility wiring is automatic when `children` is a single React
 * element (the common case — one Input/Select/Switch per field):
 *   - Generates a stable `id` via `useId()` and links it to the `<Label>`'s
 *     `htmlFor`, so clicking the label focuses the input.
 *   - Sets `aria-invalid` on the input while there's an error.
 *   - Sets `aria-describedby` on the input pointing at the description and
 *     error text, so screen readers read them when the field is focused.
 *   - The required asterisk is hidden from AT (`aria-hidden`) and replaced
 *     with a visually-hidden " (required)" so the announcement is clean.
 *
 * If you pass an explicit `id` prop, it wins. If you pass a Fragment or
 * multiple elements as children, auto-wiring is skipped — wire it yourself
 * with the same `htmlFor`/id/aria-describedby pattern.
 *
 * The `description` slot covers the "small grey hint under the input" pattern
 * (e.g. payment-mode-form-dialog has it for `type` and `payment_type`).
 */
export interface FormFieldProps {
  label: string;
  error?: string;
  required?: boolean;
  description?: React.ReactNode;
  /** Override the auto-generated id (rarely needed). */
  id?: string;
  className?: string;
  children: React.ReactNode;
}

type ChildProps = {
  id?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-describedby'?: string;
};

export function FormField({
  label,
  error,
  required,
  description,
  id: idProp,
  className,
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const fieldId = idProp ?? generatedId;
  const errorId = `${fieldId}-error`;
  const descId = `${fieldId}-description`;

  const describedBy =
    [description ? descId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  const wired = isValidElement<ChildProps>(children)
    ? cloneElement(children as ReactElement<ChildProps>, {
        id: children.props.id ?? fieldId,
        'aria-invalid': error ? true : children.props['aria-invalid'],
        'aria-describedby':
          [children.props['aria-describedby'], describedBy].filter(Boolean).join(' ') || undefined,
      })
    : children;

  return (
    <div className={cn(className)}>
      <Label
        htmlFor={fieldId}
        className="mb-1 block text-[11.5px] font-medium text-fg-muted"
      >
        {label}
        {required && (
          <>
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        )}
      </Label>
      {wired}
      {description && (
        <div id={descId} className="mt-1 text-[11px] text-fg-subtle">
          {description}
        </div>
      )}
      {error && (
        <div id={errorId} role="alert" className="mt-1 text-[11px] text-danger">
          {error}
        </div>
      )}
    </div>
  );
}

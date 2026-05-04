import { forwardRef, useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

/**
 * Change password — single-call JSON flow.
 *
 *   PATCH /api/users/{id}/password   { password, password_confirmation }
 *
 * Replaces a previous two-step dance against the legacy Blade endpoint
 * (GET an HTML modal, scrape an `encrypt($user->id)` hidden input,
 * PATCH /api/users/password with the encrypted id). The encryption was
 * never a security boundary — server-side `findByAccountId` is what
 * keeps cross-tenant edits out — so pinning the user id in the URL
 * path is equivalent and removes the SPA's HTML scrape entirely.
 *
 * Client-side password rules mirror Laravel's Password::min(8)->mixedCase()
 * ->numbers()->symbols(). UX note: we don't gate submit on confirmation
 * match — just flag it — because the server message is clearer.
 */

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

const schema = z
  .object({
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(PASSWORD_REGEX, 'Needs upper, lower, digit, and one symbol'),
    password_confirmation: z.string().min(1, 'Please retype the password'),
  })
  .refine((v) => v.password === v.password_confirmation, {
    message: "Passwords don't match",
    path: ['password_confirmation'],
  });

type Values = z.infer<typeof schema>;

interface UserPasswordDialogProps {
  userId: number;
  userName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserPasswordDialog({
  userId,
  userName,
  open,
  onOpenChange,
}: UserPasswordDialogProps) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', password_confirmation: '' },
  });

  useEffect(() => {
    if (open) reset({ password: '', password_confirmation: '' });
  }, [open, reset]);

  const submit = useMutation({
    mutationFn: (values: Values) =>
      api.patch(`/api/users/${userId}/password`, {
        password: values.password,
        password_confirmation: values.password_confirmation,
      }),
    onSuccess: () => {
      toast.success('Password changed');
      onOpenChange(false);
    },
    onError: (err) => {
      // Always surface the server message — 422s from this backend often
      // arrive with a flat `errors` array, so the field-level fallback
      // wouldn't catch them. The toast is the reliable channel.
      toast.error((err as Error).message || 'Could not change password');
    },
  });

  const onSubmit = async (values: Values) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field === 'password' || field === 'password_confirmation') {
            setError(field, { message: messages[0] });
          }
        }
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={KeyRound}
            title="Change password"
            description={<>Set a new password for <span className="font-medium text-fg">{userName}</span>.</>}
          />

          <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-3" noValidate>
            {submit.error && !(submit.error instanceof ApiError && submit.error.status === 422) && (
              <div
                role="alert"
                className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
              >
                {(submit.error as Error).message}
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-[11.5px]">New password</Label>
              <PasswordInput
                {...register('password')}
                autoComplete="new-password"
                className="h-9"
              />
              {errors.password && (
                <p role="alert" className="text-[11px] text-danger">
                  {errors.password.message}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-[11.5px]">Confirm password</Label>
              <PasswordInput
                {...register('password_confirmation')}
                autoComplete="new-password"
                className="h-9"
              />
              {errors.password_confirmation && (
                <p role="alert" className="text-[11px] text-danger">
                  {errors.password_confirmation.message}
                </p>
              )}
            </div>
            <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting || !isDirty}>
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                Save password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
  );
}

/**
 * Password input with a trailing eye toggle. Each instance owns its own
 * visibility state so a user can reveal the "New password" field without
 * exposing the confirmation (and vice versa). The toggle intentionally
 * sits inside the input's ring — clicking it never steals focus from the
 * field below, thanks to `onMouseDown preventDefault`.
 */
const PasswordInput = forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>
>(({ className, ...props }, ref) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        ref={ref}
        type={visible ? 'text' : 'password'}
        className={cn(
          'flex h-10 w-full rounded-lg bg-elevated pl-3 pr-10 py-2 text-sm text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-0',
          'disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
      <button
        type="button"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 inline-flex w-9 items-center justify-center rounded-r-lg text-fg-subtle transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
});
PasswordInput.displayName = 'PasswordInput';


import { forwardRef, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { api, ApiError, AUTH_MODE, tokenStore } from '@/lib/api';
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
 * Change password — two-step flow forced by the legacy endpoint contract:
 *
 *   1. GET  /api/users/password/{id}  → returns the legacy modal **HTML**
 *      with a hidden <input name="id" value="{{ encrypt($user->id) }}">.
 *      We fetch that HTML and scrape the encrypted id.
 *   2. PATCH /api/users/password       { id, password, password_confirmation }
 *      Server decrypts the id (DecryptException → 500 with a generic msg)
 *      and updates the password.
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

  // Step 1 — fetch the legacy blade modal and scrape the encrypted id.
  const idQuery = useQuery({
    queryKey: ['users', 'encrypted-id', userId],
    queryFn: () => fetchEncryptedId(userId),
    enabled: open,
    staleTime: 30_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', password_confirmation: '' },
  });

  useEffect(() => {
    if (open) reset({ password: '', password_confirmation: '' });
  }, [open, reset]);

  const submit = useMutation({
    mutationFn: async (values: Values) => {
      if (!idQuery.data) throw new Error('Could not resolve the user — try again.');
      return api.patch('/api/users/password', {
        id: idQuery.data,
        password: values.password,
        password_confirmation: values.password_confirmation,
      });
    },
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

          {idQuery.isLoading ? (
            <div className="flex items-center justify-center px-5 py-6 text-fg-muted text-[13px]">
              <Loader2 className="size-4 animate-spin mr-2" /> Preparing…
            </div>
          ) : idQuery.error ? (
            <div role="alert" className="mx-5 my-4 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(idQuery.error as Error).message}
            </div>
          ) : (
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
                <Button type="submit" size="sm" disabled={isSubmitting || !idQuery.data}>
                  {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                  Save password
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
  );
}

/**
 * Hit the legacy modal endpoint and pull the encrypted id out of the
 * returned blade markup. The endpoint does not accept Accept: application/json
 * — it hard-returns a view — so we ask for text and regex-match.
 */
async function fetchEncryptedId(userId: number): Promise<string> {
  const base = import.meta.env.VITE_API_BASE_URL ?? '';
  const headers: Record<string, string> = { Accept: 'text/html' };
  if (AUTH_MODE === 'bearer') {
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${base}/api/users/password/${userId}`, {
    method: 'GET',
    credentials: AUTH_MODE === 'cookie' ? 'include' : 'same-origin',
    headers,
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error("You don't have permission to change this password.");
  }
  if (res.status === 404) {
    throw new Error('User not found.');
  }
  if (!res.ok) {
    throw new Error(`Failed to load password form (HTTP ${res.status}).`);
  }

  const html = await res.text();
  const match = html.match(/name=["']id["']\s+value=["']([^"']+)["']/i);
  if (!match) {
    throw new Error('Server did not return an encrypted user id.');
  }
  return match[1];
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


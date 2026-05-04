import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const schema = z.object({
  email: z.string().email('Enter a valid email'),
});

type FormValues = z.infer<typeof schema>;

/**
 * Forgot-password screen — single email field, mail goes out, success
 * state confirms send. The backend's `/api/password/email` endpoint
 * always returns 200 regardless of whether the email matches an
 * account, so we never confirm or deny the email's existence — that
 * would let an attacker enumerate active accounts. The success copy
 * is phrased "if an account exists" to match.
 */
export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  });

  const submit = useMutation({
    mutationFn: (values: FormValues) =>
      api.post('/api/password/email', { email: values.email }),
    onSuccess: (_data, values) => setSentTo(values.email),
  });

  const onSubmit = async (values: FormValues) => {
    try {
      await submit.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field === 'email') {
            setError('email', { message: messages[0] });
          }
        }
      }
    }
  };

  return (
    <div className="grid h-full grid-cols-1 lg:grid-cols-2">
      <BrandPanel />

      <main className="flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <Link
            to="/login"
            className="mb-6 inline-flex items-center gap-1 text-[12px] font-medium text-fg-muted hover:text-fg"
          >
            <ArrowLeft className="size-3.5" /> Back to sign in
          </Link>

          {sentTo ? (
            <SentPanel email={sentTo} />
          ) : (
            <>
              <h2 className="text-xl font-semibold tracking-tight">Forgot your password?</h2>
              <p className="mt-1 text-[13px] text-fg-muted">
                Enter your email and we&rsquo;ll send a reset link.
              </p>

              <form className="mt-8 space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? 'email-err' : undefined}
                    {...register('email')}
                  />
                  {errors.email && (
                    <p id="email-err" role="alert" className="text-[12px] text-danger">
                      {errors.email.message}
                    </p>
                  )}
                </div>

                <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
                  {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                  {isSubmitting ? 'Sending…' : 'Send reset link'}
                </Button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function SentPanel({ email }: { email: string }) {
  return (
    <div>
      <div className="mb-3 inline-flex size-10 items-center justify-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-5" />
      </div>
      <h2 className="text-xl font-semibold tracking-tight">Check your email</h2>
      <p className="mt-1 text-[13px] text-fg-muted">
        If an account exists for <span className="font-medium text-fg">{email}</span>, we&rsquo;ve
        sent a password reset link. It expires in 60&nbsp;minutes.
      </p>
      <p className="mt-4 text-[12px] text-fg-subtle">
        Didn&rsquo;t see it? Check your spam folder, or wait a minute and try again.
      </p>
    </div>
  );
}

function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-brand-gradient text-fg-on-dark lg:flex lg:flex-col lg:justify-between lg:p-10">
      <div className="flex items-center gap-2">
        <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-brand-blue to-accent-cyan text-sm font-bold text-white">
          C
        </div>
        <span className="text-base font-semibold tracking-tight">Cutera Aesthetics</span>
      </div>

      <div className="space-y-5">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-accent-cyan ring-1 ring-inset ring-white/10">
          <Mail className="size-3" /> Reset by email
        </div>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight">
          We&rsquo;ll get you<br />back in.
        </h1>
        <p className="max-w-md text-[14px] leading-relaxed text-white/65">
          Enter your email and we&rsquo;ll send a single-use link to set a new
          password. Links expire after one hour.
        </p>
      </div>

      <div className="text-[12px] text-white/40">
        © {new Date().getFullYear()} Cutera Aesthetics — internal use only.
      </div>

      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-accent-cyan/20 blur-3xl"
      />
    </aside>
  );
}

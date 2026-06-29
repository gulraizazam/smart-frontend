import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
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
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-brand-gradient px-4 py-12">
      <div className="relative w-full max-w-[420px]">
        {/* Smart Aesthetics wordmark */}
        <div className="mb-8 flex justify-center">
          <img src="/logo.svg" alt="Smart Aesthetics" className="h-14 w-auto" />
        </div>

        <div className="rounded-2xl border border-white/10 bg-elevated/80 p-7 shadow-xl backdrop-blur-sm sm:px-6 sm:py-8">
          <Link
            to="/login"
            className="mb-6 inline-flex items-center gap-1 text-12 font-medium text-fg-muted hover:text-fg"
          >
            <ArrowLeft className="size-3.5" /> Back to sign in
          </Link>

          {sentTo ? (
            <SentPanel email={sentTo} />
          ) : (
            <>
              <h2 className="text-xl font-semibold tracking-tight text-fg">Forgot your password?</h2>
              <p className="mt-1 text-13 text-fg-muted">
                Enter your email and we&rsquo;ll send a single-use reset link. Links expire after one
                hour.
              </p>

              <form className="mt-7 space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    className="bg-transparent ring-white/10 focus-visible:ring-accent-cyan"
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? 'email-err' : undefined}
                    {...register('email')}
                  />
                  {errors.email && (
                    <p id="email-err" role="alert" className="text-12 text-danger">
                      {errors.email.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="accent"
                  size="lg"
                  className="w-full"
                  disabled={isSubmitting}
                >
                  {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                  {isSubmitting ? 'Sending…' : 'Send reset link'}
                </Button>
              </form>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-12 text-fg-subtle">
          Trouble signing in? Contact your administrator.
        </p>
      </div>
    </div>
  );
}

function SentPanel({ email }: { email: string }) {
  return (
    <div>
      <div className="mb-3 inline-flex size-10 items-center justify-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-5" />
      </div>
      <h2 className="text-xl font-semibold tracking-tight text-fg">Check your email</h2>
      <p className="mt-1 text-13 text-fg-muted">
        If an account exists for <span className="font-medium text-fg">{email}</span>, we&rsquo;ve
        sent a password reset link. It expires in 60&nbsp;minutes.
      </p>
      <p className="mt-4 text-12 text-fg-subtle">
        Didn&rsquo;t see it? Check your spam folder, or wait a minute and try again.
      </p>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Clock, Eye, EyeOff, Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TurnstileChallenge } from '@/components/auth/turnstile';

const schema = z.object({
  email: z.string().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

type FormValues = z.infer<typeof schema>;

type LockoutState = {
  kind: 'throttle' | 'account';
  /** Absolute epoch-ms at which the user can retry. */
  retryAt: number;
};

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [lockout, setLockout] = useState<LockoutState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [captcha, setCaptcha] = useState<{ siteKey: string; token: string | null } | null>(null);
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/';

  // Tick the clock once per second while a lockout is active so the
  // countdown re-renders. Cleared as soon as the retry window elapses so
  // we're not churning state when idle.
  useEffect(() => {
    if (!lockout) return;
    const id = window.setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (next >= lockout.retryAt) {
        setLockout(null);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockout]);

  const secondsLeft = lockout ? Math.max(0, Math.ceil((lockout.retryAt - now) / 1000)) : 0;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  // Hooks below this point (useCallback) MUST run on every render — the
  // re-render that flips `isAuthenticated` to true before `navigate()` fires
  // would otherwise hit the early return and skip them, causing React's
  // "rendered fewer hooks than expected" crash.
  const handleCaptchaToken = useCallback((token: string) => {
    setCaptcha((prev) => (prev ? { ...prev, token } : prev));
  }, []);

  const handleCaptchaExpire = useCallback(() => {
    setCaptcha((prev) => (prev ? { ...prev, token: null } : prev));
  }, []);

  if (isAuthenticated) return <Navigate to={from} replace />;

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    setLockout(null);
    try {
      await login({
        ...values,
        captchaToken: captcha?.token ?? undefined,
      });
      setCaptcha(null);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        // 429 = IP/email throttle (cache-keyed, short window).
        // 423 = DB-backed per-account lockout (longer window).
        // Both carry a Retry-After header — render a live countdown
        // instead of the opaque "Too Many Attempts." default.
        if ((err.status === 429 || err.status === 423) && err.retryAfterSeconds !== null) {
          setLockout({
            kind: err.status === 423 ? 'account' : 'throttle',
            retryAt: Date.now() + err.retryAfterSeconds * 1000,
          });
          setNow(Date.now());
          return;
        }

        // Backend signalled the captcha gate has tripped for this IP.
        // Mount the Turnstile widget with the provided site key; the
        // user must solve it before the next submit will be accepted.
        const maybeCaptcha = err.errors as { captcha_required?: boolean; site_key?: string };
        if (maybeCaptcha.captcha_required && typeof maybeCaptcha.site_key === 'string') {
          setCaptcha({ siteKey: maybeCaptcha.site_key, token: null });
          setServerError('Please complete the verification below and try again.');
          return;
        }

        const fields = err.fieldErrors;
        let surfaced = false;
        for (const [name, messages] of Object.entries(fields)) {
          if (name === 'email' || name === 'password') {
            setError(name, { message: messages[0] });
            surfaced = true;
          }
        }
        if (!surfaced) setServerError(err.message);
      } else {
        setServerError('Network error. Try again.');
      }
    }
  };

  const captchaPending = captcha !== null && !captcha.token;
  const submitDisabled = isSubmitting || secondsLeft > 0 || captchaPending;

  return (
    <div className="grid h-full grid-cols-1 lg:grid-cols-2">
      {/* Brand panel — desktop only */}
      <aside className="relative hidden overflow-hidden bg-brand-gradient text-fg-on-dark lg:flex lg:flex-col lg:justify-between lg:p-10">
        <div className="flex items-center gap-2">
          <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-brand-blue to-accent-cyan text-sm font-bold text-white">
            C
          </div>
          <span className="text-base font-semibold tracking-tight">Cutera Aesthetics</span>
        </div>

        <div className="max-w-md space-y-6">
          {/* "What's new" — refresh per release, drop items as they age out. */}
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-accent-cyan ring-1 ring-inset ring-white/10">
              <Sparkles className="size-3" /> Latest release
            </div>
            <h1 className="text-2xl font-semibold leading-tight tracking-tight">
              What&rsquo;s new
            </h1>
            <ul className="space-y-2 text-[13.5px] leading-relaxed text-white/75">
              <li>
                <span className="font-medium text-white/95">Cashflow dashboard</span> &mdash; live cash position across all centres
              </li>
              <li>
                <span className="font-medium text-white/95">Reports</span> &mdash; Doctor Incentive, Upselling, Conversion, Tax
              </li>
              <li>
                <span className="font-medium text-white/95">Plans</span> &mdash; Configurable Buy/Get discount preview
              </li>
              <li>
                <span className="font-medium text-white/95">Consultations</span> &mdash; printable form &amp; invoice
              </li>
            </ul>
          </div>

          <div className="space-y-1.5 rounded-lg bg-white/5 p-4 text-[12.5px] leading-relaxed text-white/70 ring-1 ring-inset ring-white/10">
            <p>
              <span className="font-medium text-white/90">Browser:</span> Chrome or Edge work best. Bookmark this page for quick access.
            </p>
            <p>
              <span className="font-medium text-white/90">Locked out?</span> Contact your branch admin.
            </p>
          </div>
        </div>

        <div className="text-[12px] text-white/40">
          © {new Date().getFullYear()} Cutera Aesthetics — internal use only.
        </div>

        {/* Decorative gradient orb */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-accent-cyan/20 blur-3xl"
        />
      </aside>

      {/* Form panel */}
      <main className="flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2">
              <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-brand-blue to-accent-cyan text-sm font-bold text-white">
                C
              </div>
              <span className="text-base font-semibold tracking-tight">Cutera</span>
            </div>
          </div>

          <h2 className="text-xl font-semibold tracking-tight">Welcome back</h2>
          <p className="mt-1 text-[13px] text-fg-muted">Sign in to your Cutera admin account.</p>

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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link
                  to="/forgot-password"
                  className="text-[12px] font-medium text-brand-blue hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="pr-10"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'pwd-err' : undefined}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fg-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
                >
                  {showPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.password && (
                <p id="pwd-err" role="alert" className="text-[12px] text-danger">
                  {errors.password.message}
                </p>
              )}
            </div>

            {lockout && secondsLeft > 0 && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20"
              >
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  {/* Deliberately generic — we do NOT tell the user */}
                  {/* whether this is an IP throttle or a per-account */}
                  {/* lockout, so the error does not confirm whether the */}
                  {/* targeted account exists. */}
                  <div className="font-medium">Too many attempts.</div>
                  <div className="text-[12px] text-danger/80">
                    Try again in {formatCountdown(secondsLeft)}.
                  </div>
                </div>
              </div>
            )}

            {serverError && !lockout && (
              <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger ring-1 ring-inset ring-danger/20">
                {serverError}
              </div>
            )}

            {captcha && (
              <TurnstileChallenge
                siteKey={captcha.siteKey}
                onToken={handleCaptchaToken}
                onExpire={handleCaptchaExpire}
              />
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitDisabled}>
              {isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {isSubmitting
                ? 'Signing in…'
                : secondsLeft > 0
                  ? `Try again in ${formatCountdown(secondsLeft)}`
                  : 'Sign in'}
            </Button>
          </form>

          <p className="mt-8 text-center text-[12px] text-fg-subtle">
            Trouble signing in? Contact your administrator.
          </p>
        </div>
      </main>
    </div>
  );
}

function formatCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

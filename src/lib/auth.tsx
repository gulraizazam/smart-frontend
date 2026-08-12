import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AUTH_MODE, api, passportTokenStore, tokenStore } from './api';
import { clearFrecency, setFrecencyUser } from './page-frecency';

/**
 * Auth provider supporting both the legacy bearer-token mode and the
 * new Sanctum cookie mode. The mode is fixed at build time via
 * `VITE_AUTH_MODE`; see `api.ts` for the runtime resolution.
 *
 * Cookie mode:
 *   • `login()` POSTs `{ email, password, client: 'web' }` — the
 *     backend establishes a web session and does NOT issue a token.
 *   • User state hydrates from `GET /api/user` on boot; a cached
 *     `smart.user` in sessionStorage is used as the initial render
 *     value to avoid a flash of "not authenticated".
 *   • `logout()` POSTs `/api/logout` so the server invalidates the
 *     session. Idempotent — also clears local state.
 *
 * Bearer mode (legacy, default):
 *   • `login()` receives `{ …user, api_token }` and stores the token
 *     in sessionStorage. Unchanged from the original Sprint 1 flow.
 *   • Boot hydration reads from sessionStorage only — no /api/user
 *     round-trip. A bad token surfaces as a 401 on the next API call
 *     and the `auth:expired` listener clears local state.
 */

export type AuthUser = {
  id: number;
  name: string;
  email: string;
  role?: string;
  permissions?: string[];
  /**
   * Authoritative ACL-scoped centre assignment (User::toAuthPayload).
   *   null      → company-wide (all centres)
   *   [id]      → exactly one centre — every centre filter auto-selects + locks to it
   *   [a,b,...] → a regional subset
   * Absent on legacy/cached payloads predating the backend change.
   */
  assigned_centre_ids?: number[] | null;
  /** server returns the full user object — keep extras accessible without re-typing each field */
  [key: string]: unknown;
};

/**
 * `captchaToken` — optional Cloudflare Turnstile response from the
 * `LoginCaptchaGate`. Forwarded to the backend as `cf-turnstile-response`
 * only when present, so login calls that predate a challenge don't carry
 * the field and the backend treats its absence as "no captcha attempted".
 */
type LoginPayload = { email: string; password: string; captchaToken?: string };

type LoginResponse = AuthUser & { api_token?: string };

type PassportLoginResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user: AuthUser;
};

type AuthContextValue = {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isBooting: boolean;
  login: (creds: LoginPayload) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Cached user profile is read on first render of every tab so the UI
 * doesn't flash "not authenticated" before /api/user resolves. We
 * persist the cache to **both** localStorage and sessionStorage:
 *
 *   • localStorage  — shared across tabs/windows of the same origin, so
 *                     opening any SPA URL in a new tab re-hydrates
 *                     immediately instead of bouncing to /login (the
 *                     auth cookie is also same-origin so /api/user
 *                     refresh succeeds in the background).
 *   • sessionStorage — kept as a fallback so existing sessions migrating
 *                     from the old key path still warm-boot. Removed at
 *                     logout/expired alongside localStorage.
 *
 * The cache holds the **profile only** (id/name/email/role/perms) —
 * never a token. Auth credentials are server-managed (Sanctum cookie)
 * or in sessionStorage (bearer/passport) and unaffected by this.
 */
const USER_CACHE_KEY = 'smart.user';
// Legacy key: pre-rename tabs cached the user profile under this name. Read
// as fallback so a warm-boot survives the rename; clear on next write so the
// migration completes silently on the first login/refresh.
const LEGACY_USER_CACHE_KEY = 'cutera.user';

function readUserCache(): AuthUser | null {
  try {
    const raw =
      localStorage.getItem(USER_CACHE_KEY) ??
      sessionStorage.getItem(USER_CACHE_KEY) ??
      localStorage.getItem(LEGACY_USER_CACHE_KEY) ??
      sessionStorage.getItem(LEGACY_USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function writeUserCache(user: AuthUser): void {
  const json = JSON.stringify(user);
  try {
    localStorage.setItem(USER_CACHE_KEY, json);
  } catch {
    /* storage full / disabled — best effort */
  }
  try {
    sessionStorage.setItem(USER_CACHE_KEY, json);
  } catch {
    /* storage full / disabled — best effort */
  }
  // Best-effort migration: drop the legacy copies so they don't drift.
  try { localStorage.removeItem(LEGACY_USER_CACHE_KEY); } catch { /* ignore */ }
  try { sessionStorage.removeItem(LEGACY_USER_CACHE_KEY); } catch { /* ignore */ }
}

function clearUserCache(): void {
  try {
    localStorage.removeItem(USER_CACHE_KEY);
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(USER_CACHE_KEY);
  } catch {
    /* ignore */
  }
  try { localStorage.removeItem(LEGACY_USER_CACHE_KEY); } catch { /* ignore */ }
  try { sessionStorage.removeItem(LEGACY_USER_CACHE_KEY); } catch { /* ignore */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isBooting, setBooting] = useState(true);

  useEffect(() => {
    let cancelled = false;

    // Warm the UI immediately from any cached user so the first paint
    // isn't "not authenticated". The cache is trusted optimistically;
    // the server is the authority and the next API call will 401 if
    // the session/token is stale. Reads from localStorage first so a
    // new tab opened from this origin gets the cached user even
    // though sessionStorage is empty.
    const cachedUser = readUserCache();
    if (cachedUser) {
      setUser(cachedUser);
      setFrecencyUser(cachedUser.id);
    }

    const finish = () => {
      if (!cancelled) setBooting(false);
    };

    if (AUTH_MODE === 'cookie') {
      // Optimistic boot: if a cached user is already present (a returning
      // admin / a page refresh), render the app IMMEDIATELY and confirm or
      // refresh the session via /api/user in the BACKGROUND. This avoids a
      // blank "Loading…" while a slow /api/user resolves — the admin sees
      // the dashboard (with per-panel skeletons) at once. A 401 from the
      // background refresh still drops to login via the auth:expired
      // listener; a network blip leaves the cached user in place. With no
      // cached user we must confirm the session before showing anything.
      if (cachedUser) finish();

      // Cookie mode: confirm or refresh the session via /api/user.
      // A 401 here clears the cache and drops to login; any network
      // error leaves the cached user in place so transient flaps
      // don't bounce the admin to the login screen.
      api
        .get<AuthUser>('/api/user')
        .then((fresh) => {
          if (cancelled || !fresh) return;
          writeUserCache(fresh);
          setUser(fresh);
          setFrecencyUser(fresh.id);
        })
        .catch(() => {
          // /api/user failed — either 401 (clear state via
          // auth:expired listener below) or network issue (leave
          // cached user in place).
        })
        .finally(finish);
    } else {
      // Bearer / Passport: trust the cached user. A stale access token
      // surfaces as a 401 on the next real request; in passport mode
      // the api client silently refreshes via /api/v2/auth/refresh
      // before giving up and emitting auth:expired.
      finish();
    }

    const onExpired = () => {
      if (AUTH_MODE === 'bearer') tokenStore.clear();
      if (AUTH_MODE === 'passport') passportTokenStore.clear();
      clearUserCache();
      setFrecencyUser(null);
      setUser(null);
    };
    window.addEventListener('auth:expired', onExpired);

    return () => {
      cancelled = true;
      window.removeEventListener('auth:expired', onExpired);
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: !!user,
      isBooting,
      async login(creds) {
        // Split the captcha token off so it goes onto the wire under
        // the header name Cloudflare Turnstile expects
        // (`cf-turnstile-response`), not as `captchaToken`.
        const { captchaToken, ...credPart } = creds;
        const captchaField = captchaToken ? { 'cf-turnstile-response': captchaToken } : {};

        if (AUTH_MODE === 'passport') {
          const data = await api.post<PassportLoginResponse>('/api/v2/auth/login', {
            ...credPart,
            ...captchaField,
          });
          if (!data.access_token || !data.refresh_token) {
            throw new Error('Server did not return Passport tokens.');
          }
          passportTokenStore.set({
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            expiresAt: Date.now() + data.expires_in * 1000,
          });
          writeUserCache(data.user);
          setFrecencyUser(data.user.id);
          setUser(data.user);
          return;
        }

        // Bearer mode: naming the device tells the backend (AuthController::login)
        // to mint a Sanctum PAT and echo it as `api_token` on the response — the
        // idiomatic Sanctum pattern. Without device_name the backend still returns
        // 200 with the user payload but no token, and the check below throws
        // "Server did not return an auth token." (surfaced as "Network error.").
        const payload =
          AUTH_MODE === 'cookie'
            ? { ...credPart, ...captchaField, client: 'web' }
            : AUTH_MODE === 'bearer'
              ? { ...credPart, ...captchaField, device_name: 'web-spa' }
              : { ...credPart, ...captchaField };
        const data = await api.post<LoginResponse>('/api/login', payload);

        if (AUTH_MODE === 'bearer') {
          if (!data.api_token) {
            throw new Error('Server did not return an auth token.');
          }
          tokenStore.set(data.api_token);
        }

        const { api_token: _omit, ...rest } = data;
        void _omit;
        writeUserCache(rest as AuthUser);
        setFrecencyUser(rest.id);
        setUser(rest as AuthUser);
      },
      async logout() {
        // Try to tell the server first so the session (cookie mode) or
        // the current PAT (bearer mode) is invalidated. Ignore failures
        // — local cleanup must always run or the UI gets stuck.
        try {
          await api.post(AUTH_MODE === 'passport' ? '/api/v2/auth/logout' : '/api/logout');
        } catch {
          /* server-side cleanup best-effort */
        }

        if (AUTH_MODE === 'bearer') tokenStore.clear();
        if (AUTH_MODE === 'passport') passportTokenStore.clear();
        clearUserCache();
        clearFrecency();
        setFrecencyUser(null);
        setUser(null);
      },
    }),
    [user, isBooting],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}

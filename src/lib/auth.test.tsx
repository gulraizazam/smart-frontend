import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

/**
 * Optimistic boot (cookie mode): when a cached user is already present (a
 * returning admin / a page refresh), the app must render IMMEDIATELY and
 * confirm /api/user in the background — never block the whole boot on a slow
 * session check. With no cached user it still confirms before showing the app.
 */

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));

vi.mock('./api', () => ({
  AUTH_MODE: 'cookie',
  api: { get: getMock, post: vi.fn() },
  tokenStore: { clear: vi.fn(), set: vi.fn() },
  passportTokenStore: { clear: vi.fn(), set: vi.fn() },
}));
vi.mock('./page-frecency', () => ({ setFrecencyUser: vi.fn(), clearFrecency: vi.fn() }));

import { AuthProvider, useAuth } from './auth';

function Probe() {
  const { isBooting, isAuthenticated } = useAuth();
  return <div>{isBooting ? 'BOOTING' : isAuthenticated ? 'APP' : 'LOGIN'}</div>;
}

const CACHE_KEY = 'cutera.user';

afterEach(() => {
  getMock.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});

describe('AuthProvider optimistic boot (cookie mode)', () => {
  it('renders the app immediately from the cached user while /api/user is still pending', () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ id: 1, name: 'Jane', email: 'j@x.co' }));
    getMock.mockReturnValue(new Promise(() => {})); // /api/user never resolves

    render(<AuthProvider><Probe /></AuthProvider>);

    // No 10s blank "Loading…": the dashboard shows at once.
    expect(screen.getByText('APP')).toBeInTheDocument();
    // …and the session is still confirmed in the background.
    expect(getMock).toHaveBeenCalledWith('/api/user');
  });

  it('blocks (shows Loading) until /api/user resolves when there is NO cached user', () => {
    getMock.mockReturnValue(new Promise(() => {})); // pending

    render(<AuthProvider><Probe /></AuthProvider>);

    expect(screen.getByText('BOOTING')).toBeInTheDocument();
  });

  it('a background 401 (auth:expired) clears the optimistic user and drops to login', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ id: 1, name: 'Jane', email: 'j@x.co' }));
    getMock.mockReturnValue(new Promise(() => {})); // pending; drive auth:expired manually

    render(<AuthProvider><Probe /></AuthProvider>);
    expect(screen.getByText('APP')).toBeInTheDocument(); // optimistic render first

    // The api client emits auth:expired on a real background 401 — by now the
    // listener is attached, so this clears the user (the safety net holds).
    act(() => window.dispatchEvent(new Event('auth:expired')));

    await waitFor(() => expect(screen.getByText('LOGIN')).toBeInTheDocument());
  });
});

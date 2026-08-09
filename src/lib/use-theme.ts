import { useEffect, useState } from 'react';

const STORAGE_KEY = 'smart.theme';
type Theme = 'light' | 'dark';

function readInitial(): Theme {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch { /* ignore */ }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Reads and writes `data-theme` on <html>. Persists user choice to
 * localStorage. Without an explicit choice, follows OS preference via
 * the CSS `@media (prefers-color-scheme: dark)` block; setTheme() takes
 * over from that point on.
 */
export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(() => readInitial());

  // Apply on mount + whenever it changes.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const setTheme = (next: Theme) => {
    setThemeState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  };

  const toggle = () => setTheme(theme === 'dark' ? 'light' : 'dark');

  return { theme, setTheme, toggle };
}

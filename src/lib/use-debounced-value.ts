import { useEffect, useState } from 'react';

/**
 * Returns `value` after it has been stable for `delay` milliseconds —
 * the standard "wait for the user to stop typing" hook. Keystrokes within
 * the window cancel the previous timer; only the trailing edge fires.
 *
 * Usage:
 *   const debounced = useDebouncedValue(searchInput, 300);
 *   const q = useQuery({ queryKey: ['leads', 'list', debounced], … });
 *
 * Replaces the hand-rolled `useState + useEffect(setTimeout(…))` pattern
 * scattered across ~16 list/search surfaces. Default 250 ms matches the
 * historical default in this codebase; override per-site as needed.
 *
 * Note: returns the raw `value` immediately on first render — no zero-out
 * or delayed initial — so a list with a default filter doesn't double-fetch.
 */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);

  return debounced;
}

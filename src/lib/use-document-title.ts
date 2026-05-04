import { useEffect } from 'react';
import { useMatches } from 'react-router';

const APP_NAME = 'Cutera';
const SEPARATOR = ' · ';

type WithTitle = { title?: string };

function titleCase(segment: string): string {
  return segment
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Best-effort title derivation when no explicit title is provided.
 * Strips numeric ID segments so `/patients/123` reads as "Patients",
 * uses the deepest non-id segment, and title-cases hyphens.
 *   `/`                        → "Dashboard"
 *   `/patients`                → "Patients"
 *   `/patients/123`            → "Patients"
 *   `/settings/lead-sources`   → "Lead Sources"
 *   `/inventory/orders`        → "Orders"
 */
function deriveTitleFromPath(pathname: string): string {
  if (pathname === '/' || pathname === '') return 'Dashboard';
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .filter((s) => !/^\d+$/.test(s));
  const last = segments[segments.length - 1] ?? '';
  return last ? titleCase(last) : APP_NAME;
}

/**
 * Set `document.title` to reflect the current page so the browser tab
 * is meaningful — multiple SPA tabs no longer all read "Cutera Admin".
 *
 * Resolution order:
 *   1. `explicit` arg if provided (use for dynamic titles, e.g.
 *      `useDocumentTitle('Invoice #47441')` or the active patient's
 *      name on the detail page).
 *   2. `handle.title` on the deepest matched route (set via
 *      `{ path: '...', handle: { title: 'X' }, element: <Foo /> }`
 *      in the router config) — preferred for static page names.
 *   3. Derived from the URL path (kebab-case → Title Case).
 *
 * Mount once in the persistent layout (Shell) and titles update on
 * every navigation. Pages that need dynamic titles (e.g. record name
 * once data loads) can call this hook themselves with the override —
 * the latest call in the tree wins because the layout's effect runs
 * before child effects.
 */
export function useDocumentTitle(explicit?: string): void {
  const matches = useMatches();

  useEffect(() => {
    let title: string | undefined = explicit;

    if (!title) {
      for (let i = matches.length - 1; i >= 0; i--) {
        const handle = matches[i].handle as WithTitle | undefined;
        if (handle?.title) {
          title = handle.title;
          break;
        }
      }
    }

    if (!title) {
      title = deriveTitleFromPath(window.location.pathname);
    }

    document.title = `${title}${SEPARATOR}${APP_NAME}`;
  }, [matches, explicit]);
}

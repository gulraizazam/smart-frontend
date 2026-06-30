import { Suspense, useEffect, useState } from 'react';
import { Outlet } from 'react-router';
import { cn } from '@/lib/cn';
import { Toaster } from '@/components/ui/toaster';
import { useDocumentTitle } from '@/lib/use-document-title';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';

const COLLAPSED_KEY = 'cutera.sidebar.collapsed';

/* Sidebar collapse state lives here — both the fixed-position aside and
   the main content's left offset need to read it so they stay in sync.
   Previously the Sidebar owned it internally and the content area
   hard-coded 260px, which left a huge empty gutter when collapsed.

   Layout model: the Sidebar is `position: fixed` (its own scroll
   container for the menu). The shell itself does NOT create a height-
   constrained inner scroll — the body is the single vertical scroll
   container for page content. The Topbar uses `position: sticky` so it
   pins to the top of the viewport as the body scrolls. */
export function Shell() {
  // Reflect the active route in the browser tab title so multiple
  // SPA tabs are distinguishable. Pages that need dynamic titles
  // (record names, invoice numbers) call the hook themselves.
  useDocumentTitle();

  const [mobileOpen, setMobileOpen] = useState(false);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
  });

  useEffect(() => {
    try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0'); } catch { /* ignore */ }
  }, [collapsed]);

  return (
    <div className="min-h-full bg-[#1e2633]">
      <Sidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
      />

      <div
        className={cn(
          'flex min-h-full flex-col transition-[padding-left] duration-200 ease-out',
          collapsed ? 'lg:pl-[68px]' : 'lg:pl-[260px]',
        )}
      >
        <Topbar onMobileMenuOpen={() => setMobileOpen(true)} />
        <main className="flex-1">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <Toaster />
    </div>
  );
}

function RouteFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div
        className="size-6 animate-spin rounded-full border-2 border-hairline border-t-accent-cyan"
        role="status"
        aria-label="Loading"
      />
    </div>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';

type LazyMountProps = {
  children: ReactNode;
  /**
   * Classes for the placeholder spacer shown before the slot scrolls into
   * view. Use this to reserve a realistic height (e.g. `min-h-[360px]`) so
   * the lower rows actually sit below the fold — without a reserved height
   * every spacer collapses to 0px, lands inside `rootMargin`, and mounts at
   * once, defeating the deferral.
   */
  className?: string;
  /** Start mounting this far before the slot enters the viewport. */
  rootMargin?: string;
};

/**
 * Defers mounting `children` until the slot scrolls near the viewport, so
 * below-the-fold panels — and the network calls inside them — don't fire on
 * first paint. Once shown, children stay mounted (no unmount/refetch flicker
 * when scrolled back out).
 *
 * Falls back to mounting immediately where `IntersectionObserver` is
 * unavailable (jsdom unit tests, SSR), so deferral never hides content in
 * environments that can't observe visibility.
 */
export function LazyMount({ children, className, rootMargin = '200px' }: LazyMountProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true);
        }
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown, rootMargin]);

  if (shown) return <>{children}</>;
  return <div ref={ref} className={className} aria-hidden />;
}

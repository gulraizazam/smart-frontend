import { useEffect, useState } from 'react';
import { useRouteError } from 'react-router';
import { captureError } from '@/lib/monitoring';
import { isChunkLoadError, reloadForStaleChunk } from '@/lib/chunk-error';

/**
 * Route-level error element for the data router.
 *
 * Its main job: when a lazy route's chunk fails to load after a deploy (a
 * stale, hashed filename that's been removed), reload once to fetch the new
 * build — instead of dumping the user on React Router's raw developer error
 * screen. Non-chunk route errors get a friendly fallback with a manual reload.
 */
export function RouteErrorBoundary() {
  const error = useRouteError();
  const chunk = isChunkLoadError(error);
  // Assume a reload is coming for a chunk error; flip to false only if the
  // loop-guard suppresses it (then we show the manual prompt below).
  const [reloading, setReloading] = useState(chunk);

  useEffect(() => {
    if (chunk) {
      if (!reloadForStaleChunk()) setReloading(false);
      return;
    }
    captureError(error instanceof Error ? error : new Error(String(error)));
  }, [chunk, error]);

  if (chunk && reloading) {
    return (
      <div
        role="status"
        className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-2 px-6 text-center"
      >
        <p className="text-13 text-fg-subtle">Updating to the latest version…</p>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <h1 className="text-16 font-semibold text-fg">
        {chunk ? 'Update available' : 'Something went wrong'}
      </h1>
      <p className="text-13 text-fg-subtle">
        {chunk
          ? 'A newer version of the app is deployed. Reload to get the latest.'
          : 'This page hit an unexpected error. Reload to try again.'}
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-lg bg-fg px-3 py-1.5 text-13 font-medium text-elevated hover:opacity-90"
      >
        Reload
      </button>
    </div>
  );
}

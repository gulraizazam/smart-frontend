import { Component, type ErrorInfo, type ReactNode } from 'react';
import { captureError } from '@/lib/monitoring';
import { isChunkLoadError, reloadForStaleChunk } from '@/lib/chunk-error';

/**
 * Top-level error boundary. Two failure modes worth catching here:
 *
 *   1. **ChunkLoadError** — every route is `React.lazy()`-imported, so the
 *      first navigation to a route fetches its JS chunk. A network blip
 *      between the user clicking a link and the chunk arriving surfaces as
 *      a `ChunkLoadError`. React's default behavior is to unmount the
 *      whole tree to a blank screen; we'd rather offer a reload.
 *
 *   2. **Render-time crashes** in any route — generic last-resort surface
 *      so an exception doesn't take down the whole shell with no recovery
 *      affordance. Production logging hook would belong here too.
 *
 * Hand-written class because React 19 still ships error-boundary semantics
 * via class components only — no hook equivalent yet.
 */
interface State {
  error: Error | null;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // A stale-chunk error that escaped the router (e.g. a lazy import outside a
    // route) — auto-reload to the new build, same as RouteErrorBoundary.
    if (isChunkLoadError(error)) {
      reloadForStaleChunk();
      return;
    }
    // Report to Sentry (no-op until initMonitoring runs with a DSN).
    captureError(error, { componentStack: info.componentStack });
    // Local dev: the dev overlay already shows the stack, so we don't double-log.
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.error('AppErrorBoundary caught:', error);
    }
  }

  reset = () => {
    this.setState({ error: null });
  };

  reload = () => {
    window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isChunkLoad = isChunkLoadError(error);

    return (
      <div
        role="alert"
        className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center"
      >
        <h1 className="text-16 font-semibold text-fg">
          {isChunkLoad ? 'Update available' : 'Something went wrong'}
        </h1>
        <p className="text-13 text-fg-subtle">
          {isChunkLoad
            ? 'A newer version of the app is deployed. Reload to get the latest.'
            : 'The page hit an unexpected error. You can try again or reload.'}
        </p>
        <div className="flex gap-2">
          {!isChunkLoad && (
            <button
              type="button"
              onClick={this.reset}
              className="rounded-lg bg-elevated px-3 py-1.5 text-13 font-medium text-fg ring-1 ring-inset ring-hairline hover:bg-surface"
            >
              Try again
            </button>
          )}
          <button
            type="button"
            onClick={this.reload}
            className="rounded-lg bg-fg px-3 py-1.5 text-13 font-medium text-elevated hover:opacity-90"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

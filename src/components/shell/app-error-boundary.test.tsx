import { describe, it, expect, vi, beforeEach } from 'vitest';
import { type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { AppErrorBoundary } from './app-error-boundary';

const captureError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/monitoring', () => ({ captureError }));

// Spy on the reload helper but keep the real isChunkLoadError detection.
const reloadForStaleChunk = vi.hoisted(() => vi.fn());
vi.mock('@/lib/chunk-error', async (orig) => ({
  ...(await orig<typeof import('@/lib/chunk-error')>()),
  reloadForStaleChunk,
}));

const Boom = (): ReactNode => {
  throw new Error('kaboom');
};

const ChunkBoom = (): ReactNode => {
  throw new Error('Failed to fetch dynamically imported module: /assets/plans-Dm74PFMZ.js');
};

beforeEach(() => {
  captureError.mockClear();
  reloadForStaleChunk.mockClear();
});

describe('AppErrorBoundary', () => {
  it('reports a caught render error to monitoring and shows the fallback', () => {
    // React logs the caught error to console.error; silence it for a clean run.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(captureError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ componentStack: expect.anything() }),
    );
    spy.mockRestore();
  });

  it('auto-reloads (not the generic error path) when a child throws a stale-chunk error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <AppErrorBoundary>
        <ChunkBoom />
      </AppErrorBoundary>,
    );
    expect(reloadForStaleChunk).toHaveBeenCalledTimes(1);
    expect(captureError).not.toHaveBeenCalled(); // chunk path skips error reporting
    expect(screen.getByText('Update available')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('renders children unchanged when there is no error', () => {
    render(
      <AppErrorBoundary>
        <div>all good</div>
      </AppErrorBoundary>,
    );
    expect(screen.getByText('all good')).toBeInTheDocument();
    expect(captureError).not.toHaveBeenCalled();
  });
});

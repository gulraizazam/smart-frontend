import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const { useRouteErrorMock, isChunkLoadErrorMock, reloadMock } = vi.hoisted(() => ({
  useRouteErrorMock: vi.fn(),
  isChunkLoadErrorMock: vi.fn(),
  reloadMock: vi.fn(),
}));

vi.mock('react-router', () => ({ useRouteError: useRouteErrorMock }));
vi.mock('@/lib/chunk-error', () => ({
  isChunkLoadError: isChunkLoadErrorMock,
  reloadForStaleChunk: reloadMock,
}));

import { RouteErrorBoundary } from './route-error-boundary';

describe('RouteErrorBoundary', () => {
  beforeEach(() => vi.clearAllMocks());

  it('auto-reloads on a stale-chunk error and shows an updating message', () => {
    useRouteErrorMock.mockReturnValue(new Error('Failed to fetch dynamically imported module'));
    isChunkLoadErrorMock.mockReturnValue(true);
    reloadMock.mockReturnValue(true); // reload fired

    render(<RouteErrorBoundary />);

    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Updating to the latest version/)).toBeInTheDocument();
  });

  it('shows a manual reload prompt when the loop-guard suppressed the reload', () => {
    useRouteErrorMock.mockReturnValue(new Error('Failed to fetch dynamically imported module'));
    isChunkLoadErrorMock.mockReturnValue(true);
    reloadMock.mockReturnValue(false); // already reloaded recently

    render(<RouteErrorBoundary />);

    expect(screen.getByText('Update available')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('shows a generic error message on a non-chunk error without reloading', () => {
    useRouteErrorMock.mockReturnValue(new Error('boom'));
    isChunkLoadErrorMock.mockReturnValue(false);

    render(<RouteErrorBoundary />);

    expect(reloadMock).not.toHaveBeenCalled();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });
});

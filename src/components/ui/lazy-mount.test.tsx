import { render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyMount } from './lazy-mount';

/**
 * Minimal IntersectionObserver stub: jsdom doesn't implement it. Captures
 * every instance + the observed elements so a test can fire intersection
 * callbacks on demand.
 */
class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  readonly callback: IntersectionObserverCallback;
  readonly elements = new Set<Element>();

  constructor(cb: IntersectionObserverCallback) {
    this.callback = cb;
    MockIntersectionObserver.instances.push(this);
  }

  observe(el: Element) {
    this.elements.add(el);
  }

  unobserve(el: Element) {
    this.elements.delete(el);
  }

  disconnect() {
    this.elements.clear();
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  fire(isIntersecting: boolean) {
    const entries = [...this.elements].map(
      (target) => ({ isIntersecting, target }) as IntersectionObserverEntry,
    );
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

describe('LazyMount', () => {
  beforeEach(() => {
    MockIntersectionObserver.instances = [];
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders a placeholder spacer and defers children until the slot scrolls into view', () => {
    render(
      <LazyMount className="min-h-[360px]">
        <div>deferred panel</div>
      </LazyMount>,
    );

    // Before intersection: children are NOT mounted, so the network calls
    // inside them never fire on first paint.
    expect(screen.queryByText('deferred panel')).not.toBeInTheDocument();
    expect(MockIntersectionObserver.instances).toHaveLength(1);

    // Simulate the slot scrolling into view.
    act(() => {
      MockIntersectionObserver.instances[0].fire(true);
    });

    expect(screen.getByText('deferred panel')).toBeInTheDocument();
  });

  it('keeps children mounted once shown, even after scrolling back out', () => {
    render(
      <LazyMount>
        <div>deferred panel</div>
      </LazyMount>,
    );

    act(() => MockIntersectionObserver.instances[0].fire(true));
    expect(screen.getByText('deferred panel')).toBeInTheDocument();

    // Scrolling away must not unmount it (no refetch / flicker).
    act(() => MockIntersectionObserver.instances[0].fire(false));
    expect(screen.getByText('deferred panel')).toBeInTheDocument();
  });

  it('ignores non-intersecting callbacks (stays deferred)', () => {
    render(
      <LazyMount>
        <div>deferred panel</div>
      </LazyMount>,
    );

    act(() => MockIntersectionObserver.instances[0].fire(false));
    expect(screen.queryByText('deferred panel')).not.toBeInTheDocument();
  });

  it('mounts immediately when IntersectionObserver is unavailable (jsdom / SSR fallback)', () => {
    vi.stubGlobal('IntersectionObserver', undefined);

    render(
      <LazyMount>
        <div>deferred panel</div>
      </LazyMount>,
    );

    expect(screen.getByText('deferred panel')).toBeInTheDocument();
  });
});

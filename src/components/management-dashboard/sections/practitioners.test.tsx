import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { mdApi } from '@/lib/management-dashboard/api';
import { PractitionersSection } from './practitioners';

/**
 * The Practitioners tab content was removed because its `people` endpoint
 * fanned out thousands of per-doctor queries and timed out under shared-DB
 * load. The tab is kept as a placeholder. These tests pin two things:
 *   1. it renders the placeholder (so the tab isn't blank/confusing), and
 *   2. it fires ZERO dashboard queries — re-introducing the heavy load
 *      (e.g. a stray mdApi.people call) makes the test go red.
 */
describe('PractitionersSection (blanked)', () => {
  it('renders the rebuild placeholder', () => {
    render(<PractitionersSection />);
    expect(screen.getByText(/being rebuilt/i)).toBeInTheDocument();
  });

  it('fires no dashboard queries (no backend load)', () => {
    // Spy across every mdApi method — the blanked section must call none.
    const spies = (Object.keys(mdApi) as Array<keyof typeof mdApi>).map((k) =>
      vi.spyOn(mdApi, k as never),
    );
    render(<PractitionersSection />);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    // `people` no longer exists on the client at all.
    expect('people' in mdApi).toBe(false);
  });
});

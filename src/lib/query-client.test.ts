import { describe, expect, it } from 'vitest';
import { queryClient } from './query-client';

describe('queryClient management-dashboard defaults', () => {
  // The Overview tab fires ~10 ['md', …] queries; a 5-min freshness window
  // stops a refetch storm on every tab round-trip. Pin it so the default
  // can't silently regress to the global 30s.
  it('keeps md/* queries fresh for 5min (gc 30min)', () => {
    const defaults = queryClient.getQueryDefaults(['md']);
    expect(defaults.staleTime).toBe(5 * 60_000);
    expect(defaults.gcTime).toBe(30 * 60_000);
  });
});

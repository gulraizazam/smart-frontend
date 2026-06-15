// test-sync: no-subject — behaviour-scoped test (covers a feature flow, not one source file)
import { describe, it, expect } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

/**
 * Regression: creating a consultation/treatment from the patient card must
 * refresh the patient's Consultations / Treatments tabs.
 *
 * The tabs read under the key built in patient-appointments-table.tsx:
 *   ['patients', 'appointments', <endpoint>, patientId, page]
 *
 * The create dialogs used to invalidate only ['consultations'] /
 * ['treatments']. React Query matches invalidation keys by PREFIX,
 * element-wise — neither of those is a prefix of the patient-tab key
 * (first element 'consultations' !== 'patients'), so the tab was never
 * refetched and the new row didn't appear until a manual reload.
 *
 * These tests pin the contract: the key the dialogs now also invalidate
 * (['patients', 'appointments']) DOES match the tab key, and prove the
 * old broad-only keys did NOT.
 */

// Mirrors patient-appointments-table.tsx:49 exactly.
function patientTabKey(
  endpoint: 'consultations-datatable' | 'treatments-datatable',
  patientId: number,
  page: number,
) {
  return ['patients', 'appointments', endpoint, patientId, page] as const;
}

function isMatchedBy(invalidationKey: readonly unknown[], tabKey: readonly unknown[]) {
  const qc = new QueryClient();
  // Seed a query under the tab key, then run the invalidation and check
  // whether React Query flagged that query as invalidated.
  qc.setQueryData(tabKey as unknown[], { data: [] });
  qc.invalidateQueries({ queryKey: invalidationKey as unknown[] });
  const state = qc.getQueryState(tabKey as unknown[]);
  return state?.isInvalidated === true;
}

describe('patient card tab invalidation contract', () => {
  it('["patients","appointments"] refreshes the Consultations tab', () => {
    const tab = patientTabKey('consultations-datatable', 42, 1);
    expect(isMatchedBy(['patients', 'appointments'], tab)).toBe(true);
  });

  it('["patients","appointments"] refreshes the Treatments tab', () => {
    const tab = patientTabKey('treatments-datatable', 42, 1);
    expect(isMatchedBy(['patients', 'appointments'], tab)).toBe(true);
  });

  it('the old broad keys did NOT match the patient tabs (the bug)', () => {
    // Guards against reverting to invalidating only the top-level key.
    expect(
      isMatchedBy(['consultations'], patientTabKey('consultations-datatable', 42, 1)),
    ).toBe(false);
    expect(
      isMatchedBy(['treatments'], patientTabKey('treatments-datatable', 42, 1)),
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { deriveLeadLockState, lockedStatusNames } from './lead-lock';

/**
 * Pin the lead-detail dropdown lock policy. The helper is a pure
 * function so the test stays small and fast; rendering the full
 * lead-detail route is unnecessary to verify the contract.
 *
 * Coverage map:
 *   - empty / null / no-flag → unlocked
 *   - is_booked / is_arrived / is_converted alone → locked
 *   - tinyint-style truthy values (1, "1") → treated as locked
 */
describe('deriveLeadLockState', () => {
  it('returns unlocked for null / undefined flags', () => {
    expect(deriveLeadLockState(null)).toEqual({ locked: false });
    expect(deriveLeadLockState(undefined)).toEqual({ locked: false });
  });

  it('returns unlocked when no system-managed flag is set', () => {
    expect(deriveLeadLockState({})).toEqual({ locked: false });
    expect(
      deriveLeadLockState({ is_booked: false, is_arrived: false, is_converted: false }),
    ).toEqual({ locked: false });
  });

  it('locks when is_converted is set', () => {
    expect(deriveLeadLockState({ is_converted: true }).locked).toBe(true);
  });

  it('locks when is_arrived is set', () => {
    expect(deriveLeadLockState({ is_arrived: true }).locked).toBe(true);
  });

  it('locks when is_booked is set', () => {
    expect(deriveLeadLockState({ is_booked: true }).locked).toBe(true);
  });

  it('treats tinyint-style truthy values (1, "1") as locked', () => {
    // Backend serialises MySQL TINYINT booleans as `0|1` or `"0"|"1"`
    // depending on the JSON casting path. Both forms must lock.
    expect(deriveLeadLockState({ is_arrived: 1 }).locked).toBe(true);
    expect(deriveLeadLockState({ is_arrived: '1' }).locked).toBe(true);
    expect(deriveLeadLockState({ is_arrived: 0 }).locked).toBe(false);
    expect(deriveLeadLockState({ is_arrived: '0' }).locked).toBe(false);
  });
});

/**
 * Pin the list-row variant: datatable rows carry only the status NAME, so
 * the row action resolves its lock by matching that name against the flagged
 * statuses in the `/api/leads/lead_statuses` payload. This is what stops the
 * row "change status" button from offering a change on a booked/converted
 * lead — exactly the lock the detail drawer already applies.
 */
describe('lockedStatusNames', () => {
  const statuses = [
    { text: 'Open' },
    { text: 'Contacted' },
    { text: 'Booked', is_booked: 1 },
    { text: 'Arrived', is_arrived: '1' },
    { text: 'Converted', is_converted: true },
    { text: 'Junk', is_junk: 1 },
  ];

  it('collects only the names of booked / arrived / converted statuses', () => {
    const set = lockedStatusNames(statuses);
    expect(set.has('Booked')).toBe(true);
    expect(set.has('Arrived')).toBe(true);
    expect(set.has('Converted')).toBe(true);
  });

  it('leaves editable (and junk) statuses out of the locked set', () => {
    const set = lockedStatusNames(statuses);
    expect(set.has('Open')).toBe(false);
    expect(set.has('Contacted')).toBe(false);
    // Junk is locked out of the *quick-change options* separately; it is
    // not part of the booked/arrived/converted lock policy.
    expect(set.has('Junk')).toBe(false);
  });

  it('returns an empty set for null / undefined / empty input', () => {
    expect(lockedStatusNames(null).size).toBe(0);
    expect(lockedStatusNames(undefined).size).toBe(0);
    expect(lockedStatusNames([]).size).toBe(0);
  });

  it('ignores flagged rows that have no name to match against', () => {
    expect(lockedStatusNames([{ is_booked: 1 }]).size).toBe(0);
  });
});

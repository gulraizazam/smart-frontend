import { describe, expect, it } from 'vitest';
import { deriveLeadLockState } from './lead-lock';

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

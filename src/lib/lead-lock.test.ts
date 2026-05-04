import { describe, expect, it } from 'vitest';
import { deriveLeadLockState } from './lead-lock';

/**
 * Pin the lead-detail dropdown lock policy. The helper is a pure
 * function so the test stays small and fast; rendering the full
 * lead-detail route is unnecessary to verify the contract.
 *
 * Coverage map:
 *   - empty / null / no-flag → unlocked
 *   - is_booked / is_arrived / is_converted alone → locked with that
 *     stage's reason
 *   - multiple flags simultaneously → priority is converted > arrived
 *     > booked (most-specific stage wins)
 *   - tinyint-style truthy values (1, "1") → treated as locked
 */
describe('deriveLeadLockState', () => {
  it('returns unlocked for null / undefined flags', () => {
    expect(deriveLeadLockState(null)).toEqual({ locked: false, reason: null });
    expect(deriveLeadLockState(undefined)).toEqual({ locked: false, reason: null });
  });

  it('returns unlocked when no system-managed flag is set', () => {
    expect(deriveLeadLockState({})).toEqual({ locked: false, reason: null });
    expect(
      deriveLeadLockState({ is_booked: false, is_arrived: false, is_converted: false }),
    ).toEqual({ locked: false, reason: null });
  });

  it('locks with the converted reason when is_converted is set', () => {
    const result = deriveLeadLockState({ is_converted: true });
    expect(result.locked).toBe(true);
    expect(result.reason).toMatch(/converted/i);
  });

  it('locks with the arrived reason when is_arrived is set', () => {
    const result = deriveLeadLockState({ is_arrived: true });
    expect(result.locked).toBe(true);
    expect(result.reason).toMatch(/arrived/i);
  });

  it('locks with the booked reason when is_booked is set', () => {
    const result = deriveLeadLockState({ is_booked: true });
    expect(result.locked).toBe(true);
    expect(result.reason).toMatch(/booked/i);
  });

  it('prefers converted over arrived/booked when multiple flags are set', () => {
    expect(
      deriveLeadLockState({ is_converted: true, is_arrived: true, is_booked: true }).reason,
    ).toMatch(/converted/i);
  });

  it('prefers arrived over booked when both are set', () => {
    expect(deriveLeadLockState({ is_arrived: true, is_booked: true }).reason).toMatch(/arrived/i);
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

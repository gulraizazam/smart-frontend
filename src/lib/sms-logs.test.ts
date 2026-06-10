import { describe, expect, it } from 'vitest';

import { parseSmsLogRows, smsSentLabel, smsTypeLabel } from './sms-logs';

/**
 * The consultation/treatment SMS dialogs showed "No SMS activity yet" even
 * when logs existed, because the backend nests rows under `SMSLogs` (after the
 * api.ts envelope unwrap the client sees `{ SMSLogs: [...], sms_statuses }`)
 * and the old parser only handled a bare array or a `data` key. These pin all
 * three shapes so the SMSLogs case can't silently regress to empty again.
 */
describe('parseSmsLogRows', () => {
  it('reads rows nested under the SMSLogs key (the real server shape)', () => {
    const payload = {
      SMSLogs: [
        { id: 1, to: '923001234567', text: 'Your appointment is confirmed.', status: 1 },
      ],
      sms_statuses: { 1: 'Sent' },
    };

    const rows = parseSmsLogRows(payload);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.to).toBe('923001234567');
  });

  it('still accepts a bare array', () => {
    expect(parseSmsLogRows([{ id: 1 }, { id: 2 }])).toHaveLength(2);
  });

  it('still accepts a `data`-wrapped array', () => {
    expect(parseSmsLogRows({ data: [{ id: 1 }] })).toHaveLength(1);
  });

  it('returns an empty array for null / unexpected shapes', () => {
    expect(parseSmsLogRows(null)).toEqual([]);
    expect(parseSmsLogRows(undefined)).toEqual([]);
    expect(parseSmsLogRows({} as never)).toEqual([]);
  });
});

describe('smsTypeLabel', () => {
  it('maps the known log types like the backend sms_array', () => {
    expect(smsTypeLabel('sms')).toBe('1st SMS');
    expect(smsTypeLabel('2nd_sms')).toBe('2nd SMS');
    expect(smsTypeLabel('3rd_sms')).toBe('3rd SMS');
  });

  it('title-cases unknown types rather than blanking them', () => {
    expect(smsTypeLabel('inventory')).toBe('Inventory');
  });

  it('renders an em dash for a missing type', () => {
    expect(smsTypeLabel(null)).toBe('—');
  });
});

describe('smsSentLabel', () => {
  it('treats status 1 as sent, everything else as not', () => {
    expect(smsSentLabel(1)).toBe('Yes');
    expect(smsSentLabel('1')).toBe('Yes');
    expect(smsSentLabel(0)).toBe('No');
    expect(smsSentLabel(null)).toBe('No');
  });
});

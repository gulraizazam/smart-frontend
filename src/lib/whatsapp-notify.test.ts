import { describe, expect, it } from 'vitest';
import { notificationFor, unreadTitle } from './whatsapp-notify';
import type { LatestInbound } from './whatsapp-api';

const latest = (over: Partial<LatestInbound> = {}): LatestInbound => ({
  message_id: 10,
  conversation_id: 1,
  wa_id: '923001234567',
  profile_name: 'Ayesha',
  preview: 'Hello',
  ...over,
});

describe('notificationFor', () => {
  it('suppresses the alert on first load (no spam when the inbox first polls)', () => {
    expect(notificationFor(null, latest(), true)).toBeNull();
  });

  it('returns null when the latest message id is unchanged', () => {
    expect(notificationFor(10, latest({ message_id: 10 }), false)).toBeNull();
  });

  it('returns null when there is no inbound message', () => {
    expect(notificationFor(5, null, false)).toBeNull();
  });

  it('alerts with the sender title and message preview on a new message', () => {
    expect(
      notificationFor(9, latest({ message_id: 10, profile_name: 'Ayesha', preview: 'Book me in' }), false),
    ).toEqual({ title: 'Ayesha', body: 'Book me in' });
  });

  it('alerts on the very first message arriving while open (null id → new id)', () => {
    expect(notificationFor(null, latest({ message_id: 1 }), false)).not.toBeNull();
  });

  it('falls back to a generic body for caption-less media (e.g. a voice note)', () => {
    expect(notificationFor(1, latest({ message_id: 2, preview: null }), false)?.body).toBe('Sent an attachment');
  });

  it('uses the phone number as the title when there is no profile name', () => {
    expect(notificationFor(1, latest({ message_id: 2, profile_name: null }), false)?.title).toBe(
      '+923001234567',
    );
  });
});

describe('unreadTitle', () => {
  it('prefixes the count and strips any prior prefix', () => {
    expect(unreadTitle('Cutera', 3)).toBe('(3) Cutera');
    expect(unreadTitle('(2) Cutera', 5)).toBe('(5) Cutera');
    expect(unreadTitle('(2) Cutera', 0)).toBe('Cutera');
    expect(unreadTitle('Cutera', 0)).toBe('Cutera');
  });
});

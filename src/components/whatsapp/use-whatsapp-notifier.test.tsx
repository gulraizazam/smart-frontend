import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

const { unreadMock } = vi.hoisted(() => ({ unreadMock: vi.fn() }));

vi.mock('@/lib/whatsapp-api', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/whatsapp-api')>();
  return { ...actual, useWhatsappUnreadCount: () => unreadMock() };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: () => true, hasAny: () => true, list: [] }),
}));

import { useWhatsappNotifier } from './use-whatsapp-notifier';

interface MockNotificationInstance {
  title: string;
  options?: NotificationOptions;
}
const instances: MockNotificationInstance[] = [];

class MockNotification {
  static permission: NotificationPermission = 'granted';
  static requestPermission = vi.fn();
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(
    public title: string,
    public options?: NotificationOptions,
  ) {
    instances.push({ title, options });
  }
}

const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;

const signal = (count: number, messageId: number, preview = 'Hi', profile: string | null = 'Ayesha') => ({
  data: {
    count,
    latest: { message_id: messageId, conversation_id: 1, wa_id: '923001234567', profile_name: profile, preview },
  },
});

beforeEach(() => {
  vi.stubGlobal('Notification', MockNotification);
  instances.length = 0;
  document.title = 'Cutera';
});

afterEach(() => {
  vi.unstubAllGlobals();
  unreadMock.mockReset();
});

describe('useWhatsappNotifier', () => {
  it('does not notify on first load, but fires on a genuinely new inbound message', () => {
    unreadMock.mockReturnValue(signal(1, 5, 'Hi'));
    const { rerender } = renderHook(() => useWhatsappNotifier(), { wrapper });

    // First poll establishes the baseline — no alert.
    expect(instances).toHaveLength(0);

    unreadMock.mockReturnValue(signal(2, 6, 'Book me in'));
    rerender();

    expect(instances).toHaveLength(1);
    expect(instances[0].title).toBe('Ayesha');
    expect(instances[0].options?.body).toBe('Book me in');
  });

  it('keeps the tab title in sync with the unread count', () => {
    unreadMock.mockReturnValue(signal(3, 7));
    renderHook(() => useWhatsappNotifier(), { wrapper });

    expect(document.title).toBe('(3) Cutera');
  });

  it('does not re-notify when the latest message id is unchanged', () => {
    unreadMock.mockReturnValue(signal(1, 5));
    const { rerender } = renderHook(() => useWhatsappNotifier(), { wrapper });

    unreadMock.mockReturnValue(signal(1, 5));
    rerender();

    expect(instances).toHaveLength(0);
  });
});

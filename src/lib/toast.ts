/**
 * Tiny toast store. Intentionally plain — no Redux, no context, no portal
 * gymnastics — because the previous Redux-backed implementation wasn't
 * surfacing reliably across the dialog close + unmount + Radix focus
 * restore dance. A module-scoped subscribable pattern consumed via
 * `useSyncExternalStore` renders deterministically and survives Vite HMR
 * without creating a second store instance.
 *
 * Usage:
 *   import { toast } from '@/lib/toast';
 *   toast.success('User updated');
 *   toast.error('Could not save');
 */

import { useSyncExternalStore } from 'react';

export type ToastType = 'success' | 'danger' | 'warning' | 'info';

export type ToastItem = {
  id: string;
  type: ToastType;
  message: string;
  /** ms. Default 3000. */
  duration?: number;
};

type Listener = (items: ToastItem[]) => void;

// Stash the state on globalThis so Vite HMR doesn't fork it into two
// separate module instances (Toaster subscribed to one, dispatch sent to
// another → nothing renders). Legacy key checked so a hot-reload spanning
// the rename doesn't lose in-flight toasts.
const GLOBAL_KEY = '__smartToastStore__';
const LEGACY_GLOBAL_KEY = '__cuteraToastStore__';
type StoreState = { items: ToastItem[]; listeners: Set<Listener> };
const globals = globalThis as unknown as Record<string, StoreState>;
const store: StoreState =
  globals[GLOBAL_KEY] ??
  globals[LEGACY_GLOBAL_KEY] ??
  (globals[GLOBAL_KEY] = { items: [], listeners: new Set() });
// Anchor the store under the new key so subsequent module loads find it there.
globals[GLOBAL_KEY] = store;

function emit() {
  for (const listener of store.listeners) listener(store.items);
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function push(partial: Omit<ToastItem, 'id'>): string {
  const item: ToastItem = { id: randomId(), ...partial };
  store.items = [...store.items, item];
  // Cap queue so a failure cascade can't blow out the viewport.
  if (store.items.length > 6) store.items = store.items.slice(-6);
  emit();
  return item.id;
}

function dismiss(id: string): void {
  const next = store.items.filter((t) => t.id !== id);
  if (next.length === store.items.length) return;
  store.items = next;
  emit();
}

function clear(): void {
  if (store.items.length === 0) return;
  store.items = [];
  emit();
}

export const toast = {
  show: push,
  success(message: string, duration?: number) {
    return push({ type: 'success', message, duration });
  },
  error(message: string, duration?: number) {
    return push({ type: 'danger', message, duration });
  },
  warning(message: string, duration?: number) {
    return push({ type: 'warning', message, duration });
  },
  info(message: string, duration?: number) {
    return push({ type: 'info', message, duration });
  },
  dismiss,
  clear,
};

/** Subscribe to toast changes — used by the `<Toaster />` component. */
export function useToasts(): ToastItem[] {
  return useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    () => store.items,
    () => store.items,
  );
}

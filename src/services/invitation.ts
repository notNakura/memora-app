// The invitation of a section (RF-04): what its QR and its link say, and the link that was opened, which waits until the
// person is inside. It is kept on the phone because creating an account takes them to their email.
import { useSyncExternalStore } from 'react';
import { API_URL } from './api/client';
import { secureItem } from './secureItem';

/** The server this application was built with, port included: a link of any other place is not of Memora. */
const SERVER = API_URL.replace(/^https?:\/\//i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LINK = new RegExp(`^(?:memora://|(?:https?://)?${SERVER}/)u/([2-9A-HJ-NP-Z]{6})/?(?:[?#].*)?$`, 'i');
/** Whatever starts like an invitation, even with a wrong code: there is no screen with that address. */
const STARTS_LIKE_ONE = new RegExp(`^(?:memora://|https?://${SERVER}/)u(?:/|$)`, 'i');

/** Code of the section, or null when it is not an invitation of Memora. */
export const invitationCode = (text: string): string | null => LINK.exec(text.trim())?.[1].toUpperCase() ?? null;
export const isInvitation = (url: string) => STARTS_LIKE_ONE.test(url);

const KEPT_FOR_MS = 24 * 60 * 60 * 1000;
const item = secureItem('memora.pendingInvitation');

let pending: string | null = null;
/** Something was opened or used since the start, so what the phone kept is old. */
let isKnown = false;
const listeners = new Set<() => void>();
const change = (code: string | null) => {
  pending = code;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function keepInvitation(code: string, now = Date.now()) {
  isKnown = true;
  change(code);
  void item.set(JSON.stringify({ code, at: now })).catch(() => undefined);
}

export function forgetInvitation() {
  isKnown = true;
  change(null);
  void item.clear().catch(() => undefined);
}

/** The one opened before the application closed, for a day. */
export async function recoverInvitation(now = Date.now()): Promise<void> {
  try {
    const kept = await item.get();
    if (!kept || isKnown) return;
    const { code, at } = JSON.parse(kept) as { code: string; at: number };
    if (now - at < KEPT_FOR_MS) change(code);
    else await item.clear();
  } catch {
    // It cannot be read: the person opens the link again.
  }
}

export const usePendingInvitation = () => useSyncExternalStore(subscribe, () => pending, () => null);

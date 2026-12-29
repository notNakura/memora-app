// What the form (19) tells Mazos (17) when it closes. It travels in the route, so Mazos opens in Mis mazos and says it.
import type { Href } from 'expo-router';
import type { DeckRole } from './deckList';

const NOTICES = {
  published: 'Tu mazo quedó publicado.',
  /** Only for the person, who did not publish it. */
  private: 'Tu mazo quedó guardado. Solo tú lo ves.',
  queued: 'Aún no pudimos publicar tu mazo. Quedó guardado en este teléfono y se publicará solo cuando haya conexión.',
  queuedPrivate: 'Tu mazo quedó guardado en este teléfono. Se guardará también en tu cuenta cuando haya conexión, y entonces podrás usarlo.',
  draft: 'Tu borrador quedó guardado en este teléfono. No se publica hasta que lo pidas.',
  deleted: 'Tu mazo quedó eliminado.',
};
export type SavedDeck = keyof typeof NOTICES;

/** `at` tells one save from the next with the same result. */
export const savedDeckHref = (role: DeckRole, saved: SavedDeck) => `/${role}/decks?saved=${saved}&at=${Date.now()}` as Href;

export type SavedNotice = { saved: SavedDeck; notice: string; at: string };

export function savedDeck({ saved, at }: { saved?: string; at?: string }): SavedNotice | null {
  return saved && at && Object.hasOwn(NOTICES, saved) ? { saved: saved as SavedDeck, notice: NOTICES[saved as SavedDeck], at } : null;
}

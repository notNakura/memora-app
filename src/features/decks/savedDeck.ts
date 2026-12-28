// What the form (19) tells Mazos (17) when it closes. It travels in the route, so Mazos opens in Míos and says it.
import type { Href } from 'expo-router';
import type { DeckRole } from './deckList';

const NOTICES = {
  published: 'Tu mazo quedó publicado.',
  deleted: 'Tu mazo quedó eliminado.',
};
export type SavedDeck = keyof typeof NOTICES;

/** `at` tells one save from the next with the same result. */
export const savedDeckHref = (role: DeckRole, saved: SavedDeck) => `/${role}/decks?saved=${saved}&at=${Date.now()}` as Href;

export function savedDeck({ saved, at }: { saved?: string; at?: string }): { notice: string; at: string } | null {
  return saved && at && Object.hasOwn(NOTICES, saved) ? { notice: NOTICES[saved as SavedDeck], at } : null;
}

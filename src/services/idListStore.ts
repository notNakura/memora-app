// Ids this phone remembers of each person, which the server does not store.
import { secureItem } from './secureItem';

/** expo-secure-store asks for values under 2 KB. */
const MAX_IDS = 200;

export function idListStore(name: string) {
  const itemOf = (userId: number) => secureItem(`memora.${name}.${userId}`);
  const get = async (userId: number): Promise<number[]> => ((await itemOf(userId).get()) ?? '').split(',').map(Number).filter((id) => id > 0);
  return {
    get,
    /** False when they were all there. */
    add: async (userId: number, ...added: number[]): Promise<boolean> => {
      const ids = await get(userId);
      const missing = added.filter((id) => !ids.includes(id));
      if (!missing.length) return false;
      await itemOf(userId).set([...ids, ...missing].slice(-MAX_IDS).join(','));
      return true;
    },
  };
}

/**
 * Units whose "Unidad dominada" (16) was already shown, so it appears once per unit even if a card is forgotten and mastered
 * again. The badge cannot tell: it is one per person and does not say which unit it was.
 */
export const masteredUnitsStore = idListStore('masteredUnits');

/** Decks whose diagnostic (8) was skipped to start the review: the next reviews do not offer it again. */
export const skippedDiagnosticsStore = idListStore('skippedDiagnostics');

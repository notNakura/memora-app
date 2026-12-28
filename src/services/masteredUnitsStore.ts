// Units whose "Unidad dominada" (16) this phone already showed to each person, so it appears once per unit even if a
// card is forgotten and mastered again. The badge cannot tell: it is one per person and does not say which unit it was.
import { secureItem } from './secureItem';

/** expo-secure-store asks for values under 2 KB. */
const MAX_UNITS = 200;

const itemOf = (userId: number) => secureItem(`memora.masteredUnits.${userId}`);

export const masteredUnitsStore = {
  get: async (userId: number): Promise<number[]> => ((await itemOf(userId).get()) ?? '').split(',').map(Number).filter((id) => id > 0),
  /** False when it was already there. */
  add: async (userId: number, unitId: number): Promise<boolean> => {
    const units = await masteredUnitsStore.get(userId);
    if (units.includes(unitId)) return false;
    await itemOf(userId).set([...units, unitId].slice(-MAX_UNITS).join(','));
    return true;
  },
};

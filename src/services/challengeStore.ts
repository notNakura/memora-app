// What a Reto de dominio needs to go on later and the server does not store: its cards in order and the time already
// used in the question on screen. Also when the person left the proposal for later. Kept per person on this phone.
import { secureItem } from './secureItem';

export type ChallengeRun = {
  id: string;
  cards: number[];
  /** The question that was on screen when it was paused, and the extra time asked for in it. */
  paused?: { cardId: number; usedMs: number; extraSec: number };
};
export type ChallengeMemo = { run?: ChallengeRun; postponedAt?: string };

const itemOf = (userId: number) => secureItem(`memora.challenge.${userId}`);

export const challengeStore = {
  /** Empty when there is nothing or it cannot be read: only a proposal or a paused challenge is lost. */
  get: async (userId: number): Promise<ChallengeMemo> => {
    try {
      return (JSON.parse((await itemOf(userId).get()) ?? '{}') as ChallengeMemo | null) ?? {};
    } catch {
      return {};
    }
  },
  set: (userId: number, memo: ChallengeMemo): Promise<void> => itemOf(userId).set(JSON.stringify(memo)),
};

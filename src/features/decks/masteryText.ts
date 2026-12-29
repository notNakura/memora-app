// How the mastery of a deck is told. The percentage alone looks like nothing was done until a card is mastered, which
// takes weeks, so it goes with the cards on their way (docs/05_logica_fsrs.md).
import type { DeckSummary } from './deckList';

/** The rule of `mastered`, for the person. */
export const MASTERY_HELP = 'Una tarjeta está dominada cuando la recordarás más de 21 días y la respondes más rápido que tu promedio.';

export function masteryText({ mastery, inReview, learning }: Pick<DeckSummary, 'mastery' | 'inReview' | 'learning'>): string {
  if (mastery === null) return 'Aún sin repasar';
  const parts = [`${mastery} % dominado`, ...(inReview ? [`${inReview} en repaso`] : []), ...(learning ? [`${learning} aprendiendo`] : [])];
  // Narrow in Hoy: a line ends between two parts, not inside one.
  return parts.map((part) => part.replaceAll(' ', '\u00a0')).join(' · ');
}

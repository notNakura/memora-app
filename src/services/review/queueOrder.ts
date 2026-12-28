// Pure rules of the daily queue (docs/05_logica_fsrs.md, "Cola del día"): order, interleaving and locked units.

export type QueueTopic = { subjectId: number; unitId: number | null };

/** Share of a unit's cards that must be mastered to open the next one (assessment.min_mastery's default). */
export const UNIT_MASTERY = 0.8;
/** How many places a card may move forward to alternate topics, so the riskiest cards still come first. */
export const INTERLEAVE_WINDOW = 10;

/**
 * Alternates subjects and, inside a subject, units: each step takes, among the next `window` cards, the one whose
 * subject (then unit) was used longest ago; on a tie, the first. Stops after `limit` cards.
 */
export function interleave<T extends QueueTopic>(cards: T[], { window = INTERLEAVE_WINDOW, limit = cards.length } = {}): T[] {
  const pending = [...cards];
  const result: T[] = [];
  const subjectUse = new Map<number, number>();
  const unitUse = new Map<number | null, number>();
  while (pending.length && result.length < limit) {
    let pick = 0;
    let best = [Infinity, Infinity];
    for (let i = 0; i < Math.min(window, pending.length); i++) {
      const subject = subjectUse.get(pending[i].subjectId) ?? -1;
      const unit = unitUse.get(pending[i].unitId) ?? -1;
      if (subject < best[0] || (subject === best[0] && unit < best[1])) {
        pick = i;
        best = [subject, unit];
      }
    }
    const [card] = pending.splice(pick, 1);
    subjectUse.set(card.subjectId, result.length);
    unitUse.set(card.unitId, result.length);
    result.push(card);
  }
  return result;
}

export type UnitCard = QueueTopic & { unitNumber: number | null; mastered: boolean };

/**
 * Units whose previous unit is not mastered yet and that have no unit_unlock. "Previous" is the closest lower-numbered
 * unit of the subject with cards in the student's decks: a unit without cards cannot be mastered, so it is skipped.
 */
export function lockedUnits(cards: UnitCard[], unlocked: ReadonlySet<number>): Set<number> {
  const subjects = new Map<number, Map<number, { unitId: number; total: number; mastered: number }>>();
  for (const { subjectId, unitId, unitNumber, mastered } of cards) {
    if (unitId === null || unitNumber === null) continue;
    let units = subjects.get(subjectId);
    if (!units) subjects.set(subjectId, (units = new Map()));
    let unit = units.get(unitNumber);
    if (!unit) units.set(unitNumber, (unit = { unitId, total: 0, mastered: 0 }));
    unit.total += 1;
    if (mastered) unit.mastered += 1;
  }
  const locked = new Set<number>();
  for (const units of subjects.values()) {
    const ordered = [...units].sort(([a], [b]) => a - b).map(([, unit]) => unit);
    ordered.slice(1).forEach((unit, i) => {
      const previous = ordered[i];
      if (previous.mastered / previous.total < UNIT_MASTERY && !unlocked.has(unit.unitId)) locked.add(unit.unitId);
    });
  }
  return locked;
}

// "Unidad N bloqueada hasta dominar la Unidad M" (RF-22). Which units are locked comes from the daily queue, the only
// place with that rule; this file only finds the number of the unit that has to be mastered first.
import { getDailyQueue } from '../../services/review/dailyQueue';
import type { SyncDatabase } from '../../services/sync/database';

export type LockedUnit = {
  unitId: number;
  number: number;
  /** Unit to master first: the closest previous one with cards in the decks the student studies. */
  previous: number;
};

type Row = { deck_id: number; unit_id: number; number: number; previous: number | null };

const UNITS_OF_DECKS = `
WITH studied AS (
  SELECT deck_id FROM deck WHERE author_id = ? AND NOT is_deleted
  UNION
  SELECT d.deck_id FROM deck d WHERE NOT d.is_deleted AND NOT d.is_hidden AND d.deck_id IN (
    SELECT deck_id FROM deck_subscription WHERE student_id = ?
    UNION
    SELECT da.deck_id FROM deck_assignment da
      JOIN enrollment e ON e.section_id = da.section_id AND e.student_id = ? AND e.status = 'active')
),
studied_unit AS (
  SELECT DISTINCT c.deck_id, u.unit_id, u.subject_id, u.number
    FROM card c JOIN unit u ON u.unit_id = c.unit_id
   WHERE c.is_active AND c.deck_id IN (SELECT deck_id FROM studied)
)
SELECT x.deck_id, x.unit_id, x.number,
       (SELECT MAX(p.number) FROM studied_unit p WHERE p.subject_id = x.subject_id AND p.number < x.number) AS previous
  FROM studied_unit x ORDER BY x.deck_id, x.number`;

/** Locked units of each deck the student studies, in order; decks without any are left out. */
export async function readLockedUnits(db: SyncDatabase, studentId: number, now: Date): Promise<Map<number, LockedUnit[]>> {
  const locked = new Set((await getDailyQueue(db, { studentId, now })).lockedUnitIds);
  const byDeck = new Map<number, LockedUnit[]>();
  if (locked.size === 0) return byDeck;
  const rows = await db.getAllAsync<Row>(UNITS_OF_DECKS, [studentId, studentId, studentId]);
  for (const { deck_id, unit_id, number, previous } of rows) {
    if (previous === null || !locked.has(unit_id)) continue;
    byDeck.set(deck_id, [...(byDeck.get(deck_id) ?? []), { unitId: unit_id, number, previous }]);
  }
  return byDeck;
}

// Cards of a free practice (CU-20, docs/05_logica_fsrs.md, "Práctica libre"): due or not, and also of a locked unit.
import { STUDY_CARDS_FROM } from '../../services/review/dailyQueue';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';

/** `unit`: a unit_id, 'none' for the cards without a unit, or 'all'. */
export type PracticeScope = { studentId: number; deckId: number; unit: number | 'none' | 'all' };

/** Waits for a download that is being written. The same cards as the daily queue, so the server accepts their answers. */
export const readPracticeCards = (db: SyncDatabase, { studentId, deckId, unit }: PracticeScope): Promise<number[]> =>
  runExclusive(db, async () => {
    const ofUnit = unit === 'all' ? '' : unit === 'none' ? 'AND c.unit_id IS NULL' : 'AND c.unit_id = ?';
    const rows = await db.getAllAsync<{ card_id: number }>(
      `SELECT c.card_id ${STUDY_CARDS_FROM} AND c.deck_id = ? ${ofUnit} ORDER BY c.card_id`,
      [studentId, studentId, studentId, studentId, deckId, ...(typeof unit === 'number' ? [unit] : [])],
    );
    return rows.map((r) => r.card_id);
  });

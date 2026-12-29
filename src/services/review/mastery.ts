// What the student has mastered, over the same cards as the daily queue (docs/05_logica_fsrs.md, "Insignias"): a unit
// is mastered with all its cards, not with the 80 % that opens the next one.
import { runExclusive, type SyncDatabase } from '../sync/database';
import { STUDY_CARDS_FROM } from './dailyQueue';

/** Cards of one unit in all the decks the student studies, together; `unitId` is null for the cards without a unit. */
export type UnitCards = {
  /** Null for the personal decks, all together; then `subjectCode` too. */
  institutionId: number | null;
  unitId: number | null;
  unitNumber: number | null;
  subjectCode: string | null;
  total: number;
  mastered: number;
  review: number;
  learning: number;
  /** Reviewed since the date asked for. */
  recent: number;
};

/** Every unit with cards, in every institution of the student and in their personal decks. Suspended ones do not count. */
export const readStudiedUnits = (db: SyncDatabase, studentId: number, recentSince: Date): Promise<UnitCards[]> =>
  db.getAllAsync<UnitCards>(
    `SELECT a.institution_id AS institutionId, c.unit_id AS unitId, u.number AS unitNumber, s.code AS subjectCode,
            COUNT(*) AS total,
            SUM(cs.status IS 'mastered') AS mastered, SUM(cs.status IS 'review') AS review, SUM(cs.status IS 'learning') AS learning,
            COUNT(CASE WHEN datetime(cs.last_review_at) >= datetime(?) THEN 1 END) AS recent
     ${STUDY_CARDS_FROM}
      GROUP BY a.institution_id, c.unit_id
      ORDER BY s.code, u.number`,
    [recentSince.toISOString(), studentId, studentId, studentId, studentId],
  );

export const isMastered = ({ unitId, total, mastered }: Pick<UnitCards, 'unitId' | 'total' | 'mastered'>) =>
  unitId !== null && total > 0 && mastered === total;

export type MasteredUnit = {
  unitId: number;
  number: number;
  subjectCode: string;
  total: number;
  /** Unit of the subject to go on with: the next one that is not mastered, else a previous one; null without any. */
  nextNumber: number | null;
};

/** The unit of the card when all its cards are mastered now, else null. Waits for a pull that is being written. */
export async function readMasteredUnit(db: SyncDatabase, studentId: number, cardId: number): Promise<MasteredUnit | null> {
  const units = await runExclusive(db, () =>
    db.getAllAsync<{ unitId: number; number: number; subjectCode: string; total: number; mastered: number; isOfCard: number }>(
      `SELECT c.unit_id AS unitId, u.number, s.code AS subjectCode, COUNT(*) AS total, SUM(cs.status IS 'mastered') AS mastered,
              MAX(c.card_id = ?) AS isOfCard
       ${STUDY_CARDS_FROM}
         AND u.subject_id = (SELECT own.subject_id FROM card x JOIN unit own ON own.unit_id = x.unit_id WHERE x.card_id = ?)
        GROUP BY c.unit_id ORDER BY u.number`,
      [cardId, studentId, studentId, studentId, studentId, cardId],
    ),
  );
  const unit = units.find((u) => u.isOfCard);
  if (!unit || !isMastered(unit)) return null;
  const pending = units.filter((u) => !isMastered(u));
  const next = pending.find((u) => u.number > unit.number) ?? pending[0];
  return { unitId: unit.unitId, number: unit.number, subjectCode: unit.subjectCode, total: unit.total, nextNumber: next?.number ?? null };
}

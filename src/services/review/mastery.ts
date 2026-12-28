// What the student has mastered, over the same cards as the daily queue (docs/05_logica_fsrs.md, "Insignias"): a unit
// is mastered with all its cards, not with the 80 % that opens the next one.
import type { SyncDatabase } from '../sync/database';
import { STUDY_CARDS_FROM } from './dailyQueue';

/** Cards of one unit in all the decks the student studies, together; `unitId` is null for the cards without a unit. */
export type UnitCards = {
  institutionId: number;
  unitId: number | null;
  unitNumber: number | null;
  subjectCode: string;
  total: number;
  mastered: number;
  review: number;
  learning: number;
  /** Reviewed since the date asked for. */
  recent: number;
};

/** Every unit with cards, in every institution of the student. Suspended ones do not count. */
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

// Sections of the teacher where a deck is or can be assigned (CU-08), read from the phone.
import type { Assignment } from '../../services/api/teacher';
import { type SyncDatabase, withForeignKeysOff } from '../../services/sync/database';

export type SectionOfDeck = {
  sectionId: number;
  /** With the term: two terms can have a "Sección 1". */
  name: string;
  isAssigned: boolean;
  /** YYYY-MM-DD, also when it is past. */
  examDate: string | null;
};

type Keys = { userId: number; subjectId: number; deckId: number };

export async function readSectionsOfDeck(db: SyncDatabase, { userId, subjectId, deckId }: Keys): Promise<SectionOfDeck[]> {
  const rows = await db.getAllAsync<Omit<SectionOfDeck, 'isAssigned'> & { isAssigned: number }>(
    `WITH me (user_id, subject_id, deck_id) AS (VALUES (?, ?, ?))
     SELECT s.section_id AS sectionId, s.name || COALESCE(' · ' || t.name, '') AS name,
            da.deck_id IS NOT NULL AS isAssigned, substr(da.exam_date, 1, 10) AS examDate
       FROM me JOIN section s ON s.teacher_id = me.user_id AND s.subject_id = me.subject_id AND NOT s.is_archived
       LEFT JOIN academic_term t ON t.term_id = s.term_id
       LEFT JOIN deck_assignment da ON da.section_id = s.section_id AND da.deck_id = me.deck_id
      ORDER BY t.starts_on DESC, s.name`,
    [userId, subjectId, deckId],
  );
  return rows.map((row) => ({ ...row, isAssigned: Boolean(row.isAssigned) }));
}

/** What the server just confirmed, without waiting for the next sync. The deck itself may still not be on the phone. */
export const saveAssignment = (db: SyncDatabase, { deckId, sectionId, assignedAt, examDate }: Assignment) =>
  withForeignKeysOff(db, () =>
    db.runAsync(
      `INSERT INTO deck_assignment (deck_id, section_id, assigned_at, exam_date) VALUES (?, ?, ?, ?)
       ON CONFLICT(deck_id, section_id) DO UPDATE SET exam_date = excluded.exam_date`,
      [deckId, sectionId, assignedAt, examDate],
    ),
  );

export const dropAssignment = (db: SyncDatabase, { deckId, sectionId }: Pick<Assignment, 'deckId' | 'sectionId'>) =>
  withForeignKeysOff(db, () => db.runAsync('DELETE FROM deck_assignment WHERE deck_id = ? AND section_id = ?', [deckId, sectionId]));

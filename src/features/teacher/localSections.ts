// What screens 24 and 28 read from the phone, because the server does not send it.
import type { SyncDatabase } from '../../services/sync/database';

export type ArchivedTerm = { name: string; isClosed: boolean };

/** The latest term with archived sections of the teacher in the institution. Closing a term archives them (CU-28). */
export async function readArchivedTerm(db: SyncDatabase, userId: number, institutionId: number): Promise<ArchivedTerm | null> {
  const row = await db.getFirstAsync<{ name: string; status: string }>(
    `SELECT t.name, t.status FROM section s JOIN academic_term t ON t.term_id = s.term_id
      WHERE s.teacher_id = ? AND s.is_archived AND t.institution_id = ? ORDER BY t.starts_on DESC, t.term_id DESC LIMIT 1`,
    [userId, institutionId],
  );
  return row && { name: row.name, isClosed: row.status === 'closed' };
}

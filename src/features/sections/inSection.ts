import type { SyncDatabase } from '../../services/sync/database';

const IN_SECTION = `SELECT 1 FROM enrollment e JOIN section s ON s.section_id = e.section_id
  WHERE e.student_id = ? AND e.status = 'active' AND NOT s.is_archived LIMIT 1`;

/** The student is in some section that is not archived, in any institution. */
export const isInSection = async (db: SyncDatabase, userId: number) => (await db.getFirstAsync(IN_SECTION, [userId])) !== null;

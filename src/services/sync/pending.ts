// What one account still has to send. Several accounts can use the same phone, so the queue is always read by owner.
import type { SyncDatabase } from './database';
import { UPLOAD_TABLES } from './tables';

/** `unsent` leaves out what the server rejected, which is not sent again. Drafts (deck, card) are not counted. */
export async function countPending(db: SyncDatabase, userId: number): Promise<{ total: number; unsent: number }> {
  const row = await db.getFirstAsync<{ total: number; rejected: number }>(
    `SELECT COUNT(*) AS total, COUNT(rejected_reason) AS rejected FROM pending_change
      WHERE user_id = ? AND table_name IN (${UPLOAD_TABLES.map(() => '?').join(', ')})`,
    [userId, ...UPLOAD_TABLES],
  );
  return { total: row?.total ?? 0, unsent: (row?.total ?? 0) - (row?.rejected ?? 0) };
}

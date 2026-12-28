// What one account still has to send. Several accounts can use the same phone, so the queue is always read by owner.
import type { SyncDatabase } from './database';
import { countDraftsToPublish } from './deckDrafts';
import { UPLOAD_TABLES } from './tables';

/**
 * `total` has no drafts of decks. `unsent` is what a sync would still send: without what the server rejected, and with the
 * drafts the person asked to publish.
 */
export async function countPending(db: SyncDatabase, userId: number): Promise<{ total: number; unsent: number }> {
  const row = await db.getFirstAsync<{ total: number; rejected: number }>(
    `SELECT COUNT(*) AS total, COUNT(rejected_reason) AS rejected FROM pending_change
      WHERE user_id = ? AND table_name IN (${UPLOAD_TABLES.map(() => '?').join(', ')})`,
    [userId, ...UPLOAD_TABLES],
  );
  const { total, rejected } = row ?? { total: 0, rejected: 0 };
  return { total, unsent: total - rejected + (await countDraftsToPublish(db, userId)) };
}

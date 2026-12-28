// What one account still has to send. Several accounts can use the same phone, so the queue is always read by owner.
import type { SyncDatabase } from './database';
import { countDraftsToPublish } from './deckDrafts';
import { UPLOAD_TABLES } from './tables';

export type PendingRow = { change_id: number; table_name: string; record_id: string; operation: string; payload_json: string };

/** SQL over pending_change p: an answer or the end of an attempt whose start is not waiting, so the server has it. */
export const OF_SENT_ATTEMPT = `((p.table_name = 'answer' OR (p.table_name = 'attempt' AND p.operation = 'update'))
  AND NOT EXISTS (SELECT 1 FROM pending_change s WHERE s.table_name = 'attempt' AND s.operation = 'insert' AND s.record_id =
    CASE p.table_name WHEN 'answer' THEN substr(p.record_id, 1, instr(p.record_id, ':') - 1) ELSE p.record_id END))`;
/** SQL: those of a suspended institution are kept, and sent when it comes back. */
const IS_HELD = `(${OF_SENT_ATTEMPT} AND EXISTS (SELECT 1 FROM institution i WHERE i.institution_id = p.institution_id AND i.status = 'suspended'))`;

/** What a sync sends of these tables, in order: neither what the server rejected nor what is held. */
export const readUnsent = (db: SyncDatabase, userId: number, tables: readonly string[] = UPLOAD_TABLES): Promise<PendingRow[]> =>
  db.getAllAsync<PendingRow>(
    `SELECT p.change_id, p.table_name, p.record_id, p.operation, p.payload_json FROM pending_change p
      WHERE p.user_id = ? AND p.rejected_reason IS NULL AND p.table_name IN (${tables.map(() => '?').join(', ')}) AND NOT ${IS_HELD}
      ORDER BY p.change_id`,
    [userId, ...tables],
  );

export const hasHeld = async (db: SyncDatabase, userId: number): Promise<boolean> =>
  (await db.getFirstAsync(`SELECT 1 FROM pending_change p WHERE p.user_id = ? AND p.rejected_reason IS NULL AND ${IS_HELD}`, [userId])) !== null;

/**
 * `total` has no drafts of decks. `unsent` is what a sync would still send: without what the server rejected, and with the
 * drafts the person asked to publish.
 */
export async function countPending(db: SyncDatabase, userId: number): Promise<{ total: number; reviews: number; unsent: number }> {
  const row = await db.getFirstAsync<{ total: number; reviews: number | null; rejected: number }>(
    `SELECT COUNT(*) AS total, SUM(table_name = 'review_log') AS reviews, COUNT(rejected_reason) AS rejected FROM pending_change
      WHERE user_id = ? AND table_name IN (${UPLOAD_TABLES.map(() => '?').join(', ')})`,
    [userId, ...UPLOAD_TABLES],
  );
  const { total, reviews, rejected } = row ?? { total: 0, reviews: 0, rejected: 0 };
  return { total, reviews: reviews ?? 0, unsent: total - rejected + (await countDraftsToPublish(db, userId)) };
}

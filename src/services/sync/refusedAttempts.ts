// Attempts that do not count, because the server refused them or another phone presented that attempt first.
import type { SyncDatabase } from './database';

/** SQL: why the server refused the attempt `id` (a column); null when it did not. */
export const refusalOf = (id: string) => `(SELECT p.rejected_reason FROM pending_change p WHERE p.table_name = 'attempt'
  AND p.operation = 'insert' AND p.record_id = ${id} AND p.rejected_reason IS NOT NULL)`;

/** Deletes an attempt with its answers and what was queued of them. */
export async function discardAttempt(db: SyncDatabase, attemptId: string) {
  await db.runAsync(
    "DELETE FROM pending_change WHERE (table_name = 'attempt' AND record_id = ?) OR (table_name = 'answer' AND record_id LIKE ?)",
    [attemptId, `${attemptId}:%`],
  );
  await db.runAsync('DELETE FROM answer WHERE attempt_id = ?', [attemptId]);
  await db.runAsync('DELETE FROM attempt WHERE attempt_id = ?', [attemptId]);
}

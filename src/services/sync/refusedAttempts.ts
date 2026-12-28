// Attempts that do not count, because the server refused them or another phone presented that attempt first.
import type { SyncDatabase } from './database';

/** SQL: why the server refused the attempt `id` (a column); null when it did not. */
export const refusalOf = (id: string) => `(SELECT p.rejected_reason FROM pending_change p WHERE p.table_name = 'attempt'
  AND p.operation = 'insert' AND p.record_id = ${id} AND p.rejected_reason IS NOT NULL)`;

/** SQL: whether the server rejected a change of the record `id` (an expression) of `table`. */
export const isRejected = (table: 'answer' | 'attempt', id: string) => `EXISTS (SELECT 1 FROM pending_change p
  WHERE p.table_name = '${table}' AND p.record_id = ${id} AND p.rejected_reason IS NOT NULL)`;

export type Rejection = { answers: number; isEnd: boolean; reasons: string[] };

/** What the server rejected of the attempts it does have, by attempt: some answers or their end. */
export async function readRejections(db: SyncDatabase, userId: number): Promise<Map<string, Rejection>> {
  const rows = await db.getAllAsync<{ table_name: string; record_id: string; reason: string }>(
    `SELECT table_name, record_id, rejected_reason AS reason FROM pending_change
      WHERE user_id = ? AND rejected_reason IS NOT NULL
        AND (table_name = 'answer' OR (table_name = 'attempt' AND operation = 'update' AND json_extract(payload_json, '$.finished_at') IS NOT NULL))`,
    [userId],
  );
  const found = new Map<string, Rejection>();
  for (const { table_name: table, record_id: id, reason } of rows) {
    const attemptId = id.split(':')[0];
    const { answers, isEnd, reasons } = found.get(attemptId) ?? { answers: 0, isEnd: false, reasons: [] };
    const isAnswer = table === 'answer';
    found.set(attemptId, {
      answers: answers + (isAnswer ? 1 : 0),
      isEnd: isEnd || !isAnswer,
      reasons: reasons.includes(reason) ? reasons : [...reasons, reason],
    });
  }
  return found;
}

/** Deletes an attempt with its answers and what was queued of them. */
export async function discardAttempt(db: SyncDatabase, attemptId: string) {
  await db.runAsync(
    "DELETE FROM pending_change WHERE (table_name = 'attempt' AND record_id = ?) OR (table_name = 'answer' AND record_id LIKE ?)",
    [attemptId, `${attemptId}:%`],
  );
  await db.runAsync('DELETE FROM answer WHERE attempt_id = ?', [attemptId]);
  await db.runAsync('DELETE FROM attempt WHERE attempt_id = ?', [attemptId]);
}

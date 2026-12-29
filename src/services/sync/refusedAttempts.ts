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

/**
 * SQL: the cards that a finished diagnostic of this phone left in review are new again, unless they were reviewed or
 * downloaded since. `which` chooses the attempts `t` and their answers `r`.
 */
const undoKnownCards = (which: string) => `DELETE FROM card_state WHERE EXISTS (
  SELECT 1 FROM attempt t JOIN assessment a ON a.assessment_id = t.assessment_id AND a.type = 'diagnostic'
    JOIN question q ON q.assessment_id = a.assessment_id JOIN answer r ON r.attempt_id = t.attempt_id AND r.question_id = q.question_id
   WHERE t.student_id = card_state.student_id AND t.finished_at = card_state.last_review_at
     AND COALESCE(q.review_card_id, q.card_id) = card_state.card_id AND ${which})`;

/** The answers of an attempt and what was queued of it. */
async function forgetAnswers(db: SyncDatabase, attemptId: string) {
  await db.runAsync(undoKnownCards('t.attempt_id = ?'), [attemptId]);
  await db.runAsync(
    "DELETE FROM pending_change WHERE (table_name = 'attempt' AND record_id = ?) OR (table_name = 'answer' AND record_id LIKE ?)",
    [attemptId, `${attemptId}:%`],
  );
  await db.runAsync('DELETE FROM answer WHERE attempt_id = ?', [attemptId]);
}

/** Deletes an attempt with its answers and what was queued of them. */
export async function discardAttempt(db: SyncDatabase, attemptId: string) {
  await forgetAnswers(db, attemptId);
  await db.runAsync('DELETE FROM failed_question WHERE attempt_id = ?', [attemptId]);
  await db.runAsync('DELETE FROM attempt WHERE attempt_id = ?', [attemptId]);
}

/**
 * The diagnostics the server refused (another phone presented the one of that deck, or the deck changed) count for nothing:
 * their cards start as new. The attempt stays, as one of another phone, so the deck does not offer its diagnostic again.
 */
export async function settleRefusedDiagnostics(db: SyncDatabase, userId: number) {
  await db.runAsync(undoKnownCards(`t.student_id = ? AND ${isRejected('answer', "r.attempt_id || ':' || r.question_id")}`), [userId]);
  const refused = await db.getAllAsync<{ attempt_id: string }>(
    `SELECT t.attempt_id FROM attempt t JOIN assessment a ON a.assessment_id = t.assessment_id AND a.type = 'diagnostic'
      WHERE t.student_id = ? AND ${refusalOf('t.attempt_id')} IS NOT NULL`,
    [userId],
  );
  for (const { attempt_id: id } of refused) {
    await forgetAnswers(db, id);
    await db.runAsync('UPDATE attempt SET started_here = 0 WHERE attempt_id = ?', [id]);
  }
}

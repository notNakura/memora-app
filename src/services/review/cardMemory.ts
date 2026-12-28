// Reads what the review rules need from the local database.
import type { SyncDatabase } from '../sync/database';
import { localDay, parseUtc } from './dates';
import { type CardMemory, type CardStatus, DEFAULT_RETENTION, NEW_CARD, targetRetention } from './fsrs';

export type CardStateRow = {
  status: CardStatus;
  stability: number | null;
  difficulty: number | null;
  format: 'choice' | 'typing';
  last_review_at: string | null;
  due_at: string | null;
  lapses: number;
  avg_response_ms: number | null;
  is_leech: number;
};

export const toMemory = (row: CardStateRow): CardMemory => ({
  status: row.status,
  stability: row.stability,
  difficulty: row.difficulty,
  format: row.format,
  lastReviewAt: parseUtc(row.last_review_at),
  dueAt: parseUtc(row.due_at),
  lapses: row.lapses,
  avgResponseMs: row.avg_response_ms,
  isLeech: row.is_leech === 1,
});

/** Next exam (today or later) of each deck the student studies: the section's or their personal date. */
export async function loadExamDates(db: SyncDatabase, studentId: number, now: Date): Promise<Map<number, string>> {
  const rows = await db.getAllAsync<{ deck_id: number; exam_date: string }>(
    `SELECT deck_id, MIN(date(exam_date)) AS exam_date FROM (
       SELECT deck_id, exam_date FROM deck_subscription WHERE student_id = ?
       UNION ALL
       SELECT a.deck_id, a.exam_date FROM deck_assignment a
         JOIN enrollment e ON e.section_id = a.section_id AND e.student_id = ? AND e.status = 'active')
     WHERE date(exam_date) >= ? GROUP BY deck_id`,
    [studentId, studentId, localDay(now)],
  );
  return new Map(rows.map((r) => [r.deck_id, r.exam_date]));
}

export async function loadDesiredRetention(db: SyncDatabase, studentId: number): Promise<number> {
  const user = await db.getFirstAsync<{ desired_retention: number }>(
    'SELECT desired_retention FROM app_user WHERE user_id = ?',
    [studentId],
  );
  return user?.desired_retention ?? DEFAULT_RETENTION;
}

export type CardContext = {
  memory: CardMemory;
  /** app_user.desired_retention. */
  desired: number;
  /** The retention to schedule with: `desired`, or more in exam mode. */
  retention: number;
  examDate: string | null;
};

export async function loadCardContext(db: SyncDatabase, studentId: number, cardId: number, now: Date): Promise<CardContext> {
  const card = await db.getFirstAsync<{ deck_id: number }>('SELECT deck_id FROM card WHERE card_id = ?', [cardId]);
  if (!card) throw new Error(`Card ${cardId} is not on the phone`);
  const row = await db.getFirstAsync<CardStateRow>('SELECT * FROM card_state WHERE student_id = ? AND card_id = ?', [
    studentId,
    cardId,
  ]);
  const examDate = (await loadExamDates(db, studentId, now)).get(card.deck_id) ?? null;
  const desired = await loadDesiredRetention(db, studentId);
  return {
    memory: row ? toMemory(row) : { ...NEW_CARD },
    desired,
    retention: targetRetention(desired, examDate, localDay(now)),
    examDate,
  };
}

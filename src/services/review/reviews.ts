// Registers reviews and answers the questions the review screens ask about one card (docs/05_logica_fsrs.md).
import { newRecordId, recordChange } from '../sync';
import { runExclusive, type SyncDatabase } from '../sync/database';
import { loadCardContext } from './cardMemory';
import { applyReview, type CardMemory, elapsedDaysAt, intervalFor, type Rating, RATINGS, retrievabilityAt, type ReviewResult } from './fsrs';
import { countStudyDay } from './streak';

/** The answers of an assessment do not go through here: the server makes them reviews when it grades the attempt. */
export type ReviewSource = 'review' | 'reinforcement' | 'practice' | 'challenge';

type CardMoment = { studentId: number; cardId: number; now: Date };
export type RecordReviewInput = CardMoment & { rating: Rating; responseTimeMs: number; source?: ReviewSource; challengeId?: string };
export type RecordedReview = {
  reviewId: string;
  appliedRating: Rating;
  /** The card after the review; in free practice, unchanged. */
  memory: CardMemory;
  /** Days until the next review (0 = again today); null in free practice, which schedules nothing. */
  intervalDays: number | null;
  /** The card was not mastered before this review and now it is. */
  justMastered: boolean;
};

/**
 * Writes review_log, card_state, the streak (first review of the day) and their pending_change rows in one
 * transaction. Free practice only adds the review_log row. Throws ReadOnlyInstitutionError, writing nothing, when the institution is suspended.
 */
export const recordReview = (db: SyncDatabase, input: RecordReviewInput): Promise<RecordedReview> =>
  runExclusive(db, () => saveReview(db, input));

/** recordReview inside a transaction of the caller, which already runs in runExclusive. */
export async function saveReview(db: SyncDatabase, input: RecordReviewInput): Promise<RecordedReview> {
  const { studentId, cardId, rating, now, source = 'review', challengeId } = input;
  const responseTimeMs = Math.max(0, Math.round(input.responseTimeMs));
  await db.execAsync('SAVEPOINT record_review;');
  try {
    const { memory, retention } = await loadCardContext(db, studentId, cardId, now);
    const result = applyReview(memory, { rating, responseTimeMs, at: now, retention });
    const practice = source === 'practice';
    const after = practice ? memory : result.memory;
    const appliedRating = practice ? rating : result.appliedRating;
    const reviewId = newRecordId();
    // review_log goes first: the server accepts the card_state that matches its newest review.
    await recordChange(db, 'review_log', reviewId, 'insert', {
      review_id: reviewId,
      student_id: studentId,
      card_id: cardId,
      occurred_at: now.toISOString(),
      source,
      rating,
      applied_rating: appliedRating,
      response_time_ms: responseTimeMs,
      elapsed_days: result.elapsedDays,
      retrievability: result.retrievability,
      new_stability: practice ? null : after.stability,
      new_difficulty: practice ? null : after.difficulty,
      challenge_id: challengeId,
      is_synced: false,
    });
    if (!practice) {
      await recordChange(db, 'card_state', `${studentId}:${cardId}`, 'insert', stateRow(studentId, cardId, after));
      await countStudyDay(db, studentId, now);
    }
    await db.execAsync('RELEASE record_review;');
    const justMastered = memory.status !== 'mastered' && after.status === 'mastered';
    return { reviewId, appliedRating, memory: after, intervalDays: practice ? null : result.intervalDays, justMastered };
  } catch (err) {
    await db.execAsync('ROLLBACK TO record_review; RELEASE record_review;');
    throw err;
  }
}

const stateRow = (studentId: number, cardId: number, memory: CardMemory) => ({
  student_id: studentId,
  card_id: cardId,
  status: memory.status,
  stability: memory.stability,
  difficulty: memory.difficulty,
  format: memory.format,
  last_review_at: memory.lastReviewAt!.toISOString(),
  due_at: memory.dueAt!.toISOString(),
  lapses: memory.lapses,
  avg_response_ms: memory.avgResponseMs,
  is_leech: memory.isLeech,
});

const DAY_MS = 86_400_000;
/** What the server counts when an answer has no time. */
const UNTIMED_MS = 30_000;

/**
 * A card the person knew in the diagnostic of its deck (CU-09): a Good that skips learning, with the same rule as the server
 * (memora-api, applyLogged in src/sync/replay.ts). It is only written here: the server logs that review when it grades the
 * attempt. Inside a transaction of the caller. `responseTimeMs`: what the answer took, which only counts as first average.
 */
export async function saveKnownCard(db: SyncDatabase, { studentId, cardId, now, responseTimeMs }: CardMoment & { responseTimeMs: number | null }) {
  const { memory, retention } = await loadCardContext(db, studentId, cardId, now);
  const time = memory.avgResponseMs ?? (responseTimeMs || UNTIMED_MS);
  const known = applyReview(memory, { rating: 3, responseTimeMs: time, at: now, retention }).memory;
  if (known.status === 'learning') {
    known.status = 'review';
    known.dueAt = new Date(now.getTime() + intervalFor(known.stability!, retention) * DAY_MS);
  }
  const row = Object.entries(stateRow(studentId, cardId, known));
  await db.runAsync(
    `INSERT OR REPLACE INTO card_state (${row.map(([column]) => column).join(', ')}) VALUES (${row.map(() => '?').join(', ')})`,
    row.map(([, value]) => value),
  );
}

export type RatingPreview = { rating: Rating; appliedRating: Rating; dueAt: Date; intervalDays: number };

const toPreview = (rating: Rating, result: ReviewResult): RatingPreview => ({
  rating,
  appliedRating: result.appliedRating,
  dueAt: result.memory.dueAt!,
  intervalDays: result.intervalDays,
});

/**
 * Next interval of each rating, for the four buttons. With the time already measured, "Bien" shows the interval it
 * will really get after the time correction.
 */
export async function previewRatings(
  db: SyncDatabase,
  { studentId, cardId, now, responseTimeMs = 0 }: CardMoment & { responseTimeMs?: number },
): Promise<RatingPreview[]> {
  const { memory, retention } = await loadCardContext(db, studentId, cardId, now);
  return RATINGS.map((rating) => toPreview(rating, applyReview(memory, { rating, responseTimeMs, at: now, retention })));
}

export type CardExplanation = {
  /** new: never reviewed; learning: failed or just started; exam: the exam raised the goal; at_risk: the rest.
   * A session of a reinforcement plan says plan, whatever the card is. */
  reason: 'new' | 'learning' | 'exam' | 'at_risk' | 'plan';
  lastReviewAt: Date | null;
  /** Days since the last review, with decimals; null for a new card. */
  elapsedDays: number | null;
  /** Probability of recalling it now (0–1); null for a new card. */
  retrievability: number | null;
  /** The student's goal, already raised in exam mode. */
  targetRetention: number;
  /** Next exam of the deck (YYYY-MM-DD), near or not. */
  examDate: string | null;
  /** What happens if the student answers Good in their usual time. */
  ifCorrect: RatingPreview;
  /** Last scheduling review when the time correction changed its rating; reviews of other phones are not here. */
  lastCorrection: { rating: Rating; appliedRating: Rating; responseTimeMs: number } | null;
};

/** Data of "¿Por qué veo esta tarjeta?". */
export async function explainCard(db: SyncDatabase, { studentId, cardId, now }: CardMoment): Promise<CardExplanation> {
  const { memory, retention, examDate, desired } = await loadCardContext(db, studentId, cardId, now);
  const last = await db.getFirstAsync<{ rating: Rating; applied_rating: Rating; response_time_ms: number }>(
    `SELECT rating, applied_rating, response_time_ms FROM review_log
      WHERE student_id = ? AND card_id = ? AND source <> 'practice' ORDER BY datetime(occurred_at) DESC, rowid DESC LIMIT 1`,
    [studentId, cardId],
  );
  const responseTimeMs = memory.avgResponseMs ?? 0;
  const isNew = memory.status === 'new';
  return {
    reason: isNew ? 'new' : memory.status === 'learning' ? 'learning' : retention > desired ? 'exam' : 'at_risk',
    lastReviewAt: memory.lastReviewAt,
    elapsedDays: isNew ? null : elapsedDaysAt(memory, now),
    retrievability: retrievabilityAt(memory, now),
    targetRetention: retention,
    examDate,
    ifCorrect: toPreview(3, applyReview(memory, { rating: 3, responseTimeMs, at: now, retention })),
    lastCorrection:
      last && last.rating !== last.applied_rating
        ? { rating: last.rating, appliedRating: last.applied_rating, responseTimeMs: last.response_time_ms }
        : null,
  };
}

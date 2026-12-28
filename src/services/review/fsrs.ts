// Pure review rules (docs/05_logica_fsrs.md): no database, no React, no clock and no randomness, so memora-api can
// run the same code to rebuild card_state from review_log. The caller always passes the date.
// memora-api keeps a copy of this file: change both together, or the phone and the server will schedule differently.
import { createEmptyCard, dateDiffInDays, forgetting_curve, FSRS, type Grade, State } from 'ts-fsrs';

export type Rating = 1 | 2 | 3 | 4;
export const RATINGS: readonly Rating[] = [1, 2, 3, 4];
export type CardStatus = 'new' | 'learning' | 'review' | 'mastered';

/** What card_state remembers of one card for one student. */
export type CardMemory = {
  status: CardStatus;
  stability: number | null;
  difficulty: number | null;
  format: 'choice' | 'typing';
  lastReviewAt: Date | null;
  dueAt: Date | null;
  lapses: number;
  avgResponseMs: number | null;
  isLeech: boolean;
};

export type ReviewInput = { rating: Rating; responseTimeMs: number; at: Date; retention: number };
export type ReviewResult = {
  memory: CardMemory;
  /** Rating FSRS used after the time correction. */
  appliedRating: Rating;
  elapsedDays: number;
  /** Probability of recalling the card just before this review; null on its first review. */
  retrievability: number | null;
  /** Whole days until the next review; 0 means again today, within minutes. */
  intervalDays: number;
};

export const DEFAULT_RETENTION = 0.9;
export const EXAM_RETENTION = 0.95;
export const EXAM_WINDOW_DAYS = 14;
export const LEECH_LAPSES = 8;
export const MASTERED_STABILITY_DAYS = 21;
export const TYPING_STABILITY_DAYS = 7;
const SLOW_FACTOR = 2;
/** Weight of the newest answer in the moving average of response times. */
const NEW_TIME_WEIGHT = 0.25;
const DAY_MS = 86_400_000;

export const NEW_CARD: Readonly<CardMemory> = Object.freeze({
  status: 'new',
  stability: null,
  difficulty: null,
  format: 'choice',
  lastReviewAt: null,
  dueAt: null,
  lapses: 0,
  avgResponseMs: null,
  isLeech: false,
});

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

// ts-fsrs is pinned to 4.7.1, the last release whose defaults are FSRS-5 (5.x uses FSRS-6 and another curve).
// Everything but the retention stays at the library's defaults, which include no fuzz.
const schedulers = new Map<number, FSRS>();
function schedulerFor(retention: number): FSRS {
  let scheduler = schedulers.get(retention);
  if (!scheduler) {
    scheduler = new FSRS({ request_retention: retention });
    schedulers.set(retention, scheduler);
  }
  return scheduler;
}

/** R(t, S) = (1 + 19/81 · t / S) ^ -0.5 */
export function retrievabilityAt(memory: CardMemory, at: Date): number | null {
  if (!memory.lastReviewAt || memory.stability === null) return null;
  return forgetting_curve(elapsedDaysAt(memory, at), memory.stability);
}

/** Days since the last review, with decimals; never negative (the phone's clock may go back). */
export function elapsedDaysAt(memory: CardMemory, at: Date): number {
  return memory.lastReviewAt ? Math.max(0, (at.getTime() - memory.lastReviewAt.getTime()) / DAY_MS) : 0;
}

/** Whole days until R drops to `retention`: S / (19/81) · (retention ^ -2 − 1), at least 1. */
export const intervalFor = (stability: number, retention: number): number =>
  schedulerFor(retention).next_interval(stability, 0);

/** Exam mode: a higher retention while the deck's exam is within EXAM_WINDOW_DAYS (both dates are YYYY-MM-DD). */
export function targetRetention(desired: number, examDate: string | null, today: string): number {
  if (!examDate) return desired;
  const days = dateDiffInDays(new Date(`${today}T00:00:00Z`), new Date(`${examDate.slice(0, 10)}T00:00:00Z`));
  return days >= 0 && days <= EXAM_WINDOW_DAYS ? Math.max(desired, EXAM_RETENTION) : desired;
}

/** Time correction: Good that took more than twice the student's average on this card counts as Hard. */
export function applyTimeCorrection(rating: Rating, responseTimeMs: number, avgResponseMs: number | null): Rating {
  return rating === 3 && avgResponseMs !== null && responseTimeMs > SLOW_FACTOR * avgResponseMs ? 2 : rating;
}

function nextStatus(before: CardMemory, state: State, stability: number, responseTimeMs: number): CardStatus {
  if (state === State.Learning || state === State.Relearning) return 'learning';
  if (stability <= MASTERED_STABILITY_DAYS) return 'review';
  // A mastered card stays mastered while it is recalled: only a failure (or a challenge) takes it down.
  if (before.status === 'mastered') return 'mastered';
  return before.avgResponseMs !== null && responseTimeMs < before.avgResponseMs ? 'mastered' : 'review';
}

/** One review: the next memory of the card and what review_log stores about it. */
export function applyReview(before: CardMemory, { rating, responseTimeMs, at, retention }: ReviewInput): ReviewResult {
  const appliedRating = applyTimeCorrection(rating, responseTimeMs, before.avgResponseMs);
  const isNew = before.status === 'new' || before.stability === null || before.difficulty === null;
  const lastReview = before.lastReviewAt && before.lastReviewAt < at ? before.lastReviewAt : at;
  const { card } = schedulerFor(retention).next(
    isNew
      ? createEmptyCard(at)
      : {
          ...createEmptyCard(before.dueAt ?? at),
          state: before.status === 'learning' ? State.Learning : State.Review,
          stability: before.stability!,
          difficulty: before.difficulty!,
          last_review: lastReview,
        },
    at,
    appliedRating as Grade,
  );
  // Rounded to the precision of the columns, so replaying review_log gives the same numbers as going on from a
  // card_state that travelled through the server.
  const stability = round(card.stability, 2);
  const lapses = before.lapses + (appliedRating === 1 ? 1 : 0);
  const average = before.avgResponseMs ?? responseTimeMs;
  const retrievability = isNew ? null : retrievabilityAt(before, at);
  return {
    appliedRating,
    elapsedDays: isNew ? 0 : round(elapsedDaysAt(before, at), 2),
    retrievability: retrievability === null ? null : round(retrievability, 3),
    intervalDays: card.scheduled_days,
    memory: {
      status: nextStatus(before, card.state, stability, responseTimeMs),
      stability,
      difficulty: round(card.difficulty, 2),
      format: stability > TYPING_STABILITY_DAYS ? 'typing' : 'choice',
      lastReviewAt: at,
      dueAt: card.due,
      lapses,
      avgResponseMs: Math.max(1, Math.round(average + NEW_TIME_WEIGHT * (responseTimeMs - average))),
      isLeech: before.isLeech || lapses >= LEECH_LAPSES,
    },
  };
}

// Results of the finished attempts (14) and history of Evaluar (12), read only from the local database. The phone works
// them out from its own answers until the server grades the attempt; from then on, what the server says counts.
import { dayNumber, localDay, parseUtc } from '../../services/review/dates';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { isRejected, refusalOf } from '../../services/sync/refusedAttempts';
import { closingDate, phaseWithoutAttempt } from './assessmentList';
import { countingAttempt, gradeQuestions, planDays } from './grading';
import { timeLimits } from './timeLimits';

export type ReinforcementPlan = {
  /** Up to the last day with cards: a plan of one card has one day, not the three of the longest one. */
  days: number;
  /** Day of the plan today, from 1 (the one of the attempt) to `days`. */
  day: number;
  /** Its cards, without the ones their author deleted before they were done. */
  total: number;
  /** Cards recalled in a review of the plan. */
  done: number;
  /** The rest, in order. The ones of days already gone are still to do. */
  pending: { cardId: number; day: number }[];
};

/** An option that was marked when the time ran out counts as the answer; without one, the question is failed. */
export type TimeOut = {
  /** The total time ran out. */
  total: boolean;
  /** Questions that were not reached or had nothing marked at the end of the total time. */
  unanswered: number;
  /** Questions whose own time ran out without an option marked, and with one. */
  failed: number;
  marked: number;
  /** The last answer is the option that was marked when the total time ran out. */
  lastMarked: boolean;
};
export type FailedQuestion = {
  questionId: number;
  /** From 1. */
  position: number;
  prompt: string;
  /** Null when it was not answered. */
  chosen: string | null;
  right: string;
};

export type AttemptResult = {
  attemptId: string;
  assessmentId: number;
  title: string;
  /** 1, or 2 for the second chance. */
  number: number;
  finishedAt: Date;
  /** The one of the assessment for this person; null when it never closes. */
  closesAt: Date | null;
  /** 0-100, like masteryPct. */
  minMastery: number;
  masteryPct: number;
  reached: boolean;
  /** Over 20; null unless the teacher shows it, or when the server rejected the end and will not grade it. */
  grade: number | null;
  /** The server has not graded it yet. */
  isEstimate: boolean;
  /** What the end of the time did; null when it did nothing or when another phone has the answers. */
  timeOut: TimeOut | null;
  /** Right and failed questions; null when only the server knows them. */
  cards: { right: number; failed: number } | null;
  /** The failed questions with their right answer: empty until the server says that this person has no attempt left. */
  failed: FailedQuestion[];
  /** Why they are not shown yet: there may be another attempt, or this one has not been sent. Null when there is nothing to say. */
  failedWait: 'attempts' | 'sync' | null;
  /** The answers change when their cards come back. */
  updatesCards: boolean;
  plan: ReinforcementPlan | null;
  /**
   * The second attempt while it is possible. ready: can start; after_plan: when the plan is complete; after_sync: only
   * the server knows whether the plan has more cards. Null in a suspended institution.
   */
  retake: 'ready' | 'after_plan' | 'after_sync' | null;
  /** Its institution is suspended: it is only shown. */
  isSuspended: boolean;
  /** There is another attempt and this is the one that counts for the grade the person sees. */
  counts: boolean;
};

type AttemptRow = {
  attempt_id: string;
  assessment_id: number;
  title: string;
  attempt_number: number;
  finished_at: string;
  closes_at: string | null;
  new_closes_at: string | null;
  mastery_pct: number | null;
  grade: number | null;
  started_here: number;
  min_mastery: number;
  show_grade: number;
  updates_cards: number;
  creates_plan: number;
  allows_retake: number;
  has_second: number;
  in_progress: number;
  total_time_min: number | null;
  time_per_question_sec: number | null;
  time_factor: number;
  extra_time_sec: number | null;
  end_rejected: number;
  suspended: number;
};
type QuestionRow = { card_id: number; points: number; is_right: number; is_answered: number; has_option: number; ms: number; is_active: number };

// Without the ones the server refused. A diagnostic has its own screen (8). Another phone's attempt always arrives graded.
const FINISHED = `
SELECT t.attempt_id, a.assessment_id, a.title, t.attempt_number, t.finished_at, a.closes_at, x.new_closes_at, t.mastery_pct, t.grade,
       t.started_here, a.min_mastery, a.show_grade, a.updates_cards, a.creates_plan, a.allows_retake,
       a.total_time_min, a.time_per_question_sec, u.time_factor, x.extra_time_sec, i.status = 'suspended' AS suspended, ${isRejected('attempt', 't.attempt_id')} AS end_rejected,
       EXISTS (SELECT 1 FROM attempt n WHERE n.assessment_id = t.assessment_id AND n.student_id = t.student_id
                  AND n.attempt_number = 2 AND ${refusalOf('n.attempt_id')} IS NULL) AS has_second,
       EXISTS (SELECT 1 FROM attempt n WHERE n.assessment_id = t.assessment_id AND n.student_id = t.student_id
                  AND n.finished_at IS NULL AND ${refusalOf('n.attempt_id')} IS NULL) AS in_progress
  FROM attempt t
  JOIN app_user u ON u.user_id = t.student_id
  JOIN assessment a ON a.assessment_id = t.assessment_id
  JOIN deck d ON d.deck_id = a.deck_id
  JOIN subject s ON s.subject_id = d.subject_id
  JOIN area ar ON ar.area_id = s.area_id
  JOIN institution i ON i.institution_id = ar.institution_id
  LEFT JOIN assessment_exception x ON x.assessment_id = a.assessment_id AND x.student_id = t.student_id
 WHERE t.student_id = ? AND ar.institution_id = COALESCE(?, ar.institution_id) AND a.assessment_id = COALESCE(?, a.assessment_id)
   AND a.type = 'teacher' AND t.finished_at IS NOT NULL
   AND (t.mastery_pct IS NOT NULL OR t.started_here = 1) AND ${refusalOf('t.attempt_id')} IS NULL
 ORDER BY t.attempt_number`;

// An answer the server rejected is wrong, as it is for the server.
const QUESTIONS = `
SELECT q.card_id, q.points, COALESCE(r.is_correct, 0) AND NOT ${isRejected('answer', "r.attempt_id || ':' || r.question_id")} AS is_right, r.attempt_id IS NOT NULL AS is_answered,
       r.selected_option_id IS NOT NULL AS has_option, COALESCE(r.response_time_ms, 0) AS ms, COALESCE(c.is_active, 0) AS is_active
  FROM attempt t
  JOIN question q ON q.assessment_id = t.assessment_id
  LEFT JOIN card c ON c.card_id = q.card_id
  LEFT JOIN answer r ON r.attempt_id = t.attempt_id AND r.question_id = q.question_id
 WHERE t.attempt_id = ? ORDER BY q.position`;

/**
 * The server does not send the answers. Its mastery tells how many were right when every question is worth the same,
 * which is how they are all created.
 */
function countCards(questions: QuestionRow[], ownMastery: number, masteryPct: number): AttemptResult['cards'] {
  const count = (right: number) => ({ right, failed: questions.length - right });
  if (ownMastery === masteryPct) return count(questions.filter((q) => q.is_right).length);
  return questions.every((q) => q.points === questions[0].points) ? count(Math.round((masteryPct * questions.length) / 100)) : null;
}

// The question and its options are the ones the person saw: a card edited later leaves a copy for its question.
const FAILED = `
SELECT q.question_id AS questionId, q.position, COALESCE(q.prompt_override, c.front) AS prompt, chosen.text AS chosen,
       (SELECT o.text FROM card_option o WHERE o.card_id = q.card_id AND o.is_correct ORDER BY o.option_id LIMIT 1) AS right
  FROM failed_question f
  JOIN question q ON q.question_id = f.question_id
  JOIN card c ON c.card_id = q.card_id
  LEFT JOIN card_option chosen ON chosen.option_id = f.selected_option_id
 WHERE f.attempt_id = ? ORDER BY q.position`;

/**
 * What the end of the time did, from the time of each answer: the phone writes the whole limit when it was the clock
 * that ended the question.
 */
function timeOutOf(row: AttemptRow, questions: QuestionRow[]): TimeOut | null {
  if (row.started_here !== 1) return null;
  const { totalMs, questionMs } = timeLimits(row, questions.length);
  const answered = questions.filter((q) => q.is_answered);
  const unanswered = questions.length - answered.length;
  // Without a mark, the question on screen is left without an answer when the total runs out.
  const lastMarked = totalMs !== null && answered.reduce((sum, q) => sum + q.ms, 0) >= totalMs && answered[answered.length - 1]?.has_option === 1;
  const total = unanswered > 0 || lastMarked;
  const failed = answered.filter((q) => !q.has_option).length;
  const marked = answered.filter((q) => q.has_option && questionMs !== null && q.ms >= questionMs).length;
  return total || failed || marked ? { total, unanswered, failed, marked, lastMarked } : null;
}

type PlanCard = { card_id: number; day: number; is_done: number; is_active: number };

// `is_active` of a card that is not on the phone counts as active: only the server can say that it was deleted.
const PLAN_CARDS = `
SELECT x.card_id, x.day, x.is_completed OR p.is_completed AS is_done, COALESCE(c.is_active, 1) AS is_active
  FROM reinforcement_plan p JOIN plan_card x ON x.plan_id = p.plan_id LEFT JOIN card c ON c.card_id = x.card_id
 WHERE p.attempt_id = ? ORDER BY x.day, x.card_id`;

// Same rule as the server: recalled in a review of the plan after the attempt. The ones it refused do not count, nor
// the ones a suspension discarded, which are neither sent nor waiting.
const MOMENT = (column: string) => `strftime('%Y-%m-%d %H:%M:%f', ${column})`;
const RECALLED = `
SELECT DISTINCT l.card_id FROM attempt t JOIN review_log l ON l.student_id = t.student_id
 WHERE t.attempt_id = ? AND l.source = 'reinforcement' AND l.rating > 1 AND ${MOMENT('l.occurred_at')} >= ${MOMENT('t.finished_at')}
   AND (l.is_synced OR EXISTS (SELECT 1 FROM pending_change p
                    WHERE p.table_name = 'review_log' AND p.record_id = l.review_id AND p.rejected_reason IS NULL))`;

/**
 * The plan of the server or, until it grades the attempt, the one it will make: the failed cards that still exist. Its
 * progress adds the reviews of this phone the server may not have yet.
 */
async function readPlan(db: SyncDatabase, row: AttemptRow, questions: QuestionRow[], reached: boolean, now: Date): Promise<ReinforcementPlan | null> {
  let cards: PlanCard[] = [];
  if (row.mastery_pct !== null) cards = await db.getAllAsync<PlanCard>(PLAN_CARDS, [row.attempt_id]);
  else if (row.creates_plan && !reached) {
    const failed = questions.filter((q) => !q.is_right && q.is_active);
    const days = planDays(failed.length);
    cards = failed.map((q, i) => ({ card_id: q.card_id, day: days[i], is_done: 0, is_active: 1 }));
  }
  if (!cards.length) return null;
  const recalled = new Set((await db.getAllAsync<{ card_id: number }>(RECALLED, [row.attempt_id])).map((r) => r.card_id));
  const isDone = (card: PlanCard) => card.is_done === 1 || recalled.has(card.card_id);
  const pending = cards.filter((card) => card.is_active && !isDone(card)).map((card) => ({ cardId: card.card_id, day: card.day }));
  const done = cards.filter(isDone).length;
  const gone = dayNumber(localDay(now)) - dayNumber(localDay(parseUtc(row.finished_at)));
  const days = Math.max(...cards.filter((card) => card.is_active || isDone(card)).map((card) => card.day), 1);
  return { days, day: Math.min(days, Math.max(0, gone) + 1), total: done + pending.length, done, pending };
}

async function toResult(db: SyncDatabase, row: AttemptRow, now: Date): Promise<AttemptResult> {
  const questions = await db.getAllAsync<QuestionRow>(QUESTIONS, [row.attempt_id]);
  const own = gradeQuestions(questions.map((q) => ({ points: q.points, isRight: q.is_right === 1 })));
  const isEstimate = row.mastery_pct === null;
  const masteryPct = row.mastery_pct ?? own.masteryPct;
  const minMastery = Math.round(row.min_mastery * 100);
  const reached = masteryPct >= minMastery;
  const closesAt = closingDate(row);
  const plan = await readPlan(db, row, questions, reached, now);
  // An inactive card may be the copy of one its author corrected: the phone does not know which one is reviewed instead.
  const isUnsure = isEstimate && row.creates_plan === 1 && questions.some((q) => !q.is_right && !q.is_active);
  const cards = countCards(questions, own.masteryPct, masteryPct);
  const canRetake = !row.suspended && row.attempt_number === 1 && row.allows_retake && !reached && !row.has_second && phaseWithoutAttempt(null, closesAt, now) === 'open';
  const retake = !canRetake ? null : plan?.pending.length ? 'after_plan' : isUnsure ? 'after_sync' : 'ready';
  const failed = retake || row.in_progress ? [] : await db.getAllAsync<FailedQuestion>(FAILED, [row.attempt_id]);
  return {
    attemptId: row.attempt_id,
    assessmentId: row.assessment_id,
    title: row.title,
    number: row.attempt_number,
    finishedAt: parseUtc(row.finished_at),
    closesAt,
    minMastery,
    masteryPct,
    reached,
    grade: row.show_grade && !(isEstimate && row.end_rejected) ? (isEstimate ? own.grade : row.grade) : null,
    isEstimate,
    timeOut: timeOutOf(row, questions),
    cards,
    failed,
    failedWait: failed.length || !cards?.failed ? null : retake || row.in_progress ? 'attempts' : isEstimate && !row.end_rejected ? 'sync' : null,
    updatesCards: row.updates_cards === 1,
    plan,
    retake,
    isSuspended: row.suspended === 1,
    counts: false,
  };
}

type Scope = { userId: number; now: Date } & ({ institutionId: number } | { assessmentId: number });

/** Of an institution or of one assessment, the latest first. Call it inside runExclusive. */
export async function loadResults(db: SyncDatabase, scope: Scope): Promise<AttemptResult[]> {
  const results: AttemptResult[] = [];
  const filter = 'institutionId' in scope ? [scope.institutionId, null] : [null, scope.assessmentId];
  for (const row of await db.getAllAsync<AttemptRow>(FINISHED, [scope.userId, ...filter])) results.push(await toResult(db, row, scope.now));
  for (const result of results) {
    const attempts = results.filter((r) => r.assessmentId === result.assessmentId);
    result.counts = result.grade !== null && attempts.length > 1 && countingAttempt(attempts) === result;
  }
  return results.sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime());
}

/** Waits for a pull that is being written. */
export const readResults = (db: SyncDatabase, scope: Scope): Promise<AttemptResult[]> => runExclusive(db, () => loadResults(db, scope));

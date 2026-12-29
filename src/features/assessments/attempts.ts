// Presents an assessment on the phone (CU-13), also offline. Every step is saved and queued at once, in the order the
// server expects: the start, one answer per question and, last, the end (memora-api, src/sync/attempts.ts).
import { parseUtc } from '../../services/review/dates';
import { newRecordId, recordChange } from '../../services/sync';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { discardAttempt, refusalOf } from '../../services/sync/refusedAttempts';
import { closingDate, phaseWithoutAttempt } from './assessmentList';
import { loadResults } from './attemptResults';
import { type AttemptClock, momentAt, timeLeft, usedMs } from './attemptClock';
import { timeLimits } from './timeLimits';

/** What the person sees. It never says which option is right. */
export type AttemptQuestion = {
  questionId: number;
  prompt: string;
  options: { id: number; text: string }[];
  /** The option marked and not sent yet: it is the answer if the time runs out. */
  marked: number | null;
};
export type AttemptView = {
  attemptId: string;
  title: string;
  isFinished: boolean;
  /** Why the server refused it, when it does not count. */
  refusal: string | null;
  /** Only the phone where it started has its answers: any other one shows it, but never writes it. */
  startedHere: boolean;
  /** Its institution is suspended, so nothing of it can be written. */
  isSuspended: boolean;
  /** It can be answered, paused and ended on this phone. */
  canGoOn: boolean;
  clock: AttemptClock;
  /** Questions already answered or whose time ran out. */
  answered: number;
  /** The last of them has an option: with the time over, the one that was marked. */
  lastHadOption: boolean;
  total: number;
  /** Null when it cannot go on. */
  question: AttemptQuestion | null;
};

/** One change at a time, all of it or nothing, never in the middle of a pull. */
export function atomically<T>(db: SyncDatabase, work: () => Promise<T>): Promise<T> {
  return runExclusive(db, async () => {
    await db.execAsync('SAVEPOINT attempt_step;');
    try {
      const result = await work();
      await db.execAsync('RELEASE attempt_step;');
      return result;
    } catch (err) {
      await db.execAsync('ROLLBACK TO attempt_step; RELEASE attempt_step;');
      throw err;
    }
  });
}

type AttemptRow = {
  title: string;
  started_at: string;
  finished_at: string | null;
  paused_at: string | null;
  paused_sec: number;
  total_time_min: number | null;
  time_per_question_sec: number | null;
  time_factor: number;
  extra_time_sec: number | null;
  total: number;
  answered: number;
  answered_ms: number;
  last_option: number | null;
  refusal: string | null;
  started_here: number;
  suspended: number;
};

/** SQL: whether the institution of the deck `id` (a column) is suspended. */
export const isSuspendedDeck = (id: string) => `EXISTS (SELECT 1 FROM deck d JOIN subject s ON s.subject_id = d.subject_id
  JOIN area ar ON ar.area_id = s.area_id JOIN institution i ON i.institution_id = ar.institution_id
  WHERE d.deck_id = ${id} AND i.status = 'suspended')`;

export async function loadAttempt(db: SyncDatabase, studentId: number, attemptId: string): Promise<AttemptView | null> {
  const row = await db.getFirstAsync<AttemptRow>(
    `SELECT a.title, t.started_at, t.finished_at, t.paused_at, t.extra_time_sec AS paused_sec, a.total_time_min, a.time_per_question_sec,
            u.time_factor, x.extra_time_sec,
            (SELECT COUNT(*) FROM question q WHERE q.assessment_id = a.assessment_id) AS total,
            (SELECT COUNT(*) FROM answer r WHERE r.attempt_id = t.attempt_id) AS answered,
            (SELECT COALESCE(SUM(r.response_time_ms), 0) FROM answer r WHERE r.attempt_id = t.attempt_id) AS answered_ms,
            (SELECT r.selected_option_id FROM answer r JOIN question q ON q.question_id = r.question_id
              WHERE r.attempt_id = t.attempt_id ORDER BY q.position DESC LIMIT 1) AS last_option,
            ${refusalOf('t.attempt_id')} AS refusal, t.started_here, ${isSuspendedDeck('a.deck_id')} AS suspended
       FROM attempt t
       JOIN assessment a ON a.assessment_id = t.assessment_id
       JOIN app_user u ON u.user_id = t.student_id
       LEFT JOIN assessment_exception x ON x.assessment_id = a.assessment_id AND x.student_id = t.student_id
      WHERE t.attempt_id = ? AND t.student_id = ?`,
    [attemptId, studentId],
  );
  if (!row) return null;
  const isFinished = row.finished_at !== null;
  const startedHere = Boolean(row.started_here);
  const isSuspended = Boolean(row.suspended);
  const canGoOn = !isFinished && row.refusal === null && startedHere && !isSuspended;
  return {
    attemptId,
    title: row.title,
    isFinished,
    refusal: row.refusal,
    startedHere,
    isSuspended,
    canGoOn,
    clock: {
      startedAt: parseUtc(row.started_at),
      pausedAt: parseUtc(row.paused_at),
      pausedSec: row.paused_sec,
      answeredMs: row.answered_ms,
      limits: timeLimits(row, row.total),
    },
    answered: row.answered,
    lastHadOption: row.last_option !== null,
    total: row.total,
    question: canGoOn ? await nextQuestion(db, attemptId) : null,
  };
}

/** The same order every time the attempt is opened, and a different one for each person. */
export const orderKey = (attemptId: string, optionId: number) =>
  [...`${attemptId}:${optionId}`].reduce((hash, c) => Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** The card of the question may be inactive: it is the copy of how it was when it was asked. */
async function nextQuestion(db: SyncDatabase, attemptId: string): Promise<AttemptQuestion | null> {
  const row = await db.getFirstAsync<{ question_id: number; card_id: number; prompt: string; marked: number | null }>(
    `SELECT q.question_id, q.card_id, COALESCE(q.prompt_override, c.front) AS prompt,
            (SELECT o.option_id FROM card_option o WHERE o.option_id = t.marked_option_id AND o.card_id = q.card_id) AS marked
       FROM attempt t JOIN question q ON q.assessment_id = t.assessment_id JOIN card c ON c.card_id = q.card_id
      WHERE t.attempt_id = ? AND q.question_id NOT IN (SELECT question_id FROM answer WHERE attempt_id = t.attempt_id)
      ORDER BY q.position LIMIT 1`,
    [attemptId],
  );
  if (!row) return null;
  const options = await db.getAllAsync<{ id: number; text: string }>('SELECT option_id AS id, text FROM card_option WHERE card_id = ?', [row.card_id]);
  options.sort((a, b) => orderKey(attemptId, a.id) - orderKey(attemptId, b.id));
  return { questionId: row.question_id, prompt: row.prompt, options, marked: row.marked };
}

export async function saveAnswer(db: SyncDatabase, attemptId: string, questionId: number, optionId: number | null, timeMs: number) {
  const option = await db.getFirstAsync<{ is_correct: number }>(
    'SELECT o.is_correct FROM card_option o JOIN question q ON q.card_id = o.card_id WHERE q.question_id = ? AND o.option_id = ?',
    [questionId, optionId],
  );
  if (optionId !== null && !option) throw new Error('That option is not of this question');
  await recordChange(db, 'answer', `${attemptId}:${questionId}`, 'insert', {
    attempt_id: attemptId,
    question_id: questionId,
    selected_option_id: optionId,
    is_correct: option?.is_correct === 1,
    response_time_ms: Math.round(timeMs),
  });
}

const finish = (db: SyncDatabase, attemptId: string, at: Date) =>
  recordChange(db, 'attempt', attemptId, 'update', { attempt_id: attemptId, finished_at: at.toISOString() });

/**
 * Applies the time that went by, maybe with the application closed: when the time of a question or the total runs out, the
 * option that was marked is its answer, and without one it counts as not answered. The attempt ends at the exact moment
 * its total time did, or when there are no more questions.
 */
async function settle(db: SyncDatabase, studentId: number, attemptId: string, now: Date): Promise<AttemptView | null> {
  for (;;) {
    const attempt = await loadAttempt(db, studentId, attemptId);
    if (!attempt?.canGoOn || attempt.clock.pausedAt) return attempt;
    const { clock, question } = attempt;
    const { totalMs, questionMs } = clock.limits;
    const questionEnd = clock.answeredMs + (questionMs ?? Infinity);
    const totalEnd = totalMs ?? Infinity;
    const end = Math.min(questionEnd, totalEnd);
    if (!question) await finish(db, attemptId, momentAt(clock, Math.min(clock.answeredMs, totalEnd)));
    else if (usedMs(clock, now) < end) return attempt;
    // With the total over, the next turn finds the following question without a mark, and ends the attempt.
    else if (question.marked === null && totalEnd <= questionEnd) await finish(db, attemptId, momentAt(clock, totalEnd));
    else await saveAnswer(db, attemptId, question.questionId, question.marked, Math.max(0, end - clock.answeredMs));
  }
}

type Step = { studentId: number; attemptId: string; now: Date };

/** The attempt as it is now; null when it is no longer on the phone. */
export const openAttempt = (db: SyncDatabase, { studentId, attemptId, now }: Step): Promise<AttemptView | null> =>
  atomically(db, () => settle(db, studentId, attemptId, now));

/**
 * Keeps the option marked in the question on screen, so it counts if the time runs out, even with the application closed.
 * Only this phone knows it. Once the time is over, or the question is another one, nothing changes.
 */
export const markOption = (db: SyncDatabase, { studentId, attemptId, now }: Step, questionId: number, optionId: number): Promise<void> =>
  atomically(db, async () => {
    const attempt = await loadAttempt(db, studentId, attemptId);
    if (!attempt?.canGoOn || attempt.clock.pausedAt || attempt.question?.questionId !== questionId) return;
    const left = timeLeft(attempt.clock, now);
    if (left.totalMs === 0 || left.questionMs === 0) return;
    await db.runAsync('UPDATE attempt SET marked_option_id = ? WHERE attempt_id = ?', [optionId, attemptId]);
  });

/** Answers the question on screen. If it is no longer the current one (a double tap, its time ran out), nothing is saved. */
export const answerQuestion = (db: SyncDatabase, { studentId, attemptId, now }: Step, questionId: number, optionId: number | null) =>
  atomically(db, async () => {
    const attempt = await settle(db, studentId, attemptId, now);
    if (!attempt || attempt.clock.pausedAt || attempt.question?.questionId !== questionId) return attempt;
    // With the clock of the phone set back meanwhile, the answer took no time.
    await saveAnswer(db, attemptId, questionId, optionId, Math.max(0, usedMs(attempt.clock, now) - attempt.clock.answeredMs));
    return settle(db, studentId, attemptId, now);
  });

/** Stops the clock. Only this phone knows it until the pause ends. */
export const pauseAttempt = (db: SyncDatabase, { studentId, attemptId, now }: Step) =>
  atomically(db, async () => {
    const attempt = await settle(db, studentId, attemptId, now);
    if (!attempt?.canGoOn || attempt.clock.pausedAt) return attempt;
    await db.runAsync('UPDATE attempt SET paused_at = ? WHERE attempt_id = ?', [now.toISOString(), attemptId]);
    return loadAttempt(db, studentId, attemptId);
  });

/** The clock goes on where it was: what the pause lasted is recorded as extra time. */
export const resumeAttempt = (db: SyncDatabase, { studentId, attemptId, now }: Step) =>
  atomically(db, async () => {
    const attempt = await loadAttempt(db, studentId, attemptId);
    if (!attempt?.canGoOn || !attempt.clock.pausedAt) return attempt;
    const { pausedAt, pausedSec } = attempt.clock;
    // Rounded up: a pause never takes time from the person.
    const extra = Math.max(0, Math.ceil((now.getTime() - pausedAt.getTime()) / 1000));
    await recordChange(db, 'attempt', attemptId, 'update', { attempt_id: attemptId, extra_time_sec: pausedSec + extra });
    await db.runAsync('UPDATE attempt SET paused_at = NULL WHERE attempt_id = ?', [attemptId]);
    return settle(db, studentId, attemptId, now);
  });

export type StartResult = { attemptId: string } | { refused: 'upcoming' | 'closed' | 'unavailable' };
type StartInput = { studentId: number; assessmentId: number; now: Date };
type StartRow = { opens_at: string | null; closes_at: string | null; new_closes_at: string | null; questions: number };

/**
 * Starts the first attempt or, when the first one allows it, the second; otherwise returns the latest one. The ones the
 * server refused are replaced: they do not count.
 * Throws ReadOnlyInstitutionError in a suspended institution.
 */
export const startAttempt = (db: SyncDatabase, { studentId, assessmentId, now }: StartInput): Promise<StartResult> =>
  atomically(db, async () => {
    const attempts = await db.getAllAsync<{ attempt_id: string; refusal: string | null }>(
      `SELECT t.attempt_id, ${refusalOf('t.attempt_id')} AS refusal FROM attempt t
        WHERE t.assessment_id = ? AND t.student_id = ? ORDER BY t.attempt_number DESC`,
      [assessmentId, studentId],
    );
    const latest = attempts.find((t) => t.refusal === null);
    if (latest) {
      const results = await loadResults(db, { userId: studentId, assessmentId, now });
      if (!results.some((r) => r.retake === 'ready')) return { attemptId: latest.attempt_id };
    }
    const row = await db.getFirstAsync<StartRow>(
      `SELECT a.opens_at, a.closes_at, x.new_closes_at,
              (SELECT COUNT(*) FROM question q WHERE q.assessment_id = a.assessment_id) AS questions
         FROM assessment a LEFT JOIN assessment_exception x ON x.assessment_id = a.assessment_id AND x.student_id = ?
        WHERE a.assessment_id = ? AND a.status <> 'draft'`,
      [studentId, assessmentId],
    );
    if (!row?.questions) return { refused: 'unavailable' };
    const phase = phaseWithoutAttempt(parseUtc(row.opens_at), closingDate(row), now);
    if (phase !== 'open') return { refused: phase };
    for (const refused of attempts.filter((t) => t.refusal !== null)) await discardAttempt(db, refused.attempt_id);
    return { attemptId: await insertAttempt(db, { studentId, assessmentId, now }, latest ? 2 : 1) };
  });

/** Inside a transaction of the caller. Returns the id of the attempt, which only this phone can go on with. */
export async function insertAttempt(db: SyncDatabase, { studentId, assessmentId, now }: StartInput, number: 1 | 2): Promise<string> {
  const attemptId = newRecordId();
  const start = {
    ...{ attempt_id: attemptId, assessment_id: assessmentId, student_id: studentId },
    ...{ attempt_number: number, started_at: now.toISOString() },
  };
  await recordChange(db, 'attempt', attemptId, 'insert', start);
  await db.runAsync('UPDATE attempt SET started_here = 1 WHERE attempt_id = ?', [attemptId]);
  return attemptId;
}

/** Ends the attempts of this phone whose time ran out with the application closed. Returns whether any did. A diagnostic has no time: see settleDiagnostics. */
export async function settleAttempts(db: SyncDatabase, studentId: number, now: Date): Promise<boolean> {
  const running = await db.getAllAsync<{ attempt_id: string }>(
    `SELECT t.attempt_id FROM attempt t JOIN assessment a ON a.assessment_id = t.assessment_id AND a.type = 'teacher'
      WHERE t.student_id = ? AND t.finished_at IS NULL AND t.paused_at IS NULL AND t.started_here = 1`,
    [studentId],
  );
  let ended = false;
  for (const { attempt_id: attemptId } of running) {
    ended = Boolean((await openAttempt(db, { studentId, attemptId, now }))?.isFinished) || ended;
  }
  return ended;
}

// Results of the finished attempts (14) and history of Evaluar (12), read only from the local database. The phone works
// them out from its own answers until the server grades the attempt; from then on, what the server says counts.
import { parseUtc } from '../../services/review/dates';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { refusalOf } from '../../services/sync/refusedAttempts';
import { closingDate } from './assessmentList';
import { countingAttempt, gradeQuestions, PLAN_DAYS } from './grading';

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
  /** Over 20; null unless the teacher shows it. */
  grade: number | null;
  /** The server has not graded it yet. */
  isEstimate: boolean;
  /** Its total time ran out before the last question. */
  ranOutOfTime: boolean;
  /** Right and failed questions; null when only the server knows them. */
  cards: { right: number; failed: number } | null;
  /** The answers change when their cards come back. */
  updatesCards: boolean;
  plan: { days: number; cardCount: number } | null;
  /** There is another attempt and this is the one that counts for the grade. */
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
};
type QuestionRow = { points: number; is_right: number; is_answered: number; is_active: number };

// Without the ones the server refused. A diagnostic has its own screen (8). Another phone's attempt always arrives graded.
const FINISHED = `
SELECT t.attempt_id, a.assessment_id, a.title, t.attempt_number, t.finished_at, a.closes_at, x.new_closes_at, t.mastery_pct, t.grade,
       t.started_here, a.min_mastery, a.show_grade, a.updates_cards, a.creates_plan
  FROM attempt t
  JOIN assessment a ON a.assessment_id = t.assessment_id
  JOIN deck d ON d.deck_id = a.deck_id
  JOIN subject s ON s.subject_id = d.subject_id
  JOIN area ar ON ar.area_id = s.area_id
  LEFT JOIN assessment_exception x ON x.assessment_id = a.assessment_id AND x.student_id = t.student_id
 WHERE t.student_id = ? AND ar.institution_id = ? AND a.type = 'teacher' AND t.finished_at IS NOT NULL
   AND (t.mastery_pct IS NOT NULL OR t.started_here = 1) AND ${refusalOf('t.attempt_id')} IS NULL
 ORDER BY t.attempt_number`;

const QUESTIONS = `
SELECT q.points, COALESCE(r.is_correct, 0) AS is_right, r.attempt_id IS NOT NULL AS is_answered, COALESCE(c.is_active, 0) AS is_active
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

/** The plan of the server or, until it grades the attempt, the one it will make: the failed cards that still exist. */
async function readPlan(db: SyncDatabase, row: AttemptRow, questions: QuestionRow[], reached: boolean): Promise<AttemptResult['plan']> {
  if (row.mastery_pct !== null) {
    return db.getFirstAsync(
      `SELECT p.days, (SELECT COUNT(*) FROM plan_card x WHERE x.plan_id = p.plan_id) AS cardCount
         FROM reinforcement_plan p WHERE p.attempt_id = ?`,
      [row.attempt_id],
    );
  }
  const failed = questions.filter((q) => !q.is_right && q.is_active).length;
  return row.creates_plan && !reached && failed ? { days: PLAN_DAYS, cardCount: failed } : null;
}

async function toResult(db: SyncDatabase, row: AttemptRow): Promise<AttemptResult> {
  const questions = await db.getAllAsync<QuestionRow>(QUESTIONS, [row.attempt_id]);
  const own = gradeQuestions(questions.map((q) => ({ points: q.points, isRight: q.is_right === 1 })));
  const isEstimate = row.mastery_pct === null;
  const masteryPct = row.mastery_pct ?? own.masteryPct;
  const minMastery = Math.round(row.min_mastery * 100);
  const reached = masteryPct >= minMastery;
  return {
    attemptId: row.attempt_id,
    assessmentId: row.assessment_id,
    title: row.title,
    number: row.attempt_number,
    finishedAt: parseUtc(row.finished_at),
    closesAt: closingDate(row),
    minMastery,
    masteryPct,
    reached,
    grade: row.show_grade ? (isEstimate ? own.grade : row.grade) : null,
    isEstimate,
    ranOutOfTime: row.started_here === 1 && questions.some((q) => !q.is_answered),
    cards: countCards(questions, own.masteryPct, masteryPct),
    updatesCards: row.updates_cards === 1,
    plan: await readPlan(db, row, questions, reached),
    counts: false,
  };
}

type Scope = { userId: number; institutionId: number };

/** The latest first. Call it inside runExclusive. */
export async function loadResults(db: SyncDatabase, { userId, institutionId }: Scope): Promise<AttemptResult[]> {
  const results: AttemptResult[] = [];
  for (const row of await db.getAllAsync<AttemptRow>(FINISHED, [userId, institutionId])) results.push(await toResult(db, row));
  for (const result of results) {
    const attempts = results.filter((r) => r.assessmentId === result.assessmentId);
    result.counts = attempts.length > 1 && countingAttempt(attempts) === result;
  }
  return results.sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime());
}

/** Waits for a pull that is being written. */
export const readResults = (db: SyncDatabase, scope: Scope): Promise<AttemptResult[]> => runExclusive(db, () => loadResults(db, scope));

// Data of Evaluar (12), read only from the local database so it works offline (docs/07_sincronizacion.md).
import { parseUtc } from '../../services/review/dates';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { refusalOf } from '../../services/sync/refusedAttempts';
import { MY_SECTIONS } from '../decks/deckList';
import type { AttemptResult } from './attemptResults';
import { isOnScreen } from './onScreen';
import { type TimeLimits, timeLimits } from './timeLimits';

/** upcoming: not open yet. open: can start now. closed: closed without an attempt of the person. */
export type AssessmentPhase = 'upcoming' | 'open' | 'in_progress' | 'presented' | 'closed';

export type AssessmentSummary = {
  assessmentId: number;
  title: string;
  /** The latest one, without the ones the server refused. */
  attemptId: string | null;
  subjectName: string;
  phase: AssessmentPhase;
  opensAt: Date | null;
  /** The later of the general closing date and the one granted to this person; null when it never closes. */
  closesAt: Date | null;
  questionCount: number;
  limits: TimeLimits;
  /** 0-100 */
  minMastery: number;
  /** Whether not reaching the minimum gives a second attempt, and whether a reinforcement plan comes before it. */
  allowsRetake: boolean;
  createsPlan: boolean;
  /** The teacher granted this person another date or more time. */
  isAdjusted: boolean;
  /** When the latest attempt ended. */
  finishedAt: Date | null;
  /** The attempt in progress has its clock stopped, or will when the person leaves it. */
  isPaused: boolean;
  /** The attempt in progress started on another phone, the only one that can go on with it. */
  isElsewhere: boolean;
  /** Its second attempt can start. */
  isRetake: boolean;
  /** Why the server refused an attempt of this phone, which does not count. */
  refusal: string | null;
};

type AssessmentRow = {
  assessment_id: number;
  title: string;
  attempt_id: string | null;
  subject_name: string;
  opens_at: string | null;
  closes_at: string | null;
  new_closes_at: string | null;
  total_time_min: number | null;
  time_per_question_sec: number | null;
  extra_time_sec: number | null;
  time_factor: number;
  min_mastery: number;
  allows_retake: number;
  creates_plan: number;
  questions: number;
  has_exception: number;
  started_at: string | null;
  finished_at: string | null;
  paused_at: string | null;
  started_here: number | null;
  refusal: string | null;
};

// The diagnostic of a deck (8) is not listed: it is not given by a teacher and has its own screen.
const ASSESSMENTS = `
WITH me (user_id, institution_id) AS (VALUES (?, ?)),
my_section AS (${MY_SECTIONS.student})
SELECT a.assessment_id, a.title, t.attempt_id, s.name AS subject_name, a.opens_at, a.closes_at, x.new_closes_at, a.total_time_min,
       a.time_per_question_sec, x.extra_time_sec, u.time_factor, a.min_mastery, a.allows_retake, a.creates_plan, x.assessment_id IS NOT NULL AS has_exception,
       (SELECT COUNT(*) FROM question q WHERE q.assessment_id = a.assessment_id) AS questions, t.started_at, t.finished_at,
       t.paused_at, t.started_here,
       (SELECT ${refusalOf('n.attempt_id')} FROM attempt n WHERE n.assessment_id = a.assessment_id AND n.student_id = me.user_id
           AND ${refusalOf('n.attempt_id')} IS NOT NULL ORDER BY n.attempt_number LIMIT 1) AS refusal
  FROM me
  JOIN app_user u ON u.user_id = me.user_id
  JOIN area ar ON ar.institution_id = me.institution_id
  JOIN subject s ON s.area_id = ar.area_id
  JOIN deck d ON d.subject_id = s.subject_id
  JOIN assessment a ON a.deck_id = d.deck_id
  LEFT JOIN assessment_exception x ON x.assessment_id = a.assessment_id AND x.student_id = me.user_id
  LEFT JOIN attempt t ON t.assessment_id = a.assessment_id AND t.student_id = me.user_id
       AND t.attempt_number = (SELECT MAX(n.attempt_number) FROM attempt n
                                WHERE n.assessment_id = a.assessment_id AND n.student_id = me.user_id
                                  AND ${refusalOf('n.attempt_id')} IS NULL)
 WHERE a.type = 'teacher' AND a.status <> 'draft' AND a.section_id IN (SELECT section_id FROM my_section)`;

/** Same rule as the server (memora-api, src/sync/attempts.ts): the later date, whatever the status says. */
export function closingDate(row: { closes_at: string | null; new_closes_at: string | null }): Date | null {
  const general = parseUtc(row.closes_at);
  const granted = parseUtc(row.new_closes_at);
  return general && granted && granted > general ? granted : general;
}

/** Whether a new attempt can start: not before the opening nor from the closing on. */
export function phaseWithoutAttempt(opensAt: Date | null, closesAt: Date | null, now: Date): 'upcoming' | 'open' | 'closed' {
  if (closesAt && now >= closesAt) return 'closed';
  return opensAt && now < opensAt ? 'upcoming' : 'open';
}

function toSummary(row: AssessmentRow, now: Date): AssessmentSummary {
  const opensAt = parseUtc(row.opens_at);
  const closesAt = closingDate(row);
  const attempted = row.finished_at ? 'presented' : row.started_at ? 'in_progress' : null;
  return {
    assessmentId: row.assessment_id,
    title: row.title,
    attemptId: row.attempt_id,
    subjectName: row.subject_name,
    phase: attempted ?? phaseWithoutAttempt(opensAt, closesAt, now),
    opensAt,
    closesAt,
    questionCount: row.questions,
    limits: timeLimits(row, row.questions),
    minMastery: Math.round(row.min_mastery * 100),
    allowsRetake: row.allows_retake === 1,
    createsPlan: row.creates_plan === 1,
    isAdjusted: Boolean(row.has_exception),
    finishedAt: parseUtc(row.finished_at),
    isPaused: row.paused_at !== null || isOnScreen(row.attempt_id),
    isElsewhere: attempted === 'in_progress' && !row.started_here,
    isRetake: false,
    refusal: row.refusal,
  };
}

const time = (date: Date | null, missing: number) => date?.getTime() ?? missing;
const PHASE_ORDER: AssessmentPhase[] = ['in_progress', 'open', 'upcoming', 'presented', 'closed'];
/** What needs attention first: what closes or opens sooner; what is over, the latest first. */
function byUrgency(a: AssessmentSummary, b: AssessmentSummary): number {
  if (a.phase !== b.phase) return PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase);
  if (a.phase === 'upcoming') return time(a.opensAt, 0) - time(b.opensAt, 0);
  if (a.phase === 'presented') return time(b.finishedAt, 0) - time(a.finishedAt, 0);
  if (a.phase === 'closed') return time(b.closesAt, 0) - time(a.closesAt, 0);
  return time(a.closesAt, Infinity) - time(b.closesAt, Infinity) || a.assessmentId - b.assessmentId;
}

/** When Evaluar has something else to say: the next opening or closing or, before them, the next day. */
export function nextChange(assessments: AssessmentSummary[], now: Date): Date {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const moments = assessments.flatMap((a) => [a.opensAt, a.closesAt]).filter((m) => m !== null && m > now) as Date[];
  return new Date(Math.min(tomorrow.getTime(), ...moments.map((m) => m.getTime())));
}

type Input = { userId: number; institutionId: number; now: Date };

/** Assessments of the person's sections in one institution. Waits for a pull that is being written. */
export async function readAssessments(db: SyncDatabase, { userId, institutionId, now }: Input): Promise<AssessmentSummary[]> {
  const rows = await runExclusive(db, () => db.getAllAsync<AssessmentRow>(ASSESSMENTS, [userId, institutionId]));
  return rows.map((row) => toSummary(row, now)).sort(byUrgency);
}

/** With the second attempts that can start now, which are pending again. */
export const withRetakes = (assessments: AssessmentSummary[], results: AttemptResult[]): AssessmentSummary[] => {
  const ready = new Set(results.filter((r) => r.retake === 'ready').map((r) => r.assessmentId));
  return assessments
    .map((a) => (a.phase === 'presented' && ready.has(a.assessmentId) ? { ...a, phase: 'open' as const, isRetake: true } : a))
    .sort(byUrgency);
};

// "Tiempo efectivo" of an assessment for one person (docs/05_logica_fsrs.md, Evaluaciones).
export type TimeLimits = {
  /** Null when the teacher set no limit. */
  totalMs: number | null;
  questionMs: number | null;
};

type TimeRow = {
  total_time_min: number | null;
  time_per_question_sec: number | null;
  /** app_user.time_factor. */
  time_factor: number;
  /** assessment_exception.extra_time_sec; null without an exception. */
  extra_time_sec: number | null;
};

/**
 * The configured time multiplied by the person's factor, plus their extra time. The extra time is of the whole
 * assessment, so each question gets an equal share: with a limit per question it could not be used otherwise.
 */
export function timeLimits(row: TimeRow, questionCount: number): TimeLimits {
  const extraMs = (row.extra_time_sec ?? 0) * 1000;
  const total = row.total_time_min === null ? null : row.total_time_min * 60_000 * row.time_factor + extraMs;
  const question =
    row.time_per_question_sec === null ? null : row.time_per_question_sec * 1000 * row.time_factor + extraMs / Math.max(1, questionCount);
  return { totalMs: total && Math.round(total), questionMs: question && Math.round(question) };
}

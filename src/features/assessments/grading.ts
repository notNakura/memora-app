// The result of an attempt with the rules of the server (memora-api, src/sync/attempts.ts), so the phone can tell it
// without a connection. Once the server grades the attempt, its result is the one that counts.
export type GradedQuestion = {
  points: number;
  /** A question without an answer is wrong. */
  isRight: boolean;
};

/** Points have two decimals: they are added up as whole numbers so the sums are exact. */
const hundredths = (questions: GradedQuestion[]) => questions.reduce((sum, q) => sum + Math.round(q.points * 100), 0);

/** The share of the points of the right answers, as a percentage and over 20, each one rounded to two decimals. */
export function gradeQuestions(questions: GradedQuestion[]): { masteryPct: number; grade: number } {
  const total = hundredths(questions);
  const right = hundredths(questions.filter((q) => q.isRight));
  const over = (scale: number) => (total === 0 ? 0 : Math.round((100 * scale * right) / total) / 100);
  return { masteryPct: over(100), grade: over(20) };
}

export const PLAN_DAYS = 3;

/** Day (from 1) of each of the `count` failed cards, in order: groups as even as possible, the first ones with one more. */
export function planDays(count: number): number[] {
  const size = Math.floor(count / PLAN_DAYS);
  const larger = count % PLAN_DAYS;
  return Array.from({ length: PLAN_DAYS }, (_, day) => Array<number>(size + (day < larger ? 1 : 0)).fill(day + 1)).flat();
}

/** The attempt that counts for the grade: the one with the highest mastery and, between equals, the last one. */
export const countingAttempt = <T extends { number: number; masteryPct: number }>(attempts: T[]): T | null =>
  attempts.reduce<T | null>(
    (best, x) => (!best || x.masteryPct > best.masteryPct || (x.masteryPct === best.masteryPct && x.number > best.number) ? x : best),
    null,
  );

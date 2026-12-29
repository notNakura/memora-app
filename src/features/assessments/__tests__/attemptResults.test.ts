/**
 * @jest-environment node
 */
// The results over the real SQLite schema. The numbers are the ones of memora-api (test/attempts.test.ts and
// test/reinforcement.test.ts) for the same answers.
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { addAssessment, seedSection } from '../__fixtures__/assessments';
import { goalText, percentText } from '../assessmentTexts';
import { readResults } from '../attemptResults';
import { countingAttempt, gradeQuestions, planDays } from '../grading';

jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('expo-sqlite', () => ({}));

let node: Awaited<ReturnType<typeof openNodeDb>>;
beforeEach(async () => {
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
});
const now = new Date('2026-12-20T16:00:00.000Z');
const read = (institutionId = 1, at = now) => readResults(node.db, { userId: 3, institutionId, now: at });

type Fields = { number?: number; here?: 0 | 1; mastery?: number; grade?: number; finishedAt?: string };
/** `answers`: right, wrong or without an option, by question; the ones left out were not reached. */
function addAttempt(id: string, assessment: number, answers: (boolean | null)[], fields: Fields = {}) {
  const { number = 1, here = 1, mastery = null, grade = null, finishedAt = '2026-12-20T15:10:00.000Z' } = fields;
  node.raw.exec(`INSERT INTO attempt (attempt_id, assessment_id, student_id, attempt_number, started_at, finished_at, started_here, mastery_pct, grade)
    VALUES ('${id}', ${assessment}, 3, ${number}, '2026-12-20T15:00:00.000Z', '${finishedAt}', ${here}, ${mastery}, ${grade})`);
  answers.forEach((right, i) =>
    node.raw.exec(`INSERT INTO answer (attempt_id, question_id, selected_option_id, is_correct) VALUES ('${id}', ${assessment * 100 + i + 1}, ${right === null ? 'NULL' : 101}, ${right ? 1 : 0})`),
  );
}

it('grades like the server: by points, rounded to two decimals', () => {
  const grade = (right: number, total: number, points = Array<number>(total).fill(1)) =>
    Object.values(gradeQuestions(points.map((p, i) => ({ points: p, isRight: i < right }))));
  expect(grade(3, 6)).toEqual([50, 10]);
  expect(grade(2, 3)).toEqual([66.67, 13.33]);
  expect(grade(2, 3, [1, 1, 4])).toEqual([33.33, 6.67]);
  expect(grade(1, 3, [0.1, 0.1, 0.1])).toEqual([33.33, 6.67]);
  expect([grade(0, 5), grade(5, 5), grade(0, 0)]).toEqual([[0, 0], [100, 20], [0, 0]]);
});

it('spreads the failed cards over the days like the server', () => {
  expect([0, 1, 2, 4, 6, 8].map(planDays)).toEqual([[], [1], [1, 2], [1, 1, 2, 3], [1, 1, 2, 2, 3, 3], [1, 1, 1, 2, 2, 2, 3, 3]]);
});

it('counts the attempt with the highest mastery and, between equals, the last one', () => {
  const best = (...masteries: number[]) => countingAttempt(masteries.map((masteryPct, i) => ({ number: i + 1, masteryPct })))?.number;
  expect([best(50, 80), best(80, 50), best(80, 80), best()]).toEqual([2, 1, 2, undefined]);
});

it('works out the result without a connection, with the cards that can still be reviewed in the plan', async () => {
  addAssessment(node.raw, 1);
  // Card 11 (question 102) is inactive: it counts, but it is not in the plan. Question 103 was not reached.
  addAttempt('mine', 1, [true, null]);
  expect(await read()).toEqual([
    expect.objectContaining({
      ...{ attemptId: 'mine', number: 1, minMastery: 80, masteryPct: 33.33, reached: false, grade: null, isEstimate: true },
      ...{ timeOut: { total: true, unanswered: 1, failed: 1, marked: 0, lastMarked: false }, cards: { right: 1, failed: 2 }, counts: false },
      plan: { days: 1, day: 1, total: 1, done: 0, pending: [{ cardId: 12, day: 1 }] },
      retake: 'after_plan',
    }),
  ]);
  node.raw.exec('UPDATE assessment SET show_grade = 1, creates_plan = 0');
  expect((await read())[0]).toMatchObject({ grade: 6.67, plan: null });
  expect(await read(2)).toEqual([]);
});

it('does not count an answer the server rejected, nor gives a grade when it rejected the end', async () => {
  addAssessment(node.raw, 1);
  node.raw.exec('UPDATE assessment SET show_grade = 1');
  addAttempt('mine', 1, [true, true, false]);
  const rejected = (table: string, id: string) =>
    node.raw.exec(`INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason) VALUES ('${table}', '${id}', 'update', '{}', 'x')`);
  expect((await read())[0]).toMatchObject({ masteryPct: 66.67, grade: 13.33 });
  rejected('answer', 'mine:102');
  expect((await read())[0]).toMatchObject({ masteryPct: 33.33, grade: 6.67, cards: { right: 1, failed: 2 } });
  rejected('attempt', 'mine');
  expect((await read())[0]).toMatchObject({ masteryPct: 33.33, grade: null });
});

it('says what the server says once it grades the attempt, also for one of another phone', async () => {
  addAssessment(node.raw, 1);
  addAttempt('mine', 1, [true, false, false], { mastery: 66.67, grade: 13.33 });
  expect((await read())[0]).toMatchObject({ masteryPct: 66.67, isEstimate: false, grade: null, cards: { right: 2, failed: 1 }, plan: null });
  node.raw.exec(`UPDATE assessment SET show_grade = 1; PRAGMA foreign_keys = OFF;
    INSERT INTO reinforcement_plan (plan_id, attempt_id, days) VALUES (1, 'mine', 3); INSERT INTO plan_card (plan_id, card_id, day) VALUES (1, 12, 1);`);
  addAttempt('other', 1, [], { number: 2, here: 0, mastery: 100, grade: 20, finishedAt: '2026-12-21T15:10:00' });
  const [second, first] = await read();
  expect(first).toMatchObject({ grade: 13.33, plan: { days: 1, total: 1 }, retake: null, counts: false });
  expect(second).toMatchObject({ attemptId: 'other', reached: true, cards: { right: 3, failed: 0 }, timeOut: null, counts: true });
  // Without the grade there is nothing to count for.
  node.raw.exec('UPDATE assessment SET show_grade = 0');
  expect((await read()).map((r) => r.counts)).toEqual([false, false]);
  // With questions of different points, only the server knows how many were right.
  node.raw.exec('UPDATE question SET points = 2 WHERE question_id = 101');
  expect((await read())[0].cards).toBeNull();
});

const review = (cardId: number, at: string, rating = 3, source = 'reinforcement', id = `${cardId}-${at}-${rating}`) =>
  node.raw.exec(`INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating, response_time_ms, new_stability, new_difficulty)
    VALUES ('${id}', 3, ${cardId}, '${at}', '${source}', ${rating}, ${rating}, 4000, 3, 5)`);

it('advances the plan like the server: only with its own reviews, recalled and after the attempt', async () => {
  node.raw.exec('UPDATE card SET is_active = 1');
  addAssessment(node.raw, 1);
  addAttempt('mine', 1, [false, false, true]);
  const plan = async (at = now) => (await read(1, at))[0].plan;
  review(10, '2026-12-20T15:09:59.999Z');
  review(10, '2026-12-20T15:20:00.000Z', 1);
  review(10, '2026-12-20T15:21:00.000Z', 3, 'review');
  review(11, '2026-12-20T15:22:00.000Z', 3, 'reinforcement', 'refused');
  node.raw.exec("UPDATE review_log SET is_synced = 0 WHERE review_id = 'refused'; INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason) VALUES ('review_log', 'refused', 'insert', '{}', 'x')");
  expect(await plan()).toEqual({ days: 2, day: 1, total: 2, done: 0, pending: [{ cardId: 10, day: 1 }, { cardId: 11, day: 2 }] });
  review(10, '2026-12-20T15:10:00.000Z', 2);
  expect(await plan(new Date('2026-12-21T16:00:00Z'))).toMatchObject({ day: 2, done: 1, pending: [{ cardId: 11, day: 2 }] });
  expect(await plan(new Date('2026-12-30T16:00:00Z'))).toMatchObject({ day: 2 });

  // Its sending was discarded by a suspension: the server will never know it. One that waits does count.
  review(11, '2026-12-20T15:23:00.000Z', 3, 'reinforcement', 'discarded');
  node.raw.exec("UPDATE review_log SET is_synced = 0 WHERE review_id = 'discarded'");
  expect(await plan()).toMatchObject({ done: 1 });
  node.raw.exec("INSERT INTO pending_change (table_name, record_id, operation, payload_json) VALUES ('review_log', 'discarded', 'insert', '{}')");
  expect(await plan()).toMatchObject({ done: 2 });
  node.raw.exec("DELETE FROM pending_change WHERE record_id = 'discarded'");

  // The plan of the server, with what another phone did in it, adds the reviews of this one.
  node.raw.exec(`UPDATE attempt SET mastery_pct = 33.33; PRAGMA foreign_keys = OFF; INSERT INTO reinforcement_plan (plan_id, attempt_id, days) VALUES (1, 'mine', 3);
    INSERT INTO plan_card (plan_id, card_id, day, is_completed) VALUES (1, 10, 1, 0), (1, 11, 2, 1), (1, 12, 3, 0)`);
  expect((await read())[0]).toMatchObject({ plan: { total: 3, done: 2, pending: [{ cardId: 12, day: 3 }] }, retake: 'after_plan' });
  // It does not wait for a card its author deleted.
  node.raw.exec('UPDATE card SET is_active = 0 WHERE card_id = 12');
  expect((await read())[0]).toMatchObject({ plan: { total: 2, done: 2, pending: [] }, retake: 'ready' });
});

it('opens the second attempt with the conditions of the server', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  addAttempt('mine', 1, [true, false]);
  const retake = async (at = now) => (await read(1, at)).at(-1)!.retake;
  const having = async (change: string, undo: string, at = now) => {
    node.raw.exec(change);
    const found = await retake(at);
    node.raw.exec(undo);
    return found;
  };
  expect(await retake()).toBe('after_plan');
  expect(await having('UPDATE assessment SET creates_plan = 0', 'UPDATE assessment SET creates_plan = 1')).toBe('ready');
  expect(await having("UPDATE institution SET status = 'suspended'", "UPDATE institution SET status = 'active'")).toBeNull();
  expect(await having('UPDATE assessment SET allows_retake = 0', 'UPDATE assessment SET allows_retake = 1')).toBeNull();
  expect(await having('UPDATE assessment SET min_mastery = 0.5', 'UPDATE assessment SET min_mastery = 0.8')).toBeNull();
  expect(await retake(new Date('2026-12-23T22:00:00Z'))).toBeNull();
  node.raw.exec("INSERT INTO assessment_exception (assessment_id, student_id, granted_by, new_closes_at, reason) VALUES (1, 3, 2, '2026-12-30T22:00:00', 'x')");
  expect(await retake(new Date('2026-12-23T22:00:00Z'))).toBe('after_plan');
  // The card of a failed question is inactive: the server may ask for the one that replaced it.
  node.raw.exec('UPDATE card SET is_active = 0 WHERE card_id = 12');
  expect((await read())[0]).toMatchObject({ plan: null, retake: 'after_sync' });
  node.raw.exec('UPDATE attempt SET mastery_pct = 50');
  expect(await retake()).toBe('ready');
  node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, attempt_number, started_at, started_here) VALUES ('second', 1, 3, 2, '2026-12-20T15:30:00.000Z', 1)");
  expect(await retake()).toBeNull();
});

it('leaves out an attempt in progress, refused or of a diagnostic', async () => {
  addAssessment(node.raw, 1);
  addAssessment(node.raw, 2, { type: 'diagnostic' });
  addAttempt('refused', 1, [true, true, true]);
  addAttempt('diagnostic', 2, [true]);
  node.raw.exec(`INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason) VALUES ('attempt', 'refused', 'insert', '{}', 'x')`);
  expect(await read()).toEqual([]);
  node.raw.exec("DELETE FROM pending_change; UPDATE attempt SET finished_at = NULL WHERE attempt_id = 'refused'");
  expect(await read()).toEqual([]);
});

it('tells how far the goal is', () => {
  expect([[72, 80], [79, 80], [66.67, 80], [80, 80]].map(([masteryPct, minMastery]) => goalText({ masteryPct, minMastery }))).toEqual([
    'Te faltan 8 puntos para la meta.', 'Te falta 1 punto para la meta.', 'Te faltan 13,33 puntos para la meta.', 'Alcanzaste la meta de esta evaluación.',
  ]);
  expect(percentText(66.67)).toBe('66,67\u00a0%');
});

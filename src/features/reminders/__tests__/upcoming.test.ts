/**
 * @jest-environment node
 */
// Which days are reminded, over the real SQLite schema.
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { addAssessment, seedSection } from '../../assessments/__fixtures__/assessments';
import { DAYS_AHEAD, hasSomethingDue, MAX_REMINDERS, type Reminder, upcoming } from '../upcoming';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-crypto', () => ({}));

/** Day `day` of December, on the phone's clock. */
const on = (day: number, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute);
const now = on(20, 11);
let node: Awaited<ReturnType<typeof openNodeDb>>;

/** Student 3 with card 10 (institution 1) and card 20 (institution 2), both seen and due on the day given. */
beforeEach(async () => {
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
  node.raw.exec("UPDATE card SET is_active = 0 WHERE card_id = 12; INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 2)");
  due(10, on(23, 15));
  due(20, on(200, 15));
});
function due(card: number, at: Date) {
  node.raw.exec(`UPDATE card_state SET status = 'review', stability = 300, difficulty = 5, last_review_at = '${on(19, 9).toISOString()}', due_at = '${at.toISOString()}' WHERE card_id = ${card}`);
}
const person = (time = '19:00') => ({ userId: 3, institutionIds: [1, 2], time });
const read = async (time?: string, from = now) => {
  const found: Reminder[] = [];
  for await (const { reminder } of upcoming(node.db, person(time), from)) if (reminder) found.push(reminder);
  return found;
};
const days = async (time?: string, from?: Date) => (await read(time, from)).map((r) => r.at.getDate());

it('starts the day something will be due, at the chosen time, and stops after two weeks', async () => {
  const found = await read();
  expect(found).toHaveLength(MAX_REMINDERS);
  expect(found[0]).toMatchObject({ at: on(23, 19), path: '/student', institutionId: null, title: 'Tu repaso de hoy' });
  expect(found.slice(0, 3).map((r) => r.at)).toEqual([on(23, 19), on(24, 19), on(25, 19)]);
  // Due at 3:00 p. m.: that morning there is nothing yet.
  expect((await days('08:00'))[0]).toBe(24);
});

it('reminds of nothing when nothing is left', async () => {
  due(10, on(20 + DAYS_AHEAD, 23));
  expect(await read()).toEqual([]);
  expect(await hasSomethingDue(node.db, person(), now)).toBe(false);
});

it('leaves today out when its time went by, and counts today when it did not', async () => {
  due(10, on(20, 9));
  expect((await days('10:59'))[0]).toBe(21);
  expect((await days('11:00'))[0]).toBe(21);
  expect((await days('11:01'))[0]).toBe(20);
});

it('follows the queue of the day: suspended institutions and the limit of new cards', async () => {
  node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  expect(await read()).toEqual([]);
  node.raw.exec("INSERT INTO card (card_id, deck_id, front, back) VALUES (21, 2, 'c', 'd'), (22, 2, 'c', 'd')");
  expect((await days())[0]).toBe(20);
  // One new card a day, and today's was already seen: the other one is for tomorrow, from midnight on.
  node.raw.exec(`UPDATE app_user SET daily_new_limit = 1;
    INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at) VALUES (3, 21, 'review', 300, 5, '${on(20, 0, 5).toISOString()}', '${on(200).toISOString()}');
    INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating, response_time_ms, new_stability, new_difficulty)
      VALUES ('r', 3, 21, '${on(20, 0, 5).toISOString()}', 'review', 3, 3, 900, 300, 5)`);
  expect((await days('23:59'))[0]).toBe(21);
  expect((await days('00:00'))[0]).toBe(21);
  node.raw.exec('UPDATE app_user SET daily_new_limit = 0');
  expect(await read()).toEqual([]);
});

describe('reinforcement plan', () => {
  /** Three cards failed on the 20th: one a day until the 22nd. */
  beforeEach(() => {
    due(10, on(200));
    addAssessment(node.raw, 1, { closesAt: null });
    node.raw.exec(`UPDATE card SET is_active = 1 WHERE card_id IN (11, 12); UPDATE app_user SET daily_new_limit = 0;
      INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, finished_at, started_here)
        VALUES ('mine', 1, 3, '${on(20, 9).toISOString()}', '${on(20, 10).toISOString()}', 1);
      INSERT INTO answer (attempt_id, question_id, is_correct) VALUES ('mine', 101, 0), ('mine', 102, 0), ('mine', 103, 0)`);
  });
  const recall = (card: number, at: Date) =>
    node.raw.exec(`INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating, response_time_ms, new_stability, new_difficulty)
      VALUES ('r${card}', 3, ${card}, '${at.toISOString()}', 'reinforcement', 3, 3, 900, 300, 5)`);

  it('is reminded each day until it is complete, except when only cards of other days are left', async () => {
    const [first] = await read();
    expect(first).toMatchObject({ at: on(20, 19), title: 'Tu plan de refuerzo', path: '/reinforcement/mine', institutionId: 1 });
    recall(10, on(20, 10, 30));
    expect((await days()).slice(0, 2)).toEqual([21, 22]);
    // The second day starts at midnight.
    expect((await days('00:00'))[0]).toBe(21);
    recall(11, on(20, 10, 31));
    recall(12, on(20, 10, 32));
    expect(await read()).toEqual([]);
  });

  it('shares one reminder with the review of the day', async () => {
    due(10, on(21, 9));
    const found = await read();
    expect(found.map((r) => r.at.getDate()).slice(0, 3)).toEqual([20, 21, 22]);
    expect(found[0].path).toBe('/reinforcement/mine');
    expect(found[1]).toMatchObject({ path: '/student', body: 'Tienes tarjetas por repasar. Tu plan de refuerzo te espera en Evaluar.' });
  });

  it('is not reminded in a suspended institution', async () => {
    node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
    expect(await read()).toEqual([]);
  });
});

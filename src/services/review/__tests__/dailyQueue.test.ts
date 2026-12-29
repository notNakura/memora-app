/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../sync/__fixtures__/nodeDb';
import { withForeignKeysOff } from '../../sync/database';
import { getDailyQueue } from '../dailyQueue';
import { applyReview, NEW_CARD, type Rating } from '../fsrs';
import { interleave } from '../queueOrder';

const now = new Date('2026-12-20T15:00:00.000Z');
const DAY = 86_400_000;
const iso = (days: number) => new Date(now.getTime() + days * DAY).toISOString();

/**
 * Student 3 in institutions 1 (subject 1, units 11–13, deck 1 assigned to section 7) and 2 (subject 2, deck 2 added
 * by the student). The two cards of the shared fixture are turned off.
 */
async function openStudy() {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF;
    DELETE FROM card_state; UPDATE card SET is_active = 0;
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'U1'), (12, 1, 2, 'U2'), (13, 1, 3, 'U3');
    INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 7);
    INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'active');
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 2);`);
  const insertCard = raw.prepare("INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (?, ?, ?, 'a', 'b')");
  const insertState = raw.prepare(`INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at)
    VALUES (3, ?, ?, ?, 5, ?, ?)`);
  const add = (id: number, deck: number, unit: number | null = null, state?: { status?: string; stability: number; ago: number; due?: number }) => {
    insertCard.run(id, deck, unit);
    if (state) insertState.run(id, state.status ?? 'review', state.stability, iso(-state.ago), iso(state.due ?? state.stability - state.ago));
  };
  const queue = async () => {
    const result = await getDailyQueue(db, { studentId: 3, now });
    return { ...result, ids: result.cards.map((c) => c.cardId) };
  };
  return { raw, db, add, queue };
}

it('puts the cards most likely to be forgotten first, then the new ones, and leaves out what is not due', async () => {
  const { add, queue } = await openStudy();
  add(101, 1, null, { stability: 10, ago: 12 });
  add(102, 1, null, { stability: 10, ago: 40 });
  add(103, 1, null, { stability: 10, ago: 20 });
  add(104, 1, null, { stability: 10, ago: 3 });
  add(105, 1);
  const result = await queue();
  expect(result.ids).toEqual([102, 103, 101, 105]);
  expect(result).toMatchObject({ reviewCount: 3, newCount: 1 });
  expect(result.cards[0].retrievability).toBeCloseTo((1 + ((19 / 81) * 40) / 10) ** -0.5, 7);
  expect(result.cards[3]).toMatchObject({ retrievability: null, memory: { status: 'new' } });
});

it('takes from the daily limit the new cards already seen today, not practice nor reviews', async () => {
  const { raw, add, queue } = await openStudy();
  raw.exec('UPDATE app_user SET daily_new_limit = 3');
  for (let id = 101; id <= 106; id++) add(id, 1);
  const log = raw.prepare(`INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating,
    response_time_ms, retrievability, new_stability, new_difficulty) VALUES (?, 3, ?, ?, ?, 3, 3, 1000, ?, ?, ?)`);
  expect((await queue()).newCount).toBe(3);
  const today = new Date(now.getTime() - 60_000).toISOString();
  log.run('first', 201, today, 'review', null, 3, 5);
  log.run('again', 201, today, 'review', 0.99, 3, 5);
  log.run('practice', 202, today, 'practice', null, null, null);
  log.run('yesterday', 203, iso(-1), 'review', null, 3, 5);
  expect(await queue()).toMatchObject({ newCount: 2, newSeenToday: 1 });
  raw.exec('UPDATE app_user SET daily_new_limit = 0');
  expect((await queue()).newCount).toBe(0);
});

it('alternates subjects and units without moving a card forward more than the window', async () => {
  const { add, queue } = await openStudy();
  for (let i = 0; i < 4; i++) add(101 + i, 1, null, { stability: 10, ago: 40 - i });
  for (let i = 0; i < 4; i++) add(201 + i, 2, null, { stability: 10, ago: 30 - i });
  for (let i = 0; i < 3; i++) add(301 + i, 1);
  for (let i = 0; i < 3; i++) add(401 + i, 2);
  expect((await queue()).ids).toEqual([101, 201, 102, 202, 103, 203, 104, 204, 301, 401, 302, 402, 303, 403]);

  const topics = (list: [number, number][]) => list.map(([subjectId, unitId], i) => ({ subjectId, unitId, i }));
  const mixed = interleave(topics([[1, 1], [1, 1], [1, 2], [1, 2], [2, 3], [3, 4]]));
  expect(mixed.map((c) => c.i)).toEqual([0, 4, 5, 2, 1, 3]);
  const risky = topics([...Array(30).fill([1, 1]), [2, 2]] as [number, number][]);
  expect(interleave(risky).findIndex((c) => c.i === 30)).toBe(21);
});

it('leaves out the new cards of a unit until 80 % of the previous one is mastered, except with unit_unlock', async () => {
  const { raw, add, queue } = await openStudy();
  for (let i = 0; i < 5; i++) add(101 + i, 1, 11, { status: i < 3 ? 'mastered' : 'review', stability: 30, ago: 1 });
  add(120, 1, 12, { stability: 5, ago: 9 });
  add(121, 1, 12);
  add(130, 1, 13);
  add(140, 1);
  expect(await queue()).toMatchObject({ ids: [120, 140], lockedUnitIds: [12, 13] });
  raw.exec("INSERT INTO unit_unlock (student_id, unit_id, granted_by, reason) VALUES (3, 13, 2, 'Reposo médico')");
  expect(await queue()).toMatchObject({ ids: [120, 140, 130], lockedUnitIds: [12] });
  raw.exec("DELETE FROM unit_unlock; UPDATE card_state SET status = 'mastered' WHERE card_id = 104");
  expect(await queue()).toMatchObject({ ids: [120, 140, 121], lockedUnitIds: [13] });
});

it('keeps the started cards of unit 3 when unit 2 falls below the required mastery', async () => {
  const { raw, add, queue } = await openStudy();
  add(101, 1, 11, { status: 'mastered', stability: 30, ago: 1 });
  for (let i = 0; i < 5; i++) add(111 + i, 1, 12, { status: 'mastered', stability: 30, ago: 1 });
  add(130, 1, 13, { stability: 5, ago: 9 });
  add(131, 1, 13, { status: 'learning', stability: 1, ago: 1 });
  add(132, 1, 13, { stability: 5, ago: 1 });
  add(133, 1, 13);
  expect(await queue()).toMatchObject({ ids: [130, 131, 133], lockedUnitIds: [] });
  raw.exec("UPDATE card_state SET status = 'learning' WHERE card_id IN (111, 112)");
  expect(await queue()).toMatchObject({ ids: [130, 131], newCount: 0, lockedUnitIds: [13] });
});

it('does not bring a card forward to the date its button promised', async () => {
  const { raw, add, queue } = await openStudy();
  // Good gave 3 days to a stability of 2.25, although the goal is crossed after 2.25 days.
  add(101, 1, null, { stability: 2.25, ago: 2, due: 1 });
  add(102, 1, null, { stability: 2.25, ago: 2.9, due: 0.1 });
  add(103, 1, null, { stability: 2.25, ago: 3, due: 0 });
  expect((await queue()).ids).toEqual([103]);

  raw.exec('DELETE FROM card_state; DELETE FROM card WHERE card_id < 200');
  const insertState = raw.prepare(`INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at)
    VALUES (3, ?, ?, ?, ?, ?, ?)`);
  let id = 1000;
  for (let stability = 0.5; stability < 40; stability += 0.5) {
    for (const rating of [2, 3, 4] as Rating[]) {
      const before = { ...NEW_CARD, status: 'review' as const, stability, difficulty: 9, lastReviewAt: new Date(now.getTime() - DAY) };
      const { memory, intervalDays } = applyReview(before, { rating, responseTimeMs: 1, at: now, retention: 0.9 });
      add(++id, 1);
      // One hour before the promised date.
      insertState.run(id, memory.status, memory.stability, memory.difficulty, iso(1 / 24 - intervalDays), iso(1 / 24));
    }
  }
  expect((await queue()).reviewCount).toBe(0);
});

it('brings forward the cards below a goal the student raised', async () => {
  const { raw, add, queue } = await openStudy();
  add(101, 1, null, { stability: 20, ago: 10 });
  add(102, 1, null, { stability: 20, ago: 5 });
  raw.exec('UPDATE app_user SET desired_retention = 0.95');
  expect((await queue()).ids).toEqual([101]);
});

it('waits for a pull that is being written instead of reading half of it', async () => {
  const { raw, db, add, queue } = await openStudy();
  add(101, 1, null, { stability: 10, ago: 12 });
  const pull = withForeignKeysOff(db, async () => {
    raw.exec('UPDATE card SET is_active = 0');
    await new Promise((resolve) => setTimeout(resolve, 5));
    raw.exec('UPDATE card SET is_active = 1 WHERE card_id = 101');
  });
  const [result] = await Promise.all([queue(), pull]);
  expect(result.ids).toEqual([101]);
});

it('brings forward the cards below the goal that the exam raises', async () => {
  const { raw, add, queue } = await openStudy();
  add(101, 1, null, { stability: 20, ago: 10 });
  add(201, 2, null, { stability: 20, ago: 10 });
  expect((await queue()).ids).toEqual([]);
  raw.exec("UPDATE deck_assignment SET exam_date = '2026-12-28'");
  const result = await queue();
  expect(result.ids).toEqual([101]);
  expect(result.cards[0].targetRetention).toBe(0.95);
  raw.exec("UPDATE deck_assignment SET exam_date = '2027-02-28'");
  expect((await queue()).ids).toEqual([]);
});

it('only includes decks the student studies, in active institutions', async () => {
  const { raw, add, queue } = await openStudy();
  raw.exec(`INSERT INTO deck (deck_id, author_id, subject_id, name, is_deleted) VALUES (3, 3, 1, 'Propio', 0), (4, 2, 1, 'Ajeno', 0), (5, 3, 1, 'Borrado', 1)`);
  [1, 2, 3, 4, 5].forEach((deck) => add(100 + deck, deck));
  expect((await queue()).ids.sort()).toEqual([101, 102, 103]);
  raw.exec("UPDATE enrollment SET status = 'left', ended_at = '2026-12-19'; UPDATE institution SET status = 'suspended' WHERE institution_id = 2");
  expect((await queue()).ids).toEqual([103]);
});

it('builds the queue of 5,000 cards in less than one second (RNF-06)', async () => {
  const { raw, add, queue } = await openStudy();
  raw.exec('UPDATE app_user SET daily_new_limit = 200; BEGIN');
  for (let i = 0; i < 5000; i++) {
    add(1000 + i, 1 + (i % 2), i % 2 ? null : 11, i % 5 ? { stability: 5 + (i % 50), ago: 60 + (i % 17) } : undefined);
  }
  raw.exec('COMMIT');
  const start = performance.now();
  const result = await queue();
  const elapsed = performance.now() - start;
  expect(result).toMatchObject({ reviewCount: 4000, newCount: 200 });
  expect(elapsed).toBeLessThan(1000);
});

it('personal decks come with the ones of the institutions, each as a subject of its own', async () => {
  const { raw, add, queue } = await openStudy();
  raw.exec("INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (8, 3, NULL, 'Inglés'), (9, 3, NULL, 'Guitarra'), (10, 2, NULL, 'De otra persona')");
  for (const deck of [1, 8, 9, 10]) for (let i = 0; i < 2; i++) add(deck * 100 + i, deck);
  expect((await queue()).ids).toEqual([100, 800, 900, 101, 801, 901]);
  raw.exec("UPDATE institution SET status = 'suspended'");
  expect((await queue()).ids).toEqual([800, 900, 801, 901]);
});

/**
 * @jest-environment node
 */
import { getDailyQueue } from '../../../services/review';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { readMasteredUnit } from '../../../services/review/mastery';
import { dotsOf, loadProgress, masteryPercent, nextGoal } from '../progressData';
import { emptyTexts, goalTexts, masteredUnitsText, scopeText } from '../progressTexts';

jest.mock('../../../services/sync', () => ({}));

const now = new Date(2026, 11, 23, 15); // Wednesday
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

/** Subject 1 (institution 1): units 11 and 12. Subject 2 (institution 2): unit 21. Deck 1 is assigned, deck 2 added. */
async function openStudy() {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF;
    DELETE FROM card_state; DELETE FROM card;
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'U1'), (12, 1, 2, 'U2'), (21, 2, 1, 'V1');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'active');
    INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 7);
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 2);
    INSERT INTO badge (badge_id, code, name, description) VALUES (1, 'UNIT_MASTERED', 'x', 'x'), (2, 'STREAK_7', 'x', 'x'), (3, 'FIRST_CHALLENGE', 'x', 'x');`);
  let id = 100;
  const cards = (deck: number, unit: number | null, statuses: (string | null)[], reviewedDaysAgo = 1) => {
    for (const status of statuses) {
      id += 1;
      raw.prepare("INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (?, ?, ?, 'a', 'b')").run(id, deck, unit);
      if (status) {
        raw.prepare("INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at) VALUES (3, ?, ?, 30, 5, ?, ?)")
          .run(id, status, daysAgo(reviewedDaysAgo), daysAgo(0));
      }
    }
  };
  const progress = (institutionId: number | null = 1) => loadProgress(db, { userId: 3, institutionId, now });
  return { raw, db, cards, progress };
}

it('counts the cards of the active institution by state, the ones reviewed since Monday, and the closest unit', async () => {
  const { cards, progress } = await openStudy();
  cards(1, 11, ['mastered', 'mastered', 'mastered', 'review'], 1);
  cards(1, 12, ['learning', null], 3);
  cards(1, null, [null, null]);
  cards(2, 21, ['mastered']);
  expect(await progress()).toMatchObject({
    institution: { name: 'UNERG', isSuspended: false },
    total: 8,
    counts: { mastered: 3, review: 1, learning: 1, fresh: 3 },
    mastery: 38,
    reviewedThisWeek: 4,
    masteredUnits: [],
    goal: { kind: 'unit', unit: { number: 1, subjectCode: 'SI3' }, current: 3, target: 4 },
    // From the other institution: the badges are of the whole account.
    badges: { unitMastered: true, sevenDays: false, firstChallenge: false },
  });
  expect(await progress(2)).toMatchObject({ total: 1, mastery: 100, masteredUnits: [{ number: 1, subjectCode: 'ING1' }], goal: { kind: 'streak', target: 7 } });
});

it('counts the same cards as the queue: not the ones of decks the person cannot see, does not study or that were deleted', async () => {
  const { raw, db, cards, progress } = await openStudy();
  cards(1, 11, [null, null]);
  const same = async (expected: number) => {
    expect((await progress()).total).toBe(expected);
    expect((await getDailyQueue(db, { studentId: 3, now })).cards).toHaveLength(expected);
  };
  await same(2);
  raw.exec('UPDATE card SET is_active = 0 WHERE card_id = 101');
  await same(1);
  for (const [off, on] of [
    ['UPDATE deck SET is_hidden = 1', 'UPDATE deck SET is_hidden = 0'],
    ['UPDATE deck SET is_deleted = 1', 'UPDATE deck SET is_deleted = 0'],
    ["UPDATE enrollment SET status = 'rejected'", "UPDATE enrollment SET status = 'active'"],
    ["UPDATE institution SET status = 'suspended'", "UPDATE institution SET status = 'active'"],
  ]) {
    raw.exec(off);
    await same(0);
    raw.exec(on);
    await same(1);
  }
  // Its author still studies a deck that moderation hid.
  raw.exec('UPDATE deck SET is_hidden = 1, author_id = 3');
  await same(1);
});

it('a unit is mastered with all its cards in all the decks, not with 80 %, and stops being it', async () => {
  const { raw, cards, progress } = await openStudy();
  raw.exec('INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (5, 3, 1, \'Propio\')');
  cards(1, 11, Array(9).fill('mastered'));
  cards(5, 11, ['review']);
  expect(await progress()).toMatchObject({ mastery: 90, masteredUnits: [], badges: { unitMastered: false }, goal: { current: 9, target: 10 } });
  raw.exec("UPDATE card_state SET status = 'mastered'");
  expect(await progress()).toMatchObject({ mastery: 100, masteredUnits: [{ number: 1 }], badges: { unitMastered: true } });
  // The server already gave the badge: it stays when a card is forgotten, but the unit is not mastered now.
  raw.exec("INSERT INTO user_badge (student_id, badge_id) VALUES (3, 1); UPDATE card_state SET status = 'learning' WHERE card_id = 101");
  expect(await progress()).toMatchObject({ masteredUnits: [], badges: { unitMastered: true } });
});

it('a unit mastered without connection keeps its badge if a card is forgotten before sending, and then the server decides', async () => {
  const { raw, db, cards } = await openStudy();
  cards(1, 11, ['mastered', 'learning']);
  const earned = async (hasSeenMastered: boolean) =>
    (await loadProgress(db, { userId: 3, institutionId: 1, now, hasSeenMastered })).badges.unitMastered;
  raw.exec("INSERT INTO pending_change (table_name, record_id, operation, payload_json, user_id) VALUES ('review_log', 'r', 'insert', '{}', 3)");
  expect([await earned(false), await earned(true)]).toEqual([false, true]);
  // An unsent practice gives no badge.
  raw.exec(`UPDATE pending_change SET payload_json = '{"source":"practice"}'`);
  expect(await earned(true)).toBe(false);
  raw.exec(`UPDATE pending_change SET payload_json = '{"source":"review"}'`);
  expect(await earned(true)).toBe(true);
  raw.exec("UPDATE pending_change SET rejected_reason = 'x'");
  expect(await earned(true)).toBe(false);
});

it('finds the unit a card completes, in all the decks, and the unit to go on with', async () => {
  const { raw, db, cards } = await openStudy();
  raw.exec("INSERT INTO unit (unit_id, subject_id, number, name) VALUES (13, 1, 3, 'U3')");
  cards(1, 11, ['mastered', 'mastered']); // 101, 102
  cards(1, 12, ['mastered']); // 103
  cards(1, 13, ['review']); // 104
  cards(1, null, ['mastered']); // 105
  cards(2, 21, ['mastered']); // 106
  const unit = (cardId: number) => readMasteredUnit(db, 3, cardId);
  expect(await unit(101)).toEqual({ unitId: 11, number: 1, subjectCode: 'SI3', total: 2, nextNumber: 3 });
  expect(await unit(106)).toMatchObject({ number: 1, subjectCode: 'ING1', nextNumber: null });
  expect([await unit(104), await unit(105)]).toEqual([null, null]);
  raw.exec("INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (300, 1, 11, 'a', 'b')");
  expect(await unit(101)).toBeNull();
  expect(await unit(103)).toMatchObject({ number: 2, nextNumber: 3 });
  raw.exec('UPDATE card SET is_active = 0 WHERE card_id = 104');
  expect(await unit(103)).toMatchObject({ nextNumber: 1 });
});

it('gives the badge of seven days from the best streak, before and after the server sends it', async () => {
  const { raw, progress } = await openStudy();
  expect(await progress()).toMatchObject({ streak: null, bestStreak: 0, goal: null });
  raw.exec("INSERT INTO streak (student_id, current_days, best_streak, last_activity_date, freezes_available) VALUES (3, 2, 7, '2026-12-23', 1)");
  const offline = await progress();
  expect(offline).toMatchObject({ streak: { currentDays: 2, freezesAvailable: 1 }, bestStreak: 7, badges: { sevenDays: true } });
  raw.exec('INSERT INTO user_badge (student_id, badge_id) VALUES (3, 2), (3, 3), (4, 1)');
  expect((await progress()).badges).toEqual({ unitMastered: false, sevenDays: true, firstChallenge: true });
});

it('reads thousands of cards at once', async () => {
  const { raw, cards, progress } = await openStudy();
  raw.exec('BEGIN');
  cards(1, 11, Array.from({ length: 10_000 }, (_, i) => (i % 3 ? 'review' : 'mastered')));
  raw.exec('COMMIT');
  const start = performance.now();
  expect((await progress()).total).toBe(10_000);
  expect(performance.now() - start).toBeLessThan(1000);
});

it('chooses the goal among the units and says how much is missing', () => {
  const unit = (unitId: number, mastered: number, review: number, total: number) =>
    ({ institutionId: 1, unitId, unitNumber: unitId, subjectCode: 'SI3', total, mastered, review, learning: 0, recent: 0 });
  const goal = nextGoal([unit(1, 0, 0, 5), unit(2, 3, 1, 4), unit(3, 1, 0, 4), unit(4, 4, 0, 4)], 0, false)!;
  expect(goalTexts(goal)).toEqual({ title: 'Dominar la Unidad 2 de SI3', count: '3 / 4', detail: 'Te falta 1 tarjeta por dominar.' });
  expect(nextGoal([unit(2, 0, 0, 4), unit(1, 0, 0, 5)], 0, false)).toMatchObject({ unit: { number: 1 } });
  expect(goalTexts(nextGoal([unit(4, 4, 0, 4)], 3, false)!)).toEqual({ title: 'Repasar siete días seguidos', count: '3 / 7', detail: 'Te faltan 4 días.' });
  expect(nextGoal([unit(4, 4, 0, 4)], 3, true)).toBeNull();
  const units = [1, 2, 3, 4, 5].map((number) => ({ number, subjectCode: 'SI3' }));
  expect(masteredUnitsText(units.slice(0, 1))).toBe('Unidad dominada ahora: Unidad 1 de SI3.');
  expect(masteredUnitsText(units)).toMatch(/Unidad 3 de SI3 y 2 más\.$/);
});

it('never rounds up to 100 %, and shares the points without losing a state', () => {
  expect([masteryPercent(999, 1000), masteryPercent(1000, 1000), masteryPercent(1, 1000)]).toEqual([99, 100, 0]);
  expect(dotsOf([22, 18, 8, 12])).toEqual([22, 18, 8, 12]);
  const dots = dotsOf([5000, 1, 0, 1]);
  expect(dots).toEqual([58, 1, 0, 1]);
});

it('the personal decks count with the active institution, and still do without it or while it is suspended', async () => {
  const { raw, cards, progress } = await openStudy();
  raw.exec("INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (9, 3, NULL, 'Inglés')");
  cards(1, 11, ['learning']);
  cards(9, null, ['mastered', null]);
  const both = await progress();
  expect(both).toMatchObject({ total: 3, hasPersonal: true });
  expect(scopeText(both)).toBe('Tus tarjetas en UNERG y en tus mazos propios');
  raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  for (const data of [await progress(), await progress(null)]) {
    expect(data).toMatchObject({ total: 2, mastery: 50, goal: { kind: 'streak' } });
    expect(emptyTexts(data)).toBeNull();
    expect(scopeText(data)).toBe('Las tarjetas de tus mazos propios');
  }
});

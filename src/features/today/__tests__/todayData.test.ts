/**
 * @jest-environment node
 */
import { getDailyQueue, recordReview } from '../../../services/review';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { loadToday } from '../todayData';
import { compositionText, doneText, greeting, inDays } from '../todayTexts';

jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('../../../services/sync', () => ({
  ...jest.requireActual('../../../services/sync/recordChange'),
  newRecordId: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID(),
}));

const now = new Date(2026, 11, 20, 15);
const input = { userId: 3, institutionIds: [1, 2], activeInstitutionId: 1, now };

/** Institution 1: deck 1 assigned to section 7. Institution 2: deck 2 added by the student. */
async function openStudy() {
  const { raw, db } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF;
    DELETE FROM card_state; UPDATE card SET is_active = 0;
    INSERT INTO section (section_id, subject_id, term_id, name, join_code) VALUES (7, 1, 1, 'Sección 1', 'AAAAAA');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'active');
    INSERT INTO deck_assignment (deck_id, section_id, exam_date) VALUES (1, 7, '2027-01-02');
    INSERT INTO deck_subscription (student_id, deck_id, exam_date) VALUES (3, 2, '2026-12-23');`);
  const card = (id: number, deck: number, state?: { difficulty: number; averageMs?: number; leech?: number; dueInDays?: number }) => {
    raw.prepare("INSERT INTO card (card_id, deck_id, front, back) VALUES (?, ?, 'a', 'b')").run(id, deck);
    if (!state) return;
    const at = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
    raw.prepare(`INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at, avg_response_ms, is_leech)
      VALUES (3, ?, 'review', 10, ?, ?, ?, ?, ?)`)
      .run(id, state.difficulty, at(state.dueInDays ? -1 : -12), at(state.dueInDays ?? -2), state.averageMs ?? null, state.leech ?? 0);
  };
  return { raw, db, card };
}

it('counts the same cards as the session, of every institution, and splits them', async () => {
  const { db, card } = await openStudy();
  card(101, 1);
  card(102, 1, { difficulty: 5, averageMs: 60_000 });
  card(103, 1, { difficulty: 6.5, averageMs: 120_000 });
  card(201, 2, { difficulty: 5, leech: 1, averageMs: 60_000 });
  card(202, 2);
  card(203, 2, { difficulty: 5, averageMs: 30_000, dueInDays: 30 });

  const today = await loadToday(db, input);
  const queue = await getDailyQueue(db, { studentId: 3, now });
  expect(today.review.total).toBe(queue.cards.length);
  // 60 + 120 + 60 s of the reviews, and the average of the four times (67.5 s) for each new card.
  expect(today.review).toEqual({ total: 5, fresh: 2, difficult: 2, known: 1, minutes: 6 });
  expect(today.summary).toBeNull();
});

it('shows the nearest exam of any institution, and the decks of the active one', async () => {
  const { raw, db } = await openStudy();
  const today = await loadToday(db, input);
  expect(today.exam).toEqual({ subjectName: 'Inglés 1', days: 3 });
  expect(today.decks.map((d) => [d.name, d.daysToExam])).toEqual([['Modelo ER', 13]]);
  raw.exec('UPDATE deck_subscription SET exam_date = NULL; UPDATE deck_assignment SET exam_date = NULL');
  expect((await loadToday(db, input)).exam).toBeNull();
});

it('after the last review it says what was done and what comes tomorrow, with the streak', async () => {
  const { db, card } = await openStudy();
  card(102, 1, { difficulty: 5, averageMs: 5000 });
  card(203, 2, { difficulty: 5, dueInDays: 1 });
  expect((await loadToday(db, input)).review).toMatchObject({ total: 1, minutes: 1 });
  await recordReview(db, { studentId: 3, cardId: 102, rating: 3, responseTimeMs: 5000, now });
  expect(await loadToday(db, input)).toMatchObject({
    streakDays: 1, review: { total: 0 }, summary: { reviewed: 1, tomorrow: 1 }, hasNoDecks: false,
  });
});

it('tells apart having no decks from having nothing to review, and gives no time without averages', async () => {
  const { raw, db, card } = await openStudy();
  card(101, 1);
  expect((await loadToday(db, input)).review).toMatchObject({ total: 1, minutes: null });
  raw.exec('DELETE FROM deck_assignment');
  expect(await loadToday(db, input)).toMatchObject({ review: { total: 0 }, decks: [], hasNoDecks: false });
  raw.exec('DELETE FROM deck_subscription');
  expect(await loadToday(db, input)).toMatchObject({ exam: null, hasNoDecks: true });
});

it('a deck of an archived section is still reviewed, so finishing it is not having no decks', async () => {
  const { raw, db, card } = await openStudy();
  raw.exec('DELETE FROM deck_subscription; UPDATE section SET is_archived = 1');
  card(101, 1);
  expect(await loadToday(db, input)).toMatchObject({ review: { total: 1 }, decks: [], hasNoDecks: false });
  await recordReview(db, { studentId: 3, cardId: 101, rating: 4, responseTimeMs: 5000, now });
  expect(await loadToday(db, input)).toMatchObject({ review: { total: 0 }, summary: { reviewed: 1 }, hasNoDecks: false });
  raw.exec("UPDATE enrollment SET status = 'pending'");
  expect(await loadToday(db, input)).toMatchObject({ hasNoDecks: true });
});

it('says whether they are in a section, which may have no decks yet', async () => {
  const { raw, db } = await openStudy();
  raw.exec('DELETE FROM deck_subscription; DELETE FROM deck_assignment');
  expect(await loadToday(db, input)).toMatchObject({ hasNoDecks: true, inSection: true });
  raw.exec('UPDATE section SET is_archived = 1');
  expect(await loadToday(db, input)).toMatchObject({ inSection: false });
  raw.exec("UPDATE section SET is_archived = 0; UPDATE enrollment SET status = 'pending'");
  expect(await loadToday(db, input)).toMatchObject({ inSection: false });
});

it('writes the greeting, the composition and what to do next', () => {
  const at = (hour: number) => new Date(2026, 11, 20, hour);
  expect([4, 5, 12, 19].map((h) => greeting(at(h), 'Luis Alberto'))).toEqual([
    'Buenas noches, Luis', 'Buenos días, Luis', 'Buenas tardes, Luis', 'Buenas noches, Luis',
  ]);
  expect(greeting(at(9), null)).toBe('Buenos días');
  expect([0, 1, 12].map(inDays)).toEqual(['hoy', 'mañana', 'en 12 días']);
  expect(compositionText({ total: 25, fresh: 8, difficult: 5, known: 12, minutes: 12 })).toBe('8 nuevas · 5 difíciles · 12 de repaso · unos 12 min');
  expect(compositionText({ total: 1, fresh: 1, difficult: 0, known: 0, minutes: null })).toBe('1 nueva');
  expect(doneText({ reviewed: 3, fresh: 0, failed: 0, tomorrow: 1 })).toBe('Hoy repasaste 3 tarjetas. Mañana te espera 1 tarjeta. Vuelve entonces.');
  expect(doneText({ reviewed: 0, fresh: 0, failed: 0, tomorrow: 0 })).toBe(
    'No tienes tarjetas por repasar. Mañana no tienes tarjetas pendientes. Las próximas aparecerán aquí.',
  );
});

it('without any institution, the personal decks are there with their exam', async () => {
  const { raw, db } = await openStudy();
  raw.exec(`INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (9, 3, NULL, 'Inglés');
    INSERT INTO card (card_id, deck_id, front, back) VALUES (901, 9, 'house', 'casa');
    INSERT INTO deck_subscription (student_id, deck_id, exam_date) VALUES (3, 9, '2026-12-21');`);
  const today = await loadToday(db, { ...input, institutionIds: [], activeInstitutionId: null });
  expect(today).toMatchObject({ exam: { subjectName: 'Inglés', days: 1 }, decks: [{ name: 'Inglés' }], hasNoDecks: false });
  expect((await loadToday(db, input)).decks.map((d) => d.name)).toEqual(['Inglés', 'Modelo ER']);
});

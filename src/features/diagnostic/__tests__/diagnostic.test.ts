/**
 * @jest-environment node
 */
import type { PullResponse, PushRequest, SyncApi } from '../../../services/api/sync';
import { getDailyQueue, getStreak, recordReview } from '../../../services/review';
import { countPending, syncNow } from '../../../services/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { readAssessments } from '../../assessments/assessmentList';
import { loadResults } from '../../assessments/attemptResults';
import { settleAttempts } from '../../assessments/attempts';
import { addCard, addDeck, addDiagnostic } from '../__fixtures__/diagnostics';
import { answerDiagnostic, endDiagnostic, onScreen, openDiagnostic, readDeckOffer, readReviewOffers, settleDiagnostics } from '../diagnostic';

jest.mock('expo-sqlite', () => ({ useSQLiteContext: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));

const start = new Date('2026-12-20T15:00:00.000Z');
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);
let node: Awaited<ReturnType<typeof openNodeDb>>;

/** Deck 5, with cards 501 to 506 and a diagnostic of the first three. */
beforeEach(async () => {
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  addDeck(node.raw, 5, 'Redes');
  addDiagnostic(node.raw, 9, 5, [501, 502, 503]);
});

const open = async (deckId = 5) => (await openDiagnostic(node.db, { studentId: 3, now: start }, deckId))!;
/** Answers each question right (true), wrong (false) or "No lo sé todavía" (null), one every 10 seconds. */
async function answerAll(answers: (boolean | null)[], timeMs = 8000) {
  let view = await open();
  for (const [i, answer] of answers.entries()) {
    const card = Number(view.question!.prompt.slice(-3));
    const optionId = answer === null ? null : card * 10 + (answer ? 1 : 2);
    view = (await answerDiagnostic(node.db, { studentId: 3, attemptId: view.attemptId, now: later(10 * (i + 1)) }, { questionId: view.question!.questionId, optionId, timeMs }))!;
  }
  return view;
}
const states = () => node.all('SELECT card_id AS id, status, stability AS s, last_review_at AS at, due_at AS due, avg_response_ms AS ms FROM card_state WHERE card_id > 100 ORDER BY card_id').map((r) => ({ ...r }));
const queued = () => node.all<{ t: string; op: string; p: string }>('SELECT table_name AS t, operation AS op, payload_json AS p FROM pending_change ORDER BY change_id');
const offer = () => readDeckOffer(node.db, 3, 5);

it('leaves the right answers in review as the server does, and every other card new', async () => {
  expect(await offer()).toMatchObject({ deckId: 5, deckName: 'Redes', questions: 3 });
  const view = await answerAll([true, false, null]);
  expect(view).toMatchObject({ isFinished: true, answered: 3, known: 1, toLearn: 5, question: null });
  // First stability of a Good and three days with a goal of 0.90: memora-api, test/diagnostic.test.ts.
  expect(states()).toEqual([{ id: 501, status: 'review', s: 3.17, at: later(30).toISOString(), due: '2026-12-23T15:00:30.000Z', ms: 8000 }]);

  // In the order of the contract, and nothing that only the server writes.
  expect(queued().map(({ t, op }) => `${t} ${op}`)).toEqual(['attempt insert', 'answer insert', 'answer insert', 'answer insert', 'attempt update']);
  const payloads = queued().map(({ p }) => JSON.parse(p));
  expect(payloads[0]).toMatchObject({ assessment_id: 9, student_id: 3, attempt_number: 1, started_at: start.toISOString() });
  expect(payloads.slice(1, 4).map((p) => [p.selected_option_id, p.response_time_ms])).toEqual([[5011, 8000], [5022, 8000], [null, 8000]]);
  expect(payloads[4]).toEqual({ attempt_id: view.attemptId, finished_at: later(30).toISOString() });
});

it('uses the exam goal, 30 seconds for an answer without time, and the card behind a corrected question', async () => {
  // 502 was corrected: its question shows the inactive copy 550. 503 too, but the phone does not know its card yet.
  addCard(node.raw, 5, 550, false);
  addCard(node.raw, 5, 551, false);
  node.raw.exec(`UPDATE question SET card_id = 550 WHERE card_id = 502; UPDATE question SET card_id = 551, review_card_id = NULL WHERE card_id = 503;
    UPDATE deck_subscription SET exam_date = '2026-12-28' WHERE deck_id = 5;`);
  await answerAll([true, true, true], 0);
  expect(states().map(({ id, status, due, ms }) => ({ id, status, due, ms }))).toEqual([
    { id: 501, status: 'review', due: '2026-12-21T15:00:30.000Z', ms: 30_000 },
    { id: 502, status: 'review', due: '2026-12-21T15:00:30.000Z', ms: 30_000 },
  ]);
});

it('leaving halfway keeps what was answered, ends the attempt and does not offer it again', async () => {
  const { attemptId } = await answerAll([true]);
  expect(await endDiagnostic(node.db, { studentId: 3, attemptId, now: later(15) })).toBe(true);
  expect(states()).toMatchObject([{ id: 501, status: 'review', at: later(15).toISOString() }]);
  expect(await endDiagnostic(node.db, { studentId: 3, attemptId, now: later(20) })).toBe(false);
  expect(queued().filter(({ op }) => op === 'update')).toHaveLength(1);
  // The author corrects a card and the server makes another sample.
  node.raw.exec("UPDATE assessment SET status = 'closed'");
  addDiagnostic(node.raw, 10, 5, [504, 505, 506]);
  expect(await offer()).toBeNull();
  expect(await readReviewOffers(node.db, 3, [], later(20))).toEqual([]);
});

it('ends the one left open when the application closed, but not the one on screen', async () => {
  await answerAll([true]);
  onScreen.add(5);
  expect(await settleDiagnostics(node.db, 3, later(60))).toBe(false);
  onScreen.clear();
  expect(await settleAttempts(node.db, 3, later(60))).toBe(false);
  expect(await settleDiagnostics(node.db, 3, later(60))).toBe(true);
  expect(states()).toMatchObject([{ id: 501, status: 'review' }]);
  expect(await settleDiagnostics(node.db, 3, later(60))).toBe(false);
});

it('goes on with the sample that was started, whatever its status becomes', async () => {
  await answerAll([true]);
  node.raw.exec("UPDATE assessment SET status = 'draft'");
  expect(await open()).toMatchObject({ answered: 1, question: { prompt: 'Pregunta 502' } });
});

it('is offered only for decks not started, in the order of the review, unless it was skipped', async () => {
  addDeck(node.raw, 6, 'Bases de datos');
  addDiagnostic(node.raw, 11, 6, [601, 602]);
  addDeck(node.raw, 7, 'Sin diagnóstica');
  const offers = async (skipped: number[] = []) => (await readReviewOffers(node.db, 3, skipped, start)).map((o) => o.deckId).sort();
  expect(await offers()).toEqual([5, 6]);
  expect(await offers([6])).toEqual([5]);
  // The review of today does not reach any new card.
  node.raw.exec('UPDATE app_user SET daily_new_limit = 0');
  expect(await offers()).toEqual([]);
  expect(await offer()).not.toBeNull();
  // Studied, even with a card outside the sample.
  await recordReview(node.db, { studentId: 3, cardId: 506, now: start, rating: 1, responseTimeMs: 5000 });
  expect(await offer()).toBeNull();
  node.raw.exec("UPDATE institution SET status = 'suspended'");
  expect(await readDeckOffer(node.db, 3, 6)).toBeNull();
});

it('is not in Evaluar nor in the results, and does not count for the streak or the new cards of the day', async () => {
  await answerAll([true, true, false]);
  const now = later(60);
  expect(await readAssessments(node.db, { userId: 3, institutionId: 1, now })).toEqual([]);
  expect(await loadResults(node.db, { userId: 3, assessmentId: 9, now })).toEqual([]);
  expect((await getStreak(node.db, 3, now))?.currentDays ?? 0).toBe(0);
  const queue = await getDailyQueue(node.db, { studentId: 3, now });
  expect(queue.newSeenToday).toBe(0);
  expect(queue.cards.map((c) => c.cardId).filter((id) => id > 100).sort()).toEqual([503, 504, 505, 506]);
});

describe('when the server refuses it', () => {
  const reason = 'No tienes acceso a esa evaluación.';
  /** Refuses everything of the attempt; the download brings `tables`. */
  const sync = (tables: PullResponse['tables']) => {
    const api: SyncApi = {
      push: async (_token: string, body: PushRequest) => ({ results: body.changes.map((c) => ({ id: c.id, status: 'rejected' as const, reason })), conflicts: 0 }),
      pull: async () => ({ cursor: '2026-12-20T16:00:00', tables }),
    } as SyncApi;
    return syncNow({ db: node.db, api, call: (fn) => fn('token'), userId: 3, device: 'Web – Memora' });
  };

  it('says nothing, leaves the cards new and does not offer the new sample', async () => {
    await answerAll([true, true, true]);
    addDiagnostic(node.raw, 10, 5, [504, 505, 506]);
    const sample = { assessment_id: 10, deck_id: 5, type: 'diagnostic', status: 'published', title: 'Evaluación diagnóstica' };
    for (let i = 0; i < 2; i++) expect((await sync({ assessment: [sample] })).notices).toEqual([]);
    expect(states()).toEqual([]);
    expect(await countPending(node.db, 3)).toMatchObject({ total: 0, unsent: 0 });
    expect(await offer()).toBeNull();
    expect(await openDiagnostic(node.db, { studentId: 3, now: later(60) }, 5)).toMatchObject({ startedHere: false, question: null });
    // The deck is studied as always.
    expect((await readReviewOffers(node.db, 3, [], later(60)))).toEqual([]);
    expect((await getDailyQueue(node.db, { studentId: 3, now: later(60) })).cards.some((c) => c.cardId === 501)).toBe(true);
  });

  it('also when another account synced on this phone before it was sent', async () => {
    await answerAll([true, true, true]);
    const pull: SyncApi['pull'] = async () => ({ cursor: '2026-12-20T15:30:00', tables: { assessment: [], question: [], deck: [], card: [] } });
    await syncNow({ db: node.db, api: { push: jest.fn(), pull }, call: (fn) => fn('token'), userId: 4, device: 'Web – Memora' });
    expect(states()).toHaveLength(3);
    await sync({ assessment: [], question: [] });
    expect(states()).toEqual([]);
    // Nothing waits any more: the next download takes the questions away.
    await sync({ question: [] });
    expect(node.all('SELECT question_id FROM question')).toEqual([]);
  });

  it('keeps what another phone presented, with its cards, and a review made here since', async () => {
    await answerAll([true, true, false]);
    await recordReview(node.db, { studentId: 3, cardId: 502, now: later(90), rating: 3, responseTimeMs: 5000 });
    const other = { attempt_id: 'other', assessment_id: 9, student_id: 3, attempt_number: 1, started_at: '2026-12-20T10:00:00', finished_at: '2026-12-20T10:05:00', mastery_pct: 33.33 };
    const card = { student_id: 3, card_id: 503, status: 'review', stability: 3.17, difficulty: 5.28, format: 'choice', last_review_at: '2026-12-20T10:05:00', due_at: '2026-12-23T10:05:00', lapses: 0, avg_response_ms: 4000, is_leech: false };
    expect((await sync({ attempt: [other], card_state: [card] })).notices).toEqual([]);
    expect(node.all('SELECT attempt_id, started_here FROM attempt').map((r) => ({ ...r }))).toEqual([{ attempt_id: 'other', started_here: 0 }]);
    expect(states().map(({ id, at }) => ({ id, at }))).toEqual([{ id: 502, at: later(90).toISOString() }, { id: 503, at: '2026-12-20T10:05:00' }]);
    expect(await offer()).toBeNull();
  });
});

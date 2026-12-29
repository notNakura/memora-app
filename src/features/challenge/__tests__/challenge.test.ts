/**
 * @jest-environment node
 */
// A Reto de dominio over the real SQLite schema and the real sync engine; only the server is a double.
import type { PullResponse, PushRequest, SyncApi } from '../../../services/api/sync';
import { challengeStore } from '../../../services/challengeStore';
import { recordReview } from '../../../services/review';
import { syncNow } from '../../../services/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { loadProgress } from '../../progress/progressData';
import { addCard, addCards, seedDecks } from '../__fixtures__/stableCards';
import { addTime, answerChallenge, type ChallengeView, openChallenge, pauseChallenge, postpone, readOffer } from '../challenge';
import { readResult } from '../challengeResult';

const mockSecure = new Map<string, string>();
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockSecure.set(key, value),
}));

const T0 = new Date(2026, 11, 20, 10);
const after = (days: number, seconds = 0) => new Date(T0.getTime() + days * 86_400_000 + seconds * 1000);
let node: Awaited<ReturnType<typeof openNodeDb>>;
beforeEach(async () => {
  mockSecure.clear();
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  seedDecks(node.raw);
});

const offer = (now = T0) => readOffer(node.db, { studentId: 3, now });
const open = (now = T0) => openChallenge(node.db, { studentId: 3, now });
const step = (view: ChallengeView, now = T0) => ({ studentId: 3, challengeId: view.challengeId, now });
const answer = async (view: ChallengeView, right: boolean, usedMs = 3000, now = T0) => {
  const { cardId } = view.question!;
  return (await answerChallenge(node.db, step(view, now), { cardId, optionId: cardId * 10 + (right ? 1 : 2), usedMs }))!;
};
const finish = async (view: ChallengeView, wrong = 0) => {
  for (let i = 0, next = view; ; i += 1) {
    next = await answer(next, i >= wrong);
    if (!next.question) return next;
  }
};
const badge = async () => (await loadProgress(node.db, { userId: 3, institutionId: 1, now: T0 })).badges.firstChallenge;
const row = () => node.all('SELECT * FROM challenge')[0];

describe('which cards it asks', () => {
  it('takes at most 15 mastered or very stable cards, the most doubtful first, from every institution', async () => {
    addCards(node.raw, 101, 14, T0);
    addCard(node.raw, 201, T0, { deck: 2, status: 'review', stability: 22 });
    addCard(node.raw, 202, T0, { deck: 2, stability: 300 });
    expect(await offer()).toEqual({ kind: 'new', cards: 15, minutes: 2, beforeExam: false, secondsPerQuestion: 8 });
    const view = (await open())!;
    expect(view).toMatchObject({ total: 15, answered: 0, question: { limitMs: 8000, usedMs: 0 } });
    const { cards } = (await challengeStore.get(3)).run!;
    expect(cards).toContain(201);
    expect(cards).not.toContain(202);
    expect(row()).toMatchObject({ total_time_sec: 120, time_per_question_sec: 8, extra_time_sec: 0, pauses: 0, finished_at: null });
  });

  it('leaves out the ones that are not known, were reviewed today or have no four options with one right answer', async () => {
    addCards(node.raw, 101, 8, T0);
    expect(await offer()).toMatchObject({ cards: 8, minutes: 1 });
    addCard(node.raw, 120, T0, { status: 'review', stability: 21 });
    addCard(node.raw, 121, T0, { status: 'learning' });
    addCard(node.raw, 122, T0, { reviewedAt: after(0, -600) });
    addCard(node.raw, 123, T0, { type: 'ordering' });
    addCard(node.raw, 124, T0, { type: 'image_occlusion' });
    addCard(node.raw, 125, T0, { options: [] });
    addCard(node.raw, 126, T0, { options: ['a', 'b', 'c'] });
    addCard(node.raw, 127, T0, { options: ['a', 'b', 'c', 'B '] });
    // The author marked another option, but this one is the answer of the card.
    addCard(node.raw, 128, T0, { options: ['a', 'respuesta 128', 'c', 'd'] });
    expect(await offer()).toMatchObject({ cards: 8 });
  });

  it('follows the decks of the daily queue, without the ones of a suspended institution', async () => {
    addCards(node.raw, 101, 7, T0);
    addCard(node.raw, 201, T0, { deck: 2 });
    expect(await offer()).toMatchObject({ cards: 8 });
    for (const [off, on] of [
      ["UPDATE institution SET status = 'suspended' WHERE institution_id = 2", "UPDATE institution SET status = 'active'"],
      ['UPDATE deck SET is_hidden = 1 WHERE deck_id = 2', 'UPDATE deck SET is_hidden = 0'],
      ["UPDATE enrollment SET status = 'left', ended_at = '2026-12-01'", "UPDATE enrollment SET status = 'active'"],
    ]) {
      node.raw.exec(off);
      expect(await offer()).toBeNull();
      node.raw.exec(on);
    }
    expect(await readOffer(node.db, { studentId: 4, now: T0 })).toBeNull();
  });
});

describe('when it is proposed', () => {
  it('waits a week after the last one, and three days after leaving it for later', async () => {
    addCards(node.raw, 101, 20, T0);
    await postpone(node.db, { studentId: 3, now: T0 });
    expect(await offer(after(2.9))).toBeNull();
    expect(await open(after(2.9))).toBeNull();
    expect(await offer(after(3))).toMatchObject({ kind: 'new' });
    // A clock that was ahead for a while must not silence it for good.
    expect(await offer(after(-1))).toMatchObject({ kind: 'new' });
    await finish((await open(after(3)))!);
    addCards(node.raw, 201, 20, T0, { deck: 2 });
    expect(await offer(after(9.9))).toBeNull();
    expect(await offer(after(10.1))).toMatchObject({ kind: 'new' });
  });

  it.each([
    ['an exam', "UPDATE deck_assignment SET exam_date = '2026-12-27'"],
    ['an assessment', `INSERT INTO assessment (assessment_id, deck_id, section_id, type, status, title, opens_at, closes_at)
      VALUES (1, 1, 7, 'teacher', 'published', 'x', '2026-12-27T12:00:00', '2026-12-29T12:00:00')`],
  ])('is proposed sooner, and only with its cards, when %s is near', async (_, sql) => {
    addCards(node.raw, 101, 20, T0, { stability: 200 });
    addCards(node.raw, 201, 20, T0, { deck: 2 });
    await open();
    node.raw.exec(sql);
    expect(await offer(after(2))).toBeNull();
    expect(await offer(after(4))).toMatchObject({ kind: 'new', beforeExam: true });
    await open(after(4));
    expect((await challengeStore.get(3)).run!.cards.every((id) => id < 200)).toBe(true);
  });

  it('does not count an assessment that was already taken', async () => {
    addCards(node.raw, 101, 20, T0);
    await open();
    node.raw.exec(`INSERT INTO assessment (assessment_id, deck_id, section_id, type, status, title) VALUES (1, 1, 7, 'teacher', 'published', 'x')`);
    expect(await offer(after(4))).toMatchObject({ beforeExam: true });
    node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, attempt_number, started_at) VALUES ('t', 1, 3, 1, '2026-12-21T12:00:00')");
    expect(await offer(after(4))).toBeNull();
  });
});

describe('answers', () => {
  it('a right one on time moves the next review away and a wrong one sends the card back, each saved once with its review', async () => {
    addCards(node.raw, 101, 8, T0);
    const first = (await open())!;
    const [right, wrong] = (await challengeStore.get(3)).run!.cards;
    const due = (id: number) => node.all<{ status: string; due_at: string }>(`SELECT status, due_at FROM card_state WHERE card_id = ${id}`)[0];
    const before = due(right);
    const second = await answer(first, true);
    // The second tap of a double tap: that question is no longer on screen.
    expect(await answer(first, false)).toEqual(second);
    expect(second).toMatchObject({ answered: 1, confirmed: 1, total: 8, question: { cardId: wrong } });
    expect(due(right).status).toBe('mastered');
    expect(due(right).due_at > before.due_at).toBe(true);
    expect(await answer(second, false)).toMatchObject({ answered: 2, confirmed: 1 });
    expect(due(wrong).status).toBe('learning');
    expect(node.all('SELECT card_id, selected_option_id AS o, response_time_ms AS ms, confirmed FROM challenge_card ORDER BY rowid')).toEqual([
      { card_id: right, o: right * 10 + 1, ms: 3000, confirmed: 1 },
      { card_id: wrong, o: wrong * 10 + 2, ms: 3000, confirmed: 0 },
    ]);
    expect(node.all('SELECT card_id, source, rating, challenge_id FROM review_log ORDER BY rowid')).toEqual([
      { card_id: right, source: 'challenge', rating: 3, challenge_id: first.challengeId },
      { card_id: wrong, source: 'challenge', rating: 1, challenge_id: first.challengeId },
    ]);
  });

  it('time out is a failure without an option, and so is an answer that comes after the limit', async () => {
    addCards(node.raw, 101, 8, T0);
    const first = (await open())!;
    const second = (await answerChallenge(node.db, step(first), { cardId: first.question!.cardId, optionId: null, usedMs: 8000 }))!;
    expect(await answer(second, true, 8400)).toMatchObject({ answered: 2, confirmed: 0 });
    expect(node.all('SELECT selected_option_id AS o, response_time_ms AS ms, confirmed FROM challenge_card')).toEqual([
      { o: null, ms: 8000, confirmed: 0 },
      { o: null, ms: 8000, confirmed: 0 },
    ]);
  });

  it('is all or nothing: if the card of the challenge is not saved, neither is its review', async () => {
    addCards(node.raw, 101, 8, T0);
    const view = (await open())!;
    node.raw.exec("CREATE TRIGGER fail BEFORE INSERT ON challenge_card BEGIN SELECT RAISE(ABORT, 'disk full'); END;");
    await expect(answer(view, true)).rejects.toThrow('disk full');
    expect(node.all('SELECT * FROM review_log')).toEqual([]);
    expect(node.all("SELECT * FROM pending_change WHERE table_name <> 'challenge'")).toEqual([]);
    node.raw.exec('DROP TRIGGER fail');
    expect(await answer(view, true)).toMatchObject({ answered: 1 });
  });

  it('skips, without failing them, the cards that can no longer be asked', async () => {
    addCards(node.raw, 101, 5, T0);
    addCards(node.raw, 201, 5, T0, { deck: 2 });
    let view = (await open())!;
    node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 2");
    view = (await open())!;
    expect(view).toMatchObject({ total: 5 });
    // One of them was reviewed in Hoy while the challenge was paused.
    const { cardId } = view.question!;
    await recordReview(node.db, { studentId: 3, cardId, now: after(0, 60), rating: 3, responseTimeMs: 4000 });
    view = await answer(view, true, 3000, after(0, 90));
    expect(view).toMatchObject({ total: 4, answered: 0 });
    expect(view.question!.cardId).not.toBe(cardId);
    await finish(view);
    expect(node.all('SELECT * FROM challenge_card')).toHaveLength(4);
  });
});

describe('time', () => {
  it('multiplies by the factor of the person', async () => {
    addCards(node.raw, 101, 15, T0);
    node.raw.exec('UPDATE app_user SET time_factor = 1.5');
    expect(await offer()).toMatchObject({ minutes: 3 });
    expect(await open()).toMatchObject({ question: { limitMs: 12_000 } });
    expect(row()).toMatchObject({ total_time_sec: 180, time_per_question_sec: 12 });
  });

  it('a pause keeps the time used, extra time is added to that question only, and both are recorded', async () => {
    addCards(node.raw, 101, 8, T0);
    let view = (await open())!;
    const { cardId, options } = view.question!;
    await pauseChallenge(node.db, step(view), { cardId, usedMs: 5000 });
    // Closed and opened hours later: the same question, in the same order, with the same time left.
    view = (await open(after(0, 7200)))!;
    expect(view.question).toEqual({ cardId, options, prompt: `Pregunta ${cardId}`, limitMs: 8000, usedMs: 5000 });
    await addTime(node.db, step(view));
    view = (await addTime(node.db, step(view)))!;
    expect(view.question).toMatchObject({ limitMs: 24_000, usedMs: 5000 });
    await pauseChallenge(node.db, step(view), { cardId, usedMs: 9000 });
    expect((await open())!.question).toMatchObject({ limitMs: 24_000, usedMs: 9000 });
    view = await answer(view, true, 20_000);
    expect(view).toMatchObject({ confirmed: 1, question: { limitMs: 8000, usedMs: 0 } });
    expect(row()).toMatchObject({ pauses: 2, extra_time_sec: 16 });
  });

  it('a pause that comes after the limit does not save the question', async () => {
    addCards(node.raw, 101, 8, T0);
    const view = (await open())!;
    expect(await pauseChallenge(node.db, step(view), { cardId: view.question!.cardId, usedMs: 9000 })).toMatchObject({ answered: 1, confirmed: 0, question: { usedMs: 0 } });
    expect(row()).toMatchObject({ pauses: 1 });
  });
});

describe('left halfway', () => {
  it('goes on for a day without repeating answers; after that, or with "Ahora no", what was not asked does not count', async () => {
    addCards(node.raw, 101, 10, T0);
    const view = await answer(await answer((await open())!, true), true);
    expect(await offer(after(0.9))).toEqual({ kind: 'paused', left: 8 });
    expect(await open(after(0.9))).toEqual(view);
    expect(await offer(after(1.1))).toBeNull();
    await postpone(node.db, { studentId: 3, now: after(0.9) });
    expect(await offer(after(0.9))).toBeNull();
    expect(node.all('SELECT * FROM review_log')).toHaveLength(2);
    // Two right answers of ten are not a challenge passed.
    expect(row()).toMatchObject({ finished_at: null });
    expect(await badge()).toBe(false);
  });

  it('belongs to the account that started it', async () => {
    addCards(node.raw, 101, 10, T0);
    const view = (await open())!;
    expect(await openChallenge(node.db, { studentId: 4, now: T0 })).toBeNull();
    expect(await answerChallenge(node.db, { ...step(view), studentId: 4 }, { cardId: view.question!.cardId, optionId: null, usedMs: 0 })).toBeNull();
    expect(node.all('SELECT * FROM challenge_card')).toEqual([]);
  });
});

describe('end', () => {
  it('earns the badge without connection only when every card is confirmed, and only the first time', async () => {
    addCards(node.raw, 101, 8, T0);
    const failed = await finish((await open())!, 1);
    expect(failed).toMatchObject({ answered: 8, confirmed: 7, question: null });
    const result = await readResult(node.db, 3, failed.challengeId);
    expect(result).toMatchObject({ confirmed: 7, earnsBadge: false });
    expect(result.failed).toEqual([{ cardId: expect.any(Number), front: expect.stringMatching(/^Pregunta/), back: expect.stringMatching(/^Respuesta/) }]);
    expect(await badge()).toBe(false);

    addCards(node.raw, 201, 8, T0, { deck: 2 });
    const passed = await finish((await open(after(8)))!);
    expect(await readResult(node.db, 3, passed.challengeId)).toEqual({ confirmed: passed.total, failed: [], earnsBadge: true });
    expect(await badge()).toBe(true);
    // The server refused one of its cards: only it can say.
    node.raw.exec(`UPDATE pending_change SET rejected_reason = 'x' WHERE record_id LIKE '${passed.challengeId}:%'`);
    expect(await badge()).toBe(false);
    node.raw.exec("INSERT INTO badge (badge_id, code, name, description) VALUES (3, 'FIRST_CHALLENGE', 'x', 'x'); INSERT INTO user_badge (student_id, badge_id) VALUES (3, 3)");
    expect(await badge()).toBe(true);
  });

  it('sends the challenge, then each review before its card, and the end last', async () => {
    addCards(node.raw, 101, 8, T0);
    let view = (await open())!;
    await pauseChallenge(node.db, step(view), { cardId: view.question!.cardId, usedMs: 1000 });
    view = await finish(view);
    const sent: PushRequest['changes'] = [];
    const api: SyncApi = {
      push: async (_token, body) => {
        sent.push(...body.changes);
        return { results: body.changes.map((c) => ({ id: c.id, status: 'applied' as const })), conflicts: 0 };
      },
      pull: async () => ({ cursor: 'c', tables: {} }) as unknown as PullResponse,
    };
    await syncNow({ db: node.db, api, call: (fn) => fn('t'), userId: 3, device: 'Web' });
    const order = sent.map((c) => c.table).filter((table) => table !== 'streak');
    expect(order).toEqual(['challenge', 'challenge', ...Array(8).fill(['review_log', 'card_state', 'challenge_card']).flat(), 'challenge']);
    expect(sent.filter((c) => c.table === 'challenge').at(-1)).toMatchObject({ op: 'update', payload: { challenge_id: view.challengeId, finished_at: T0.toISOString() } });
    expect(node.all('SELECT * FROM pending_change')).toEqual([]);
    expect(await badge()).toBe(true);
  });
});

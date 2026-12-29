/**
 * @jest-environment node
 */
// Personal decks (deck.subject_id null) belong to no institution: only to their author, and whatever happens to the
// institutions of the person or to the other accounts of the phone does not touch them.
import { TO_VERSION_8 } from '../../../db/__fixtures__/oldPhones';
import { readDeckOffer } from '../../../features/diagnostic/diagnostic';
import { readPracticeCards } from '../../../features/practice/practiceCards';
import { loadSessionCard } from '../../../features/review/sessionData';
import { imagesApi } from '../../api/images';
import { type DeckInput, decksApi } from '../../api/decks';
import type { PullResponse, PushRequest } from '../../api/sync';
import { getDailyQueue } from '../../review/dailyQueue';
import { readStudiedUnits } from '../../review/mastery';
import { openNodeDb, seedTwoInstitutions } from '../__fixtures__/nodeDb';
import { deleteEdit, type DraftDeck, listDrafts, readDraft, readEdit, saveDraft, saveEdit } from '../deckDrafts';
import { recordChange } from '../recordChange';
import { syncNow } from '../syncNow';

jest.mock('expo-sqlite', () => ({}));

const LUIS = 3;
const ANA = 4;
const NOW = new Date('2026-12-20T15:00:00.000Z');

/** What the server sends to Luis of his personal deck 90 (card 900, already in review). */
const PERSONAL: PullResponse['tables'] = {
  deck: [{ deck_id: 90, author_id: LUIS, subject_id: null, source_deck_id: null, name: 'Inglés', description: null, visibility: 'private', is_hidden: false, is_deleted: false }],
  card: [{ card_id: 900, deck_id: 90, unit_id: null, type: 'basic', front: 'house', back: 'casa', is_active: true, version: 1 }],
  card_option: [{ option_id: 9000, card_id: 900, text: 'casa', is_correct: true }],
  card_state: [{ student_id: LUIS, card_id: 900, status: 'review', stability: 3, difficulty: 5, due_at: '2026-12-19T10:00:00', last_review_at: '2026-12-16T10:00:00' }],
};
const user = (id: number) => ({ app_user: [{ user_id: id, email: `${id}@gmail.com` }] });
const nothing = { membership: [], institution: [], area: [], subject: [] };
const inUnerg = (status: string, membership = 'active') => ({
  membership: [{ membership_id: 5, user_id: LUIS, institution_id: 1, role: 'student', status: membership }],
  institution: membership === 'active' ? [{ institution_id: 1, name: 'UNERG', type: 'university', join_code: 'UNERGK26', status, created_by: 1 }] : [],
  area: membership === 'active' ? [{ area_id: 1, institution_id: 1, name: 'Sistemas' }] : [],
  subject: membership === 'active' ? [{ subject_id: 1, area_id: 1, code: 'SI3', name: 'SI III' }] : [],
});

let fixture: Awaited<ReturnType<typeof openNodeDb>>;
let tables: PullResponse['tables'];
let pull: jest.Mock<Promise<PullResponse>>;
let pushed: PushRequest['changes'];
beforeEach(async () => {
  jest.restoreAllMocks();
  fixture = await openNodeDb();
  tables = { ...user(LUIS), ...nothing, ...PERSONAL };
  pushed = [];
  pull = jest.fn(async () => ({ cursor: 'c1', tables }));
});
const sync = (userId = LUIS) =>
  syncNow({
    db: fixture.db,
    api: {
      push: async (_, { changes }) => {
        pushed.push(...changes);
        return { results: changes.map(({ id }) => ({ id, status: 'applied' as const })), conflicts: 0 };
      },
      pull,
    },
    call: (fn) => fn('tok'),
    userId,
    device: 'Android',
  });
const queue = async (studentId = LUIS) => (await getDailyQueue(fixture.db, { studentId, now: NOW })).cards.map((c) => c.cardId);
const review = (id: string) =>
  recordChange(fixture.db, 'review_log', id, 'insert', {
    review_id: id, student_id: LUIS, card_id: 900, occurred_at: '2026-12-20T14:00:00.000Z', source: 'review', rating: 3, applied_rating: 3,
    response_time_ms: 4000, new_stability: 7, new_difficulty: 5, is_synced: false,
  });
const pending = () => fixture.all<{ record_id: string }>('SELECT record_id FROM pending_change ORDER BY change_id').map((row) => row.record_id);
const personalDeck = (name = 'Francés'): DraftDeck => ({
  name, subjectId: null, visibility: 'private', cards: [{ type: 'basic', unitId: null, front: 'maison', back: 'casa', options: [] }],
});

it('asks for them only when the table of the phone admits them', async () => {
  await sync();
  expect(pull).toHaveBeenLastCalledWith('tok', null, { personalDecks: true });
  fixture.raw.exec(`DELETE FROM deck; ${TO_VERSION_8}`);
  tables = { ...user(LUIS), ...nothing };
  await sync();
  expect(pull).toHaveBeenLastCalledWith('tok', 'c1', { personalDecks: false });
});

it('without any institution they are reviewed and practised, also offline', async () => {
  expect((await sync()).result).toBe('success');
  expect(await queue()).toEqual([900]);
  expect(await readPracticeCards(fixture.db, { studentId: LUIS, deckId: 90, unit: 'all' })).toEqual([900]);
  expect(await loadSessionCard(fixture.db, LUIS, 900)).toMatchObject({ topic: 'Inglés', isPersonal: true });
  expect(await readStudiedUnits(fixture.db, LUIS, NOW)).toEqual([
    { institutionId: null, unitId: null, unitNumber: null, subjectCode: null, total: 1, mastered: 0, review: 1, learning: 0, recent: 0 },
  ]);
});

it('joining an institution, its suspension and leaving it change nothing of them, and what was not sent is sent', async () => {
  await sync();
  const mine = () => fixture.all(`SELECT d.name, d.subject_id, c.front, s.status, s.stability FROM deck d JOIN card c USING (deck_id)
    JOIN card_state s USING (card_id) WHERE d.deck_id = 90`).map((row) => ({ ...row }));
  const before = mine();
  await saveDraft(fixture.db, { userId: LUIS, institutionId: null }, 'draft', { deck: personalDeck(), publish: false, newId: () => 'client' });
  await saveEdit(fixture.db, { userId: LUIS, institutionId: null }, 90, { name: 'Inglés 2' });

  for (const access of [inUnerg('active'), inUnerg('suspended'), inUnerg('active', 'removed')]) {
    // Reviewed while the change was on its way.
    const id = `r-${pushed.length}`;
    tables = { ...user(LUIS), ...access, ...PERSONAL };
    pull.mockImplementationOnce(async () => {
      await review(id);
      return { cursor: 'c2', tables };
    });
    const { notices } = await sync();
    expect(notices.join()).not.toMatch(/sin enviar/);
    expect(pending()).toEqual(['draft', 'edit:90', id]);
    expect(await queue()).toEqual([900]);
    await sync();
    expect(pushed.at(-1)).toMatchObject({ recordId: id });
    expect(mine()).toEqual(before);
  }
});

it('another account neither sees nor reviews them, and does not take what their author has not sent', async () => {
  await sync();
  await review('r1');
  await saveDraft(fixture.db, { userId: LUIS, institutionId: null }, 'draft', { deck: personalDeck(), publish: true, newId: () => 'client' });
  // Ana opens her session offline: the rows of Luis are still there.
  expect(await queue(ANA)).toEqual([]);
  fixture.raw.exec('PRAGMA foreign_keys = OFF; INSERT INTO deck_subscription (student_id, deck_id) VALUES (4, 90); PRAGMA foreign_keys = ON;');
  expect(await queue(ANA)).toEqual([]);
  expect(await readPracticeCards(fixture.db, { studentId: ANA, deckId: 90, unit: 'all' })).toEqual([]);
  expect(await loadSessionCard(fixture.db, ANA, 900)).toBeNull();
  fixture.raw.exec(`PRAGMA foreign_keys = OFF; DELETE FROM card_state;
    INSERT INTO assessment (assessment_id, deck_id, type, status, title) VALUES (5, 90, 'diagnostic', 'published', 'Diagnóstica');
    INSERT INTO question (question_id, assessment_id, card_id, position) VALUES (50, 5, 900, 1); PRAGMA foreign_keys = ON;`);
  expect(await readDeckOffer(fixture.db, LUIS, 90)).toMatchObject({ deckName: 'Inglés', questions: 1 });
  expect(await readDeckOffer(fixture.db, ANA, 90)).toBeNull();
  expect(await listDrafts(fixture.db, { userId: ANA, institutionId: null })).toEqual([]);
  expect(await readDraft(fixture.db, { userId: ANA, institutionId: null }, 'draft')).toBeNull();

  const create = jest.spyOn(decksApi, 'create').mockResolvedValue({ deck: { deckId: 91 } });
  tables = { ...user(ANA), ...nothing, deck: [], card: [], card_option: [], deck_subscription: [], card_state: [] };
  await sync(ANA);
  expect(fixture.all('SELECT * FROM deck')).toEqual([]);
  expect(pushed).toEqual([]);
  expect(create).not.toHaveBeenCalled();

  tables = { ...user(LUIS), ...nothing, ...PERSONAL };
  await sync();
  expect(pushed.map((c) => c.recordId)).toEqual(['r1']);
  expect(create).toHaveBeenCalledTimes(1);
  expect(await queue()).toEqual([900]);
});

it('a draft without an institution is published as a personal deck, and is seen from every institution', async () => {
  seedTwoInstitutions(fixture.raw);
  const request = jest.spyOn(decksApi, 'create').mockResolvedValue({ deck: { deckId: 91 } });
  await saveDraft(fixture.db, { userId: LUIS, institutionId: null }, 'mine', { deck: personalDeck(), publish: true, newId: () => 'client' });
  await saveDraft(fixture.db, { userId: LUIS, institutionId: 1 }, 'unerg', { deck: { ...personalDeck('SQL') }, publish: false, newId: () => 'other' });
  const seen = async (institutionId: number | null) =>
    (await listDrafts(fixture.db, { userId: LUIS, institutionId })).map((d) => [d.draftId, d.isPersonal]);
  expect(await seen(1)).toEqual([['unerg', false], ['mine', true]]);
  expect(await seen(2)).toEqual([['mine', true]]);
  expect(await seen(null)).toEqual([['mine', true]]);
  expect(await readDraft(fixture.db, { userId: LUIS, institutionId: 2 }, 'mine')).toMatchObject({ isPersonal: true });
  expect(await readDraft(fixture.db, { userId: LUIS, institutionId: null }, 'unerg')).toBeNull();

  tables = { ...user(LUIS) };
  await sync();
  const sent: DeckInput & { clientId: string } = { ...(personalDeck() as DeckInput), clientId: 'client' };
  expect(request.mock.calls).toEqual([['tok', null, sent]]);
  expect(pending()).toEqual(['unerg']);
});

it('the unsaved changes of a personal deck are not those of another deck of an institution', async () => {
  const [mine, unerg] = [{ userId: LUIS, institutionId: null }, { userId: LUIS, institutionId: 1 }];
  await saveEdit(fixture.db, mine, 90, { name: 'a' });
  await saveEdit(fixture.db, mine, 90, { name: 'b' });
  expect(await readEdit(fixture.db, mine, 90)).toEqual({ name: 'b' });
  expect(await readEdit(fixture.db, unerg, 90)).toBeNull();
  await deleteEdit(fixture.db, mine, 90);
  expect(pending()).toEqual([]);
});

it('its routes are the ones of the account', async () => {
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
  global.fetch = fetchMock as unknown as typeof fetch;
  await decksApi.create('tok', null, { ...(personalDeck() as DeckInput), clientId: 'c' });
  await decksApi.update('tok', null, 90, { name: 'x' });
  await decksApi.delete('tok', null, 90);
  await imagesApi.upload('tok', null, { type: 'image/png', bytes: new Uint8Array() } as unknown as Parameters<typeof imagesApi.upload>[2]);
  expect(fetchMock.mock.calls.map(([url, { method }]) => `${method} ${new URL(url).pathname}`)).toEqual([
    'POST /me/decks', 'PATCH /me/decks/90', 'DELETE /me/decks/90', 'POST /me/images',
  ]);
});

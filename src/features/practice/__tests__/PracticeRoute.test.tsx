// Free practice (CU-20) over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getDailyQueue, getStreak } from '../../../services/review';
import { ApiError } from '../../../services/api/client';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { loadProgress } from '../../progress/progressData';
import { type Reminder, upcoming } from '../../reminders/upcoming';
import { loadDaySummary } from '../../review/sessionData';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
let mockParams: { deckId: string; unit?: string };
const mockRouter = { canGoBack: () => true, back: jest.fn(), replace: jest.fn() };
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockParams }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined }));
const mockSession = {
  user: { id: 3, memberships: [{ institutionId: 1, role: 'student', status: 'active' }] },
  activeInstitutionId: 1,
  withAccess: jest.fn(),
};
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));
jest.mock('expo-file-system', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneFiles'));
jest.mock('expo-haptics', () => ({
  selectionAsync: async () => undefined,
  notificationAsync: async () => undefined,
  impactAsync: async () => undefined,
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

import { PracticeRoute } from '../routes';

const start = new Date('2026-12-20T15:00:00.000Z');
const daysAgo = (days: number) => new Date(start.getTime() - days * 86_400_000).toISOString();
const BANNER = 'Práctica libre: no cambia tus próximos repasos.';
const NEW_FACE_MS = 600;
const sync = jest.fn(async () => undefined);
let unregister: () => void;
let db: Awaited<ReturnType<typeof openNodeDb>>;

/** Deck 1: unit 1 with card 10 (started, not due for days) and unit 2, locked, with card 12 (new). */
beforeEach(async () => {
  jest.clearAllMocks();
  mockParams = { deckId: '1' };
  mockSession.user = { id: 3, memberships: [{ institutionId: 1, role: 'student', status: 'active' }] };
  unregister = registerSyncRunner(sync);
  jest.useFakeTimers({ now: start, doNotFake: ['nextTick', 'queueMicrotask'] });
  db = await openNodeDb();
  mockDb = db.db;
  seedTwoInstitutions(db.raw);
  db.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 1);
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'U1'), (12, 1, 2, 'U2');
    UPDATE card SET front = 'Primera', back = 'uno', unit_id = 11 WHERE card_id = 10;
    INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (12, 1, 12, 'Segunda', 'dos');
    UPDATE card_state SET status = 'review', stability = 20, difficulty = 5, avg_response_ms = 6000,
      last_review_at = '${daysAgo(1)}', due_at = '${daysAgo(-19)}' WHERE card_id = 10;
    INSERT INTO streak (student_id, current_days, best_streak, last_activity_date) VALUES (3, 6, 6, '2026-12-19');`);
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 200; i++) await Promise.resolve();
  });
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
async function open(params: typeof mockParams = { deckId: '1' }) {
  mockParams = params;
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <PracticeRoute />
    </SafeAreaProvider>,
  );
  await settle();
  await wait(NEW_FACE_MS);
}
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
  await wait(NEW_FACE_MS);
};
const answer = async (rating: string) => {
  await press(/^(Ver respuesta|Comprobar)$/);
  await press(rating);
};
const logs = () =>
  db.all<{ card_id: number }>('SELECT card_id, source, rating, applied_rating, new_stability, new_difficulty FROM review_log ORDER BY card_id, rowid');
const reminders = async () => {
  const found: (Reminder | null)[] = [];
  for await (const { reminder } of upcoming(db.db, { userId: 3, institutionIds: [1], time: '19:00' }, start)) found.push(reminder);
  return found;
};
/** Everything the student sees that comes from their reviews. */
const everythingElse = async () => ({
  states: db.all('SELECT * FROM card_state ORDER BY card_id'),
  streakRow: db.all('SELECT * FROM streak'),
  badges: db.all('SELECT * FROM user_badge'),
  streak: await getStreak(db.db, 3, start),
  queue: await getDailyQueue(db.db, { studentId: 3, now: start }),
  summary: await loadDaySummary(db.db, 3, start),
  progress: await loadProgress(db.db, { userId: 3, institutionId: 1, now: start, hasSeenMastered: true }),
  reminders: await reminders(),
});

it('practices the whole deck with nothing due, says that it changes nothing and it does not', async () => {
  const before = await everythingElse();
  expect(before.queue.cards).toEqual([]);
  await open();
  expect(screen.getByText('1 / 2')).toBeTruthy();
  expect(screen.getByText(BANNER)).toBeTruthy();
  await press('Ver respuesta');
  // It schedules nothing: no intervals nor the reason why it is due.
  expect(screen.getByText(BANNER)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /, en / })).toBeNull();
  expect(screen.queryByText('¿Por qué veo esta tarjeta?')).toBeNull();
  await press('Bien');
  await answer('Bien');

  const kept = { source: 'practice', rating: 3, applied_rating: 3, new_stability: null, new_difficulty: null };
  expect(logs()).toEqual([{ card_id: 10, ...kept }, { card_id: 12, ...kept }]);
  // Only the answers wait to be sent.
  expect(db.all("SELECT table_name, operation, json_extract(payload_json, '$.source') AS source FROM pending_change")).toEqual(
    Array(2).fill({ table_name: 'review_log', operation: 'insert', source: 'practice' }),
  );
  expect(await everythingElse()).toEqual(before);
});

it('ends with a summary, without repeating the failed cards, and practices again from the first one', async () => {
  await open();
  await answer('Otra vez');
  expect(screen.getByText('2 / 2')).toBeTruthy();
  await answer('Fácil');
  expect(screen.getByRole('header', { name: '¡Práctica terminada!' })).toBeTruthy();
  expect(screen.getByText('Tus próximos repasos siguen igual.')).toBeTruthy();
  expect(screen.getByLabelText('2 tarjetas practicadas')).toBeTruthy();
  expect(screen.getByLabelText('1 tarjeta recordada')).toBeTruthy();
  expect(screen.getByLabelText('1 tarjeta con Otra vez')).toBeTruthy();

  await press('Practicar otra vez');
  expect(screen.getByText('1 / 2')).toBeTruthy();
  await answer('Bien');
  await answer('Bien');
  expect(screen.getByLabelText('2 tarjetas recordadas')).toBeTruthy();
  expect(logs()).toHaveLength(4);
  await press('Listo');
  expect(mockRouter.back).toHaveBeenCalled();
});

it('practices one unit, even a locked one, which stays locked', async () => {
  const locked = async () => (await getDailyQueue(db.db, { studentId: 3, now: start })).lockedUnitIds;
  expect(await locked()).toEqual([12]);
  await open({ deckId: '1', unit: '12' });
  expect(screen.getByText('1 / 1')).toBeTruthy();
  expect(screen.getByText('Segunda')).toBeTruthy();
  await answer('Fácil');
  expect(screen.getByLabelText('1 tarjeta practicada')).toBeTruthy();
  expect(logs().map((l) => l.card_id)).toEqual([12]);
  expect(await locked()).toEqual([12]);
});

it.each([
  ['basic', 'Primera', 'uno', 'recall'],
  ['basic', 'Primera', 'uno', 'choice'],
  ['basic', 'Primera', 'uno', 'typing'],
  ['cloze', 'El ____ es uno', 'uno', 'recall'],
  ['image_occlusion', 'Zona 1', 'uno', 'recall'],
  ['ordering', 'Ordena', '1FN|2FN|3FN', 'recall'],
  ['ordering', 'Ordena', '1FN|2FN|3FN', 'order'],
])('works with a %s card (%s, %s, %s)', async (type, front, back, mode) => {
  db.raw.prepare('UPDATE card SET type = ?, front = ?, back = ? WHERE card_id = 10').run(type, front, back);
  if (mode === 'choice') db.raw.exec("INSERT INTO card_option (card_id, text, is_correct) VALUES (10, 'uno', 1), (10, 'tres', 0)");
  if (mode === 'typing') db.raw.exec("UPDATE card_state SET format = 'typing' WHERE card_id = 10");
  await open({ deckId: '1', unit: '11' });
  if (mode === 'choice') await fireEvent.press(screen.getByRole('radio', { name: 'uno' }));
  if (mode === 'typing') await fireEvent.changeText(screen.getByLabelText('Escribe la respuesta'), 'UNO');
  if (mode === 'order') for (const step of ['1FN', '2FN', '3FN']) await fireEvent.press(screen.getByRole('button', { name: `${step}, sin número` }));
  await press(mode === 'recall' ? 'Ver respuesta' : 'Comprobar');
  if (mode !== 'recall') expect(screen.getByText(mode === 'order' ? 'Los ordenaste bien.' : 'Respuesta correcta.')).toBeTruthy();
  if (type === 'ordering') expect(screen.getByLabelText('Paso 3: 3FN')).toBeTruthy();
  await press('Bien');
  expect(screen.getByText('¡Práctica terminada!')).toBeTruthy();
  expect(logs()).toMatchObject([{ card_id: 10, source: 'practice', rating: 3 }]);
});

it('leaving halfway keeps and sends what was answered, and the review of the day is the same', async () => {
  db.raw.exec(`UPDATE card_state SET due_at = '${daysAgo(0)}' WHERE card_id = 10`);
  const before = await everythingElse();
  expect(before.queue.cards.map((c) => c.cardId)).toEqual([10]);
  await open();
  await answer('Bien');
  await press('Cerrar práctica');
  expect(mockRouter.back).toHaveBeenCalled();
  await screen.unmount();
  expect(sync).toHaveBeenCalledTimes(1);
  expect(logs()).toHaveLength(1);
  expect(await everythingElse()).toEqual(before);
});

it.each([
  ['a deck that is no longer studied', 'DELETE FROM deck_subscription'],
  ['a suspended institution', "UPDATE institution SET status = 'suspended'"],
])('says that there is nothing to practice in %s', async (_case, change) => {
  db.raw.exec(change);
  await open();
  expect(screen.getByText('No hay tarjetas para practicar')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Practicar otra vez' })).toBeNull();
  await press('Volver');
  expect(mockRouter.back).toHaveBeenCalled();
});

it('when no image could be downloaded says so, and trying again offers those cards', async () => {
  db.raw.exec(`UPDATE card SET type = 'image_occlusion', image_id = 'img-' || card_id,
    image_zones = '[{"x":0,"y":0,"width":0.5,"height":0.5,"text":"Zona"}]' WHERE deck_id = 1`);
  mockSession.withAccess.mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
  await open();
  await press('Dejarla para después');
  expect(screen.getByText(/Volverá la próxima vez que practiques/)).toBeTruthy();
  await press('Dejarla para después');
  expect(screen.getByRole('header', { name: 'Faltan las imágenes' })).toBeTruthy();
  await press('Intentar de nuevo');
  expect(screen.getByLabelText('Tarjeta 1 de 2')).toBeTruthy();

  // One practiced and the other left: both are back in the next round.
  await answer('Bien');
  await press('Dejarla para después');
  expect(screen.getByRole('header', { name: '¡Práctica terminada!' })).toBeTruthy();
  await press('Practicar otra vez');
  expect(screen.getByLabelText('Tarjeta 1 de 2')).toBeTruthy();
  expect(logs()).toHaveLength(1);
});

it.each([
  ['removed from their only institution', []],
  ['now a teacher there', [{ institutionId: 1, role: 'teacher', status: 'active' }]],
])('someone %s goes on with the open practice and leaves', async (_case, memberships) => {
  await open();
  await press('Ver respuesta');
  mockSession.user = { id: 3, memberships };
  await screen.rerender(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <PracticeRoute />
    </SafeAreaProvider>,
  );
  await settle();
  await press('Bien');
  expect(screen.getByText('2 / 2')).toBeTruthy();
  await press('Cerrar práctica');
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

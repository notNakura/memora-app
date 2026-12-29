// Progreso (15) over the real SQLite schema: only the router and the signed-in user are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockRouter = { push: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true };
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useRouter: () => mockRouter, useFocusEffect: (effect: () => void) => useEffect(effect, [effect]), useLocalSearchParams: () => ({}) };
});
const STUDENT = { institutionId: 1, role: 'student', status: 'active' };
const mockSession = { user: { id: 3, memberships: [STUDENT] }, activeInstitutionId: 1 };
const mockSynced = new Set<() => void>();
jest.mock('../../../services/sync', () => ({
  ...jest.requireActual('../../../services/sync'),
  onSyncFinished: (reload: () => void) => {
    mockSynced.add(reload);
    return () => mockSynced.delete(reload);
  },
}));
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

import { ProgressRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let raw: Awaited<ReturnType<typeof openNodeDb>>['raw'];

beforeEach(async () => {
  jest.clearAllMocks();
  mockSession.user = { id: 3, memberships: [STUDENT] };
  const node = await openNodeDb();
  mockDb = node.db;
  raw = node.raw;
  seedTwoInstitutions(raw);
  raw.exec(`PRAGMA foreign_keys = OFF; INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 1);
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'U1'); UPDATE card SET unit_id = 11 WHERE card_id = 10`);
});

const ui = () => (
  <SafeAreaProvider initialMetrics={metrics}>
    <ProgressRoute />
  </SafeAreaProvider>
);
const open = () => render(ui());

it('says everything in words: mastery, states, goal, streak and badges, and what belongs to the whole account', async () => {
  raw.exec(`INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (11, 1, 11, 'a', 'b');
    UPDATE card_state SET status = 'mastered', stability = 30, difficulty = 5 WHERE card_id = 10;
    INSERT INTO streak (student_id, current_days, best_streak, last_activity_date, freezes_available) VALUES (3, 1, 8, '2020-01-01', 2)`);
  await open();
  expect(await screen.findByLabelText('Dominio general: 50 % de tus tarjetas dominadas')).toBeTruthy();
  expect(screen.getByText('Tus tarjetas en UNERG')).toBeTruthy();
  expect(screen.getByLabelText('Dominadas: 1 tarjeta')).toBeTruthy();
  expect(screen.getByLabelText('Nuevas: 1 tarjeta')).toBeTruthy();
  expect(screen.getByLabelText('Próximo logro: Dominar la Unidad 1 de SI3. 1 de 2. Te falta 1 tarjeta por dominar.')).toBeTruthy();
  expect(screen.getByText(/^Son de toda tu cuenta/)).toBeTruthy();
  expect(screen.getByText('Racha de 0 días')).toBeTruthy();
  expect(screen.getByText('2 congelaciones disponibles para un día sin repasar')).toBeTruthy();
  expect(screen.getByLabelText('Insignia Siete días seguidos: lograda')).toBeTruthy();
  expect(screen.getByLabelText('Insignia Unidad dominada: pendiente')).toBeTruthy();
  expect(screen.getByLabelText('Insignia Primer reto superado: pendiente')).toBeTruthy();
  // Nothing to press but the way back: there is no reto to open yet.
  expect(screen.getAllByRole('button')).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
  expect(mockRouter.back).toHaveBeenCalled();
});

it('without reviews or without cards it says what to do', async () => {
  const view = await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Empezar a repasar' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/review');
  expect(screen.getByText('Racha')).toBeTruthy();
  await view.unmount();

  raw.exec('DELETE FROM deck_subscription');
  const none = await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Ir a Mazos' }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/student/decks');
  expect(screen.queryByText('Tu memoria')).toBeNull();
  await none.unmount();

  raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await open();
  expect(await screen.findByText('Institución suspendida')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ir a Mazos' })).toBeNull();
});

it.each([
  ['removed', []],
  ['who stays in another one', [{ ...STUDENT, institutionId: 2 }]],
])('someone %s with Progreso open never reads an empty name, and can leave', async (_case, memberships) => {
  const view = await open();
  expect(await screen.findByText('Tus tarjetas en UNERG')).toBeTruthy();
  // What the next sync leaves on the phone.
  raw.exec(`DELETE FROM deck_subscription; DELETE FROM card_state; DELETE FROM membership WHERE institution_id = 1;
    DELETE FROM institution WHERE institution_id = 1;
    INSERT INTO sync_log (user_id, device, result, cursor) VALUES (3, 'x', 'success', 'c')`);
  mockSession.user = { id: 3, memberships };
  await view.rerender(ui());
  await act(async () => mockSynced.forEach((reload) => reload()));
  expect(await screen.findByText('Ya no estás en esta institución')).toBeTruthy();
  expect(screen.queryByText(/^Tus tarjetas en/)).toBeNull();
  expect(screen.queryByText(/cuánto dominas/)).toBeNull();
  expect(screen.getByText('Racha e insignias')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
  expect(mockRouter.back).toHaveBeenCalled();
});

// The reinforcement plan (14 and 12) over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { addAssessment, seedSection } from '../__fixtures__/assessments';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), replace: jest.fn() };
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-haptics', () => ({
  selectionAsync: async () => undefined,
  notificationAsync: async () => undefined,
  impactAsync: async () => undefined,
  NotificationFeedbackType: {},
  ImpactFeedbackStyle: {},
}));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ attemptId: 'mine' }),
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
const mockUser = { id: 3, memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null }] };
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: mockUser, activeInstitutionId: 1 }) }));

import { AssessRoute, AttemptRoute, ReinforcementRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let node: Awaited<ReturnType<typeof openNodeDb>>;
const runSync = jest.fn(async () => undefined);
let unregister: () => void;

/** An attempt with its three questions failed: cards 10, 11 and 12, one per day. */
beforeEach(async () => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date('2026-12-20T15:00:00.000Z'), doNotFake: ['nextTick', 'queueMicrotask'] });
  unregister = registerSyncRunner(runSync);
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
  node.raw.exec('UPDATE card SET is_active = 1');
  addAssessment(node.raw, 1, { title: 'Unidad 2' });
  node.raw.exec(`INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, finished_at, started_here)
      VALUES ('mine', 1, 3, '2026-12-20T14:00:00.000Z', '2026-12-20T14:10:00.000Z', 1);
    INSERT INTO answer (attempt_id, question_id, is_correct) VALUES ('mine', 101, 0), ('mine', 102, 0), ('mine', 103, 0)`);
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 400; i++) await Promise.resolve();
  });
const show = async (route: React.ReactNode) => {
  await render(<SafeAreaProvider initialMetrics={metrics}>{route}</SafeAreaProvider>);
  await settle();
};
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
/** Taps right after a face appears are ignored. */
const press = async (name: string | RegExp) => {
  await wait(600);
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};

it('starts from the results with the cards of today, whose reviews count for the plan', async () => {
  await show(<AttemptRoute />);
  expect(screen.getByRole('header', { name: 'Plan de refuerzo de 3 días' })).toBeTruthy();
  expect(screen.getByText('Repasa poco a poco las 3 tarjetas falladas. Al completarlo se habilita tu segunda oportunidad.')).toBeTruthy();
  // The second tap of a double tap on "Terminar".
  await fireEvent.press(screen.getByRole('button', { name: 'Empezar refuerzo' }));
  expect(mockRouter.push).not.toHaveBeenCalled();
  await press('Empezar refuerzo');
  expect(mockRouter.push).toHaveBeenCalledWith('/reinforcement/mine');
  await screen.unmount();

  await show(<ReinforcementRoute />);
  expect(screen.getByText('Pregunta 10')).toBeTruthy();
  expect(screen.getByText('1 / 1')).toBeTruthy();
  await press('Ver respuesta');
  await fireEvent.press(screen.getByRole('link', { name: '¿Por qué veo esta tarjeta?' }));
  await settle();
  expect(screen.getByText(/^La fallaste en una evaluación: es parte de tu plan de refuerzo\./)).toBeTruthy();
  await press('Entendido');
  await press(/^Fácil/);
  expect(screen.getByRole('header', { name: '¡Refuerzo de hoy completo!' })).toBeTruthy();
  expect(screen.getByText('Llevas 1 de 3 tarjetas repasadas.')).toBeTruthy();
  expect(node.all('SELECT card_id, source FROM review_log')).toEqual([{ card_id: 10, source: 'reinforcement' }]);
  await press('Listo');
  expect(mockRouter.back).toHaveBeenCalled();
  await screen.unmount();
  expect(runSync).toHaveBeenCalled();
});

it('shows its progress in Evaluar and, when it is complete, the second attempt', async () => {
  const review = (card: number) =>
    node.raw.exec(`INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating, response_time_ms, new_stability, new_difficulty)
      VALUES ('r${card}', 3, ${card}, '2026-12-20T14:30:00.000Z', 'reinforcement', 3, 3, 4000, 3, 5)`);
  review(10);
  await show(<AssessRoute />);
  expect(screen.getByText('Día 1 de 3')).toBeTruthy();
  expect(screen.getByText('Unidad 2 · 1 de 3 tarjetas repasadas')).toBeTruthy();
  expect(screen.getByText('Por hoy terminaste. Las siguientes tocan mañana.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Empezar/ })).toBeNull();
  await press('Adelantar el día 2: Unidad 2');
  expect(mockRouter.push).toHaveBeenCalledWith('/reinforcement/mine');
  await screen.unmount();

  // Only the cards of the next day, not the rest of the plan.
  await show(<ReinforcementRoute />);
  expect(screen.getByText('1 / 1')).toBeTruthy();
  expect(screen.getByText('Pregunta 11')).toBeTruthy();
  await press('Cerrar repaso');
  await screen.unmount();

  review(11);
  review(12);
  await show(<AssessRoute />);
  expect(screen.getByText(/^Segunda oportunidad · cierra/)).toBeTruthy();
  expect(screen.queryByText('Plan de refuerzo')).toBeNull();
  mockRouter.push.mockClear();
  await press('Empezar Unidad 2');
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
  expect(node.all("SELECT attempt_number FROM attempt WHERE attempt_id <> 'mine'")).toEqual([{ attempt_number: 2 }]);
});

it('a suspended institution shows the plan but does not start it', async () => {
  node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await show(<AssessRoute />);
  expect(screen.getByText('Día 1 de 3')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /refuerzo/ })).toBeNull();
  await screen.unmount();
  await show(<AttemptRoute />);
  expect(screen.getByText(/^Esta institución está suspendida/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /refuerzo/ })).toBeNull();
});

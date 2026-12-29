// The reinforcement plan (14 and 12) over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import type { PushRequest } from '../../../services/api/sync';
import { syncNow } from '../../../services/sync';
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
  useLocalSearchParams: () => ({ attemptId: 'mine', assessmentId: '1' }),
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
const STUDENT = { institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null };
let mockUser = { id: 3, memberships: [STUDENT] };
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: mockUser, activeInstitutionId: 1 }) }));

import { AssessRoute, AttemptRoute, ReinforcementRoute, StartRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let node: Awaited<ReturnType<typeof openNodeDb>>;
const runSync = jest.fn(async () => undefined);
let unregister: () => void;

/** An attempt with its three questions failed: cards 10, 11 and 12, one per day. */
beforeEach(async () => {
  jest.clearAllMocks();
  mockUser = { id: 3, memberships: [STUDENT] };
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
  expect(screen.getByText('Repasa poco a poco las 3 tarjetas que fallaste. Al completarlo se habilita tu segunda oportunidad.')).toBeTruthy();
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
  expect(mockRouter.push.mock.calls).toEqual([['/assessment/1']]);
  await screen.unmount();
  await show(<StartRoute />);
  expect(screen.getByText('Es tu segundo y último intento')).toBeTruthy();
  await press('Empezar ahora');
  expect(node.all("SELECT attempt_number FROM attempt WHERE attempt_id <> 'mine'")).toEqual([{ attempt_number: 2 }]);
});

it('a plan of one card does not promise more days, and its count stays the same when a sync brings another card', async () => {
  node.raw.exec('UPDATE answer SET is_correct = 1 WHERE question_id <> 101');
  await show(<AttemptRoute />);
  expect(screen.getByRole('header', { name: 'Plan de refuerzo' })).toBeTruthy();
  await screen.unmount();
  await show(<AssessRoute />);
  expect(screen.queryByText(/^Día/)).toBeNull();
  await screen.unmount();
  await show(<ReinforcementRoute />);
  expect(screen.getByText('1 / 1')).toBeTruthy();
  await press('Ver respuesta');
  node.raw.exec('UPDATE answer SET is_correct = 0 WHERE question_id = 102; UPDATE question SET position = 9 WHERE question_id = 101');
  await press(/^Fácil/);
  expect(screen.queryByText('2 / 2')).toBeNull();
  expect(screen.getByRole('header', { name: 'Te quedan tarjetas por hoy' })).toBeTruthy();
  await press('Seguir con las de hoy');
  expect(screen.getByText('1 / 1')).toBeTruthy();
  expect(screen.getByText('Pregunta 11')).toBeTruthy();
});

/** The review of the only card of today, and the end of the session. */
const finishToday = async () => {
  await press('Ver respuesta');
  await press(/^Fácil/);
};

it('the end follows what a sync brings, without leaving the screen', async () => {
  await show(<ReinforcementRoute />);
  await finishToday();
  expect(screen.getByRole('header', { name: '¡Refuerzo de hoy completo!' })).toBeTruthy();
  // The other cards were reviewed on another phone.
  const tables = {
    attempt: [{ attempt_id: 'mine', assessment_id: 1, student_id: 3, attempt_number: 1, started_at: '2026-12-20T14:00:00', finished_at: '2026-12-20T14:10:00', mastery_pct: 0, grade: null }],
    reinforcement_plan: [{ plan_id: 1, attempt_id: 'mine', days: 3, is_completed: false }],
    plan_card: [10, 11, 12].map((card_id, i) => ({ plan_id: 1, card_id, day: i + 1, is_completed: card_id > 10 })),
  };
  const api = {
    push: async (_token: string, body: PushRequest) => ({ results: body.changes.map((c) => ({ id: c.id, status: 'applied' as const })), conflicts: 0 }),
    pull: async () => ({ cursor: 'c', tables }),
  };
  await act(async () => void (await syncNow({ db: node.db, api, call: (fn) => fn('t'), userId: 3, device: 'x' })));
  await settle();
  expect(screen.getByRole('header', { name: '¡Plan de refuerzo completo!' })).toBeTruthy();
  expect(screen.getByText('Ya puedes presentar Unidad 2 otra vez desde Evaluar.')).toBeTruthy();
});

it('when the session crosses midnight, the end lets the person go on with the cards of the new day', async () => {
  jest.setSystemTime(new Date(2026, 11, 20, 23, 59, 50));
  node.raw.exec(`UPDATE attempt SET started_at = '${new Date(2026, 11, 20, 22).toISOString()}', finished_at = '${new Date(2026, 11, 20, 22, 10).toISOString()}'`);
  await show(<ReinforcementRoute />);
  await press('Ver respuesta');
  await wait(15_000);
  await press(/^Fácil/);
  expect(screen.getByRole('header', { name: 'Te quedan tarjetas por hoy' })).toBeTruthy();
  await press('Seguir con las de hoy');
  expect(screen.getByText('Pregunta 11')).toBeTruthy();
  await finishToday();
  expect(screen.getByRole('header', { name: '¡Refuerzo de hoy completo!' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Seguir con las de hoy' })).toBeNull();
  expect(node.all('SELECT card_id FROM review_log ORDER BY rowid')).toEqual([{ card_id: 10 }, { card_id: 11 }]);
});

it('Evaluar changes by itself when an assessment opens and closes', async () => {
  node.raw.exec("DELETE FROM answer; DELETE FROM attempt; UPDATE assessment SET opens_at = '2026-12-20T15:10:00', closes_at = '2026-12-20T15:30:00'");
  await show(<AssessRoute />);
  expect(screen.queryByRole('button', { name: 'Empezar Unidad 2' })).toBeNull();
  await wait(10 * 60_000);
  await settle();
  expect(screen.getByRole('button', { name: 'Empezar Unidad 2' })).toBeTruthy();
  await wait(20 * 60_000);
  await settle();
  expect(screen.getByText(/^Sin presentar · cerró hoy/)).toBeTruthy();
});

it('a suspended institution does not offer the second attempt', async () => {
  node.raw.exec("UPDATE assessment SET creates_plan = 0; UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await show(<AttemptRoute />);
  expect(screen.queryByText(/presentarla otra vez/)).toBeNull();
  expect(screen.getByText(/^Esta institución está suspendida/)).toBeTruthy();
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

const LOST = [
  ['removed from their only institution', []],
  ['now a teacher there', [{ ...STUDENT, role: 'teacher' }]],
  ['removed there and still a student in another one', [{ ...STUDENT, institutionId: 2 }]],
] as const;
const again = async (route: React.ReactNode) => {
  await screen.rerender(<SafeAreaProvider initialMetrics={metrics}>{route}</SafeAreaProvider>);
  await settle();
};

it.each(LOST)('someone %s goes on with the open plan and leaves', async (_case, memberships) => {
  await show(<ReinforcementRoute />);
  await press('Ver respuesta');
  mockUser = { id: 3, memberships: [...memberships] };
  await again(<ReinforcementRoute />);
  await press(/^Fácil/);
  expect(screen.getByRole('header', { name: '¡Refuerzo de hoy completo!' })).toBeTruthy();
  await press('Listo');
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

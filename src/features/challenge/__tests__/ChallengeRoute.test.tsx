// Reto de dominio (11) and its card in Hoy (6) over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, PixelRatio } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { addCards, seedDecks } from '../__fixtures__/stableCards';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockSecure = new Map<string, string>();
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), replace: jest.fn(), navigate: jest.fn() };
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockSecure.set(key, value),
}));
const mockHaptics = { success: jest.fn(), impact: jest.fn() };
jest.mock('expo-haptics', () => ({
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  selectionAsync: async () => undefined,
  notificationAsync: async () => mockHaptics.success(),
  impactAsync: async (style: string) => mockHaptics.impact(style),
}));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
const mockUser = { id: 3, firstNames: 'Luisa', sex: null, memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null }] };
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: mockUser, activeInstitutionId: 1 }) }));

import { TodayRoute } from '../../today/routes';
import { inProgress } from '../../shell/inProgress';
import { ChallengeRoute } from '../routes';

const T0 = new Date(2026, 11, 20, 10);
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let node: Awaited<ReturnType<typeof openNodeDb>>;
let listeners: Set<(state: string) => void>;
const runSync = jest.fn(async () => undefined);
let unregister: () => void;

beforeEach(async () => {
  jest.clearAllMocks();
  mockSecure.clear();
  jest.useFakeTimers({ now: T0, doNotFake: ['nextTick', 'queueMicrotask'] });
  listeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.add(listener as never);
    return { remove: () => listeners.delete(listener as never) } as never;
  });
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
  unregister = registerSyncRunner(runSync);
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedDecks(node.raw);
  addCards(node.raw, 101, 8, T0);
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 500; i++) await Promise.resolve();
  });
const wait = async (ms: number) => {
  await act(async () => jest.advanceTimersByTime(ms));
  await settle();
};
const appState = async (state: string) => {
  await act(async () => listeners.forEach((listener) => listener(state)));
  await settle();
};
const show = async (route: React.ReactNode) => {
  await render(<SafeAreaProvider initialMetrics={metrics}>{route}</SafeAreaProvider>);
  await settle();
};
const press = async (name: string, times = 1) => {
  const target = screen.getByRole('button', { name });
  await act(async () => {
    for (let i = 0; i < times; i++) await fireEvent.press(target);
  });
  await settle();
};
/** Opens a new one and starts it, once its first taps are no longer ignored. */
const begin = async () => {
  await show(<ChallengeRoute />);
  await wait(600);
  await press('Empezar ahora', 2);
};
const card = () => Number(screen.getByRole('header', { name: /^Pregunta \d+$/ }).props.children.replace('Pregunta ', ''));
const answer = async (right: boolean, times = 1) => {
  await wait(1000);
  await press(right ? `Respuesta ${card()}` : `Otra ${card()}-2`, times);
};
const answers = () => node.all<{ confirmed: number; ms: number }>('SELECT confirmed, response_time_ms AS ms FROM challenge_card ORDER BY rowid');
const row = () => node.all<{ pauses: number; extra_time_sec: number; finished_at: string | null }>('SELECT * FROM challenge')[0];

it('goes from the card in Hoy to the badge, and a double tap answers only one question', async () => {
  await show(<TodayRoute />);
  expect(screen.getByText('¿De verdad dominas estas 8?')).toBeTruthy();
  await press('Aceptar el reto de 1 minuto', 2);
  expect(mockRouter.push.mock.calls).toEqual([['/challenge']]);
  await screen.unmount();

  await show(<ChallengeRoute />);
  // The second tap of the double tap: it does not start without asking.
  await press('Empezar ahora');
  expect(screen.getByRole('header', { name: 'Antes de empezar' })).toBeTruthy();
  expect(screen.getByText(/^Son 8 preguntas y tienes 8 segundos para cada una\./)).toBeTruthy();
  await wait(60_000);
  expect(node.all('SELECT * FROM challenge')).toEqual([]);
  await press('Empezar ahora', 2);
  expect(screen.getByLabelText('Pregunta 1 de 8')).toBeTruthy();
  expect(screen.getByLabelText('Quedan 8 segundos')).toBeTruthy();
  await answer(true, 2);
  expect(answers()).toEqual([{ confirmed: 1, ms: 1000 }]);
  // The next question has just appeared: this tap is still of the previous one.
  await press(`Otra ${card()}-2`);
  expect(answers()).toHaveLength(1);
  for (let i = 0; i < 6; i++) await answer(true);
  expect(screen.getByText('Última pregunta')).toBeTruthy();
  expect(mockHaptics.impact.mock.calls).toEqual([['medium']]);
  await answer(true, 2);
  expect(screen.getByRole('header', { name: '¡Confirmaste las 8!' })).toBeTruthy();
  expect(screen.getByLabelText(/^Insignia nueva: Primer reto superado/)).toBeTruthy();
  expect(row().finished_at).not.toBeNull();
  expect(runSync).toHaveBeenCalled();
  await press('Listo');
  expect(mockRouter.back).toHaveBeenCalled();
  await screen.unmount();
  await show(<TodayRoute />);
  expect(screen.queryByText('Reto de dominio')).toBeNull();
});

it('counts down, takes a question without an answer as failed, and shows at the end what goes back to review', async () => {
  await begin();
  const first = card();
  await wait(5000);
  expect(screen.getByLabelText('Quedan 3 segundos')).toBeTruthy();
  await wait(3000);
  expect(screen.getByLabelText('Pregunta 2 de 8')).toBeTruthy();
  expect(screen.getByText('Se acabó el tiempo de la pregunta anterior: esa tarjeta vuelve a repaso.')).toBeTruthy();
  expect(answers()).toEqual([{ confirmed: 0, ms: 8000 }]);
  expect(screen.getByLabelText('Quedan 8 segundos')).toBeTruthy();
  for (let i = 0; i < 7; i++) await answer(true);
  expect(screen.getByRole('header', { name: 'Confirmaste 7 de 8' })).toBeTruthy();
  expect(screen.getByLabelText(`Pregunta ${first}. Respuesta: Respuesta ${first}`)).toBeTruthy();
  expect(screen.queryByText('Insignia nueva')).toBeNull();
});

it('pauses with the question hidden, and more time is added when asked for', async () => {
  await begin();
  const first = card();
  await wait(5000);
  await press('Pausar o pedir más tiempo', 2);
  expect(screen.getByRole('header', { name: 'En pausa' })).toBeTruthy();
  expect(screen.queryByText(`Pregunta ${first}`)).toBeNull();
  await wait(60_000);
  expect(screen.getByText(/Tienes 3 segundos para esta pregunta/)).toBeTruthy();
  await press('Continuar con 8 s más', 2);
  expect(card()).toBe(first);
  expect(screen.getByLabelText('Quedan 11 segundos')).toBeTruthy();
  expect(row()).toMatchObject({ pauses: 1, extra_time_sec: 8 });
  await wait(9000);
  expect(answers()).toEqual([]);
});

it('locking the phone or changing its time neither gives nor takes time, and closing the application loses nothing', async () => {
  await begin();
  await answer(true);
  const second = card();
  await wait(2000);
  await act(async () => jest.setSystemTime(new Date(T0.getTime() + 5 * 3_600_000)));
  await wait(1000);
  expect(screen.getByLabelText('Quedan 5 segundos')).toBeTruthy();
  await appState('background');
  await wait(600_000);
  await appState('active');
  expect(screen.getByText(/Tienes 5 segundos para esta pregunta/)).toBeTruthy();
  expect(answers()).toHaveLength(1);
  await screen.unmount();

  await show(<TodayRoute />);
  expect(screen.getByText('Te faltan 7 tarjetas')).toBeTruthy();
  await screen.unmount();
  await show(<ChallengeRoute />);
  // It waits until the person is ready.
  expect(screen.getByRole('header', { name: 'En pausa' })).toBeTruthy();
  await press('Continuar');
  expect(card()).toBe(second);
  expect(screen.getByLabelText('Quedan 5 segundos')).toBeTruthy();
  expect(row().pauses).toBe(1);
});

it('leaving while a question runs stops it where it was', async () => {
  await begin();
  await wait(6000);
  await screen.unmount();
  await settle();
  await wait(60_000);
  await show(<ChallengeRoute />);
  expect(screen.getByText(/Tienes 2 segundos para esta pregunta/)).toBeTruthy();
  expect(row().pauses).toBe(1);
});

it('goes to the background while an answer is being saved: the next question waits paused', async () => {
  await begin();
  await wait(1000);
  await act(async () => {
    void fireEvent.press(screen.getByRole('button', { name: `Respuesta ${card()}` }));
    listeners.forEach((listener) => listener('background'));
  });
  await settle();
  await wait(60_000);
  expect(answers()).toEqual([{ confirmed: 1, ms: 1000 }]);
  expect(screen.getByText(/Tienes 8 segundos para esta pregunta/)).toBeTruthy();
});

it('an answer that cannot be saved is not lost silently: the question waits with the time it had', async () => {
  await begin();
  const first = card();
  node.raw.exec("CREATE TRIGGER fail BEFORE INSERT ON challenge_card BEGIN SELECT RAISE(ABORT, 'disk full'); END;");
  await answer(true);
  expect(screen.getByRole('alert')).toBeTruthy();
  node.raw.exec('DROP TRIGGER fail');
  await press('Continuar');
  expect(screen.getByLabelText('Quedan 7 segundos')).toBeTruthy();
  expect(card()).toBe(first);
  await answer(true);
  expect(answers()).toEqual([{ confirmed: 1, ms: 2000 }]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('gives five times more time with a screen reader and says each question', async () => {
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await begin();
  expect(screen.getByLabelText('Quedan 40 segundos')).toBeTruthy();
  expect(announce).toHaveBeenLastCalledWith(`Pregunta 1 de 8. Pregunta ${card()}`);
});

it('gives twice the time with a large system letter, and Hoy says how long it takes', async () => {
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
  await show(<TodayRoute />);
  expect(screen.getByRole('button', { name: 'Aceptar el reto de 2 minutos' })).toBeTruthy();
  await screen.unmount();
  await begin();
  expect(screen.getByLabelText('Quedan 16 segundos')).toBeTruthy();
});

it('"Ahora no" hides it, and opening the screen without a proposal starts nothing', async () => {
  await show(<TodayRoute />);
  await press('Ahora no');
  expect(screen.queryByText('Reto de dominio')).toBeNull();
  await screen.unmount();
  await show(<ChallengeRoute />);
  expect(screen.getByRole('header', { name: 'Ahora no hay ningún reto' })).toBeTruthy();
  expect(node.all('SELECT * FROM challenge')).toEqual([]);
  expect(screen.queryByRole('timer')).toBeNull();
});

it('says it is in progress until it ends, and stops its clock while a touched reminder asks whether to leave', async () => {
  await begin();
  expect(inProgress()).toMatchObject({ title: 'Tienes un reto en curso', stay: 'Seguir en el reto' });
  await wait(2000);
  await act(async () => inProgress()?.onAsk?.());
  await wait(20_000);
  expect(answers()).toEqual([]);
  expect(row().pauses).toBe(1);
  expect(inProgress()).not.toBeNull(); // paused, there is still something to come back to
  await press('Continuar');
  expect(screen.getByLabelText('Quedan 6 segundos')).toBeTruthy();
  for (let i = 0; i < 8; i++) await answer(true);
  expect(screen.getByRole('header', { name: '¡Confirmaste las 8!' })).toBeTruthy();
  expect(inProgress()).toBeNull();
});

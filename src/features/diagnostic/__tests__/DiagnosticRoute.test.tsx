// Evaluación diagnóstica (8) and its offer before the review and in the deck, over the real SQLite schema: only the router,
// the signed-in user, the stored values and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { addDeck, addDiagnostic } from '../__fixtures__/diagnostics';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), replace: jest.fn() };
const mockGuard: { ask: ((event: unknown) => void) | null } = { ask: null };
const mockDispatch = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
const mockStored = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockStored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockStored.set(key, value),
}));
jest.mock('expo-haptics', () => ({ selectionAsync: async () => undefined, notificationAsync: async () => undefined, impactAsync: async () => undefined }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ deckId: '5' }),
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
  useNavigation: () => ({ dispatch: mockDispatch }),
  usePreventRemove: (prevent: boolean, ask: (event: unknown) => void) => {
    mockGuard.ask = prevent ? ask : null;
  },
}));
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 3, memberships: [] }, withAccess: jest.fn() }) }));

import { ReviewRoute } from '../../review/routes';
import { inProgress } from '../../shell/inProgress';
import { DeckDiagnostic } from '../DeckDiagnostic';
import { DiagnosticRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let node: Awaited<ReturnType<typeof openNodeDb>>;
const runSync = jest.fn(async () => undefined);
let unregister: () => void;

beforeEach(async () => {
  jest.clearAllMocks();
  mockStored.clear();
  jest.useFakeTimers({ now: new Date('2026-12-20T15:00:00.000Z'), doNotFake: ['nextTick', 'queueMicrotask'] });
  unregister = registerSyncRunner(runSync);
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  addDeck(node.raw, 5, 'Redes');
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 300; i++) await Promise.resolve();
  });
const wait = async (ms: number) => {
  await act(async () => jest.advanceTimersByTime(ms));
  await settle();
};
const show = async (route: React.ReactNode) => {
  await render(<SafeAreaProvider initialMetrics={metrics}>{route}</SafeAreaProvider>);
  await settle();
};
/** `times` taps in a row, before the first one is saved. */
const press = async (name: string, times = 1) => {
  const button = screen.getByRole('button', { name });
  await act(async () => {
    for (let i = 0; i < times; i++) await fireEvent.press(button);
  });
  await settle();
};
const choose = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
const answers = () => node.all('SELECT question_id AS q, selected_option_id AS o, response_time_ms AS ms FROM answer ORDER BY question_id').map((r) => ({ ...r }));
const TITLE = 'Antes de empezar, ¿qué ya sabes?';

describe('before the review', () => {
  it('offers the diagnostic of every new deck, and one tap starts the review without asking again', async () => {
    addDiagnostic(node.raw, 9, 5, [501, 502, 503]);
    addDeck(node.raw, 6, 'Bases de datos');
    addDiagnostic(node.raw, 10, 6, [601, 602]);
    await show(<ReviewRoute />);
    expect(screen.getByRole('header', { name: TITLE })).toBeTruthy();
    expect(screen.getByText('Hoy empiezas 2 mazos nuevos. Responde los que quieras.')).toBeTruthy();
    await press('Responder las preguntas de Bases de datos', 2);
    expect(mockRouter.push.mock.calls).toEqual([['/diagnostic/6']]);
    await press('Empezar el repaso');
    expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
    await screen.unmount();
    await show(<ReviewRoute />);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
    // It is still in the deck, while it has not been studied.
    await screen.unmount();
    await show(<DeckDiagnostic userId={3} deckId={5} onStart={jest.fn()} />);
    expect(screen.getByRole('header', { name: TITLE })).toBeTruthy();
  });

  it('starts at once without a diagnostic', async () => {
    await show(<ReviewRoute />);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
    await screen.unmount();
    await show(<DeckDiagnostic userId={3} deckId={5} onStart={jest.fn()} />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});

describe('the questions', () => {
  beforeEach(() => addDiagnostic(node.raw, 9, 5, [501, 502, 503]));

  it('have their options and "No lo sé todavía", without a clock, and end with what is known and what is to learn', async () => {
    await show(<DiagnosticRoute />);
    expect(screen.getByRole('header', { name: TITLE })).toBeTruthy();
    expect(screen.getByText('1 de 3')).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
    expect(inProgress()).toMatchObject({ stay: 'Seguir respondiendo' });
    await wait(9000);
    await choose('Bien 501');
    await press('Siguiente', 2);
    expect(screen.getByText('2 de 3')).toBeTruthy();
    await wait(4000);
    await choose('No lo sé todavía');
    await press('Siguiente');
    await wait(1000);
    await choose('Mal 2 503');
    expect(screen.queryByText(/correct|acert|fall/i)).toBeNull();
    await press('Terminar');
    expect(answers()).toEqual([{ q: 901, o: 5011, ms: 9000 }, { q: 902, o: null, ms: 4000 }, { q: 903, o: 5032, ms: 1000 }]);

    expect(screen.getByLabelText('1 tarjeta: ya la sabes')).toBeTruthy();
    expect(screen.getByLabelText('5 tarjetas: por aprender')).toBeTruthy();
    expect(inProgress()).toBeNull();
    expect(mockGuard.ask).toBeNull();
    expect(runSync).toHaveBeenCalledTimes(1);
    // The second tap of a double tap on "Terminar".
    await press('Continuar');
    expect(mockRouter.back).not.toHaveBeenCalled();
    await wait(600);
    await press('Continuar');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('ask before leaving halfway, which ends them with what was answered', async () => {
    await show(<DiagnosticRoute />);
    await choose('Bien 501');
    await press('Siguiente');
    const back = { data: { action: { type: 'GO_BACK' } } };
    await act(async () => mockGuard.ask!(back));
    expect(screen.getByRole('header', { name: '¿Terminar aquí?' })).toBeTruthy();
    await press('Seguir respondiendo');
    expect(screen.getByText('2 de 3')).toBeTruthy();
    await act(async () => mockGuard.ask!(back));
    await press('Terminar aquí');
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
    expect(node.all('SELECT finished_at IS NOT NULL AS ended FROM attempt').map((r) => ({ ...r }))).toEqual([{ ended: 1 }]);
    await screen.unmount();
    await show(<ReviewRoute />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('end when a reminder takes the person out, without asking twice', async () => {
    await show(<DiagnosticRoute />);
    await act(async () => inProgress()!.onAsk!());
    expect(mockGuard.ask).toBeNull();
    await screen.unmount();
    await settle();
    expect(node.all('SELECT finished_at IS NOT NULL AS ended FROM attempt').map((r) => ({ ...r }))).toEqual([{ ended: 1 }]);
    expect(inProgress()).toBeNull();
  });

  it('say so when they were presented on another phone, and let the person go on', async () => {
    node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, finished_at) VALUES ('other', 9, 3, '2026-12-20T10:00:00', '2026-12-20T10:05:00')");
    await show(<DiagnosticRoute />);
    expect(screen.getByRole('header', { name: 'Estas preguntas ya no están disponibles' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await press('Continuar');
    expect(mockRouter.back).toHaveBeenCalled();
  });
});
